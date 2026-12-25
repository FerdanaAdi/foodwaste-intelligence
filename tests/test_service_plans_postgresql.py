"""Approved site/day/service/menu/recipient contract, real guarded PostgreSQL only."""
from contextlib import contextmanager
from datetime import datetime, timezone
from uuid import UUID
import pytest
from sqlalchemy import select, func

from auth_support import TestClient, login_client
from p1_support import p1_post
from test_demo_postgresql import database  # noqa: F401
from test_p1_stock_concurrency_postgresql import stock_database  # noqa: F401
from test_p1_postgresql import ORG, SITE_A, SITE_B_ID
from fwi.api.app import create_app

BASE = "/p1/v0.1/service-plans"
DAY = "2026-12-03"
SOURCE = "Synthetic Stage2 service-plan source, not public operational realization"


@contextmanager
def plan_client(factory):
    app = create_app()
    try:
        with TestClient(app) as client:
            menu = p1_post(client, "/p1/v0.1/menus",
                           {"organization_id": ORG, "site_id": SITE_A,
                            "menu_code": "SYN-PLAN-MENU", "name": "Synthetic complete menu"}, SITE_A)
            assert menu.status_code == 201
            yield client, menu.json()["menu_id"]
    finally:
        app.state.session_factory.kw["bind"].dispose()


def command(ref, **extra):
    return {"organization_id": ORG, "site_id": SITE_A, "operation_date": DAY,
            "business_operation_ref": ref, "provenance": SOURCE, **extra}


def new_plan(client, menu, ref="plan-create", **extra):
    return p1_post(client, BASE, command(ref, **{"service_ref": "lunch",
                                        "menu_id": menu, "total_portions": 10, **extra}), SITE_A)


def test_draft_allocation_and_finalization_are_persisted(stock_database):
    with plan_client(stock_database) as (client, menu):
        created = new_plan(client, menu)
        assert created.status_code == 201, created.text
        plan = created.json()["plan"]
        assert plan["status"] == "draft" and plan["revision"] == 1
        allocation = p1_post(client, BASE + "/" + plan["plan_id"] + "/allocations",
                            command("alloc-A", expected_revision=1, recipient_ref="SYN-SCHOOL-A",
                                    allocated_portions=10), SITE_A)
        assert allocation.status_code == 201, allocation.text
        final = p1_post(client, BASE + "/" + plan["plan_id"] + "/finalize",
                       command("final-A", expected_revision=2), SITE_A)
        assert final.status_code == 201, final.text
        data = final.json()["plan"]
        assert data["status"] == "finalized" and data["allocated_portions"] == data["total_portions"] == 10
        assert data["allocations"][0]["recipient_ref"] == "SYN-SCHOOL-A"
        read = client.get(BASE + "/" + plan["plan_id"],
                          params={"site_id": SITE_A, "operation_date": DAY})
        assert read.status_code == 200 and read.json() == data


def get_plan(client, plan_id, **params):
    return client.get(BASE + "/" + plan_id, params={"site_id": SITE_A, "operation_date": DAY, **params})


def allocate_to(client, plan_id, ref, portions, revision=1, recipient="SYN-SCHOOL-A", **extra):
    return p1_post(client, BASE + "/" + plan_id + "/allocations",
                   command(ref, expected_revision=revision, recipient_ref=recipient,
                           allocated_portions=portions, **extra), SITE_A)


@pytest.mark.parametrize("value", [-1, 1.5, True, "10", 2147483648])
def test_invalid_portions_fail_closed(stock_database, value):
    with plan_client(stock_database) as (client, menu):
        assert new_plan(client, menu, total_portions=value).status_code == 422
        plan = new_plan(client, menu).json()["plan"]
        assert allocate_to(client, plan["plan_id"], "invalid-allocation", value).status_code == 422
        assert get_plan(client, plan["plan_id"]).json()["allocations"] == []


@pytest.mark.parametrize("total,allocation,final_status", [(None, None, 422), (10, None, 422),
                                                          (10, 0, 422), (0, 0, 201), (10, 10, 201)])
def test_missing_zero_and_final_reconciliation(stock_database, total, allocation, final_status):
    with plan_client(stock_database) as (client, menu):
        plan = new_plan(client, menu, total_portions=total).json()["plan"]
        assert plan["total_portions"] is total or plan["total_portions"] == total
        assert plan["allocated_portions"] is None
        assert p1_post(client, BASE + "/" + plan["plan_id"] + "/finalize",
                       command("empty-final", expected_revision=1), SITE_A).status_code == 422
        result = allocate_to(client, plan["plan_id"], "allocation", allocation)
        assert result.status_code == 201
        data = result.json()["plan"]
        assert data["allocated_portions"] == allocation
        assert data["missing_allocations"] == (1 if allocation is None else 0)
        final = p1_post(client, BASE + "/" + plan["plan_id"] + "/finalize",
                       command("finalize", expected_revision=2), SITE_A)
        assert final.status_code == final_status
        if final_status == 201:
            assert allocate_to(client, plan["plan_id"], "late", 0, revision=3).status_code == 409


def test_overallocation_total_change_and_stale_revision_roll_back(stock_database):
    with plan_client(stock_database) as (client, menu):
        pid = new_plan(client, menu).json()["plan"]["plan_id"]
        assert allocate_to(client, pid, "first", 7).status_code == 201
        before = get_plan(client, pid).json()
        assert allocate_to(client, pid, "too-much", 4, revision=2, recipient="SYN-B").status_code == 422
        assert allocate_to(client, pid, "stale", 3, revision=1, recipient="SYN-B").status_code == 409
        assert p1_post(client, BASE + "/" + pid + "/total",
                       command("undersized", expected_revision=2, total_portions=6), SITE_A).status_code == 422
        assert get_plan(client, pid).json() == before
        assert allocate_to(client, pid, "valid-B", 3, revision=2, recipient="SYN-B").status_code == 201
        assert p1_post(client, BASE + "/" + pid + "/finalize",
                       command("final", expected_revision=3), SITE_A).status_code == 201


def test_business_reference_cross_intent_and_payload_conflict(stock_database):
    from fwi.infrastructure.database.models_service_plans import ServicePlanOperation
    from fwi.infrastructure.database.models import AuditEvent
    with plan_client(stock_database) as (client, menu):
        first = new_plan(client, menu)
        again = new_plan(client, menu)
        assert (first.status_code, again.status_code) == (201, 200)
        assert first.json()["operation_id"] == again.json()["operation_id"]
        assert again.json()["deduplicated"] is True
        assert new_plan(client, menu, total_portions=9).status_code == 409
        pid = first.json()["plan"]["plan_id"]
        one = allocate_to(client, pid, "source-line", 4)
        two = allocate_to(client, pid, "source-line", 4)
        assert (one.status_code, two.status_code) == (201, 200)
        assert one.json()["operation_id"] == two.json()["operation_id"]
        assert allocate_to(client, pid, "source-line", 5).status_code == 409
        # Same reference, distinct business recipient is a legitimate independent command.
        assert allocate_to(client, pid, "source-line", 6, revision=2, recipient="SYN-B").status_code == 201
        with stock_database() as session:
            assert session.scalar(select(func.count()).select_from(ServicePlanOperation)) == 3
            assert session.scalar(select(func.count()).select_from(AuditEvent).where(
                AuditEvent.entity_type == "p1_service_plans")) == 3


def test_site_day_menu_binding_reader_and_unauthenticated_denials(stock_database):
    from fastapi.testclient import TestClient as RawClient
    from fwi.infrastructure.database.models_p1 import P1Menu
    with plan_client(stock_database) as (client, menu):
        pid = new_plan(client, menu).json()["plan"]["plan_id"]
        assert get_plan(client, pid, operation_date="2026-12-04").status_code == 404
        assert allocate_to(client, pid, "wrong-day", 1, operation_date="2026-12-04").status_code == 404
        with stock_database() as session, session.begin():
            foreign = P1Menu(organization_id=UUID(ORG), site_id=UUID(SITE_B_ID),
                             menu_code="SYN-B", name="Synthetic foreign menu", recorded_at=datetime.now(timezone.utc))
            session.add(foreign)
            session.flush()
            foreign_id = str(foreign.menu_id)
        assert new_plan(client, foreign_id, ref="foreign-menu").status_code == 404
        login_client(client, "site_b_writer")
        assert get_plan(client, pid).status_code == 404
        assert get_plan(client, pid, site_id=SITE_B_ID).status_code == 404
        denied = p1_post(client, BASE + "/" + pid + "/allocations",
                         command("foreign-site", site_id=SITE_B_ID, expected_revision=1,
                                 recipient_ref="SYN", allocated_portions=1), SITE_B_ID)
        assert denied.status_code == 404
        login_client(client, "site_a_reader")
        assert get_plan(client, pid).status_code == 200
        # Reader cannot obtain a write intent or bypass that denial with spoofed UUID.
        from uuid import uuid4
        assert client.post(BASE, json=command("reader", service_ref="lunch", menu_id=menu,
                                            total_portions=1),
                           headers={"X-FWI-Intent": str(uuid4())}).status_code == 403
        client.cookies.clear()
        assert client.get(BASE + "/" + pid, params={"site_id": SITE_A, "operation_date": DAY}).status_code == 401


def test_distinct_business_scope_and_menu_components_do_not_multiply_portions(stock_database):
    with plan_client(stock_database) as (client, menu):
        # Same source ref may legitimately recur for another day or service.
        for extra in ({}, {"operation_date": "2026-12-04"}, {"service_ref": "breakfast"}):
            assert new_plan(client, menu, **extra).status_code == 201
        recipe = p1_post(client, "/p1/v0.1/recipes", {
            "organization_id": ORG, "site_id": SITE_A, "menu_id": menu,
            "recipe_code": "SYN-COMPONENTS", "version_no": 1,
            "lines": [
                {"item_code": "SYN-RICE", "quantity": "1", "original_unit": "kg", "mass_basis": "raw"},
                {"item_code": "SYN-VEGETABLE", "quantity": "2", "original_unit": "kg", "mass_basis": "raw"}]},
            SITE_A)
        assert recipe.status_code == 201, recipe.text
        # Two ingredient components do not double the planned recipient portions.
        created = new_plan(client, menu)
        pid = created.json()["plan"]["plan_id"]
        assert allocate_to(client, pid, "ten-portions", 10).status_code == 201
        final = p1_post(client, BASE + "/" + pid + "/finalize",
                        command("final-ten", expected_revision=2), SITE_A)
        assert final.status_code == 201
        assert final.json()["plan"]["total_portions"] == final.json()["plan"]["allocated_portions"] == 10
        menu2 = p1_post(client, "/p1/v0.1/menus", {"organization_id": ORG, "site_id": SITE_A,
                         "menu_code": "SYN-VARIANT", "name": "Synthetic variant"}, SITE_A).json()["menu_id"]
        assert new_plan(client, menu2).status_code == 201


def test_audit_failure_rolls_back_plan_operation_and_intent(stock_database, monkeypatch):
    from sqlalchemy.exc import SQLAlchemyError
    from fwi.application import security
    from fwi.infrastructure.database.models import AuditEvent, WriteIntent
    from fwi.infrastructure.database.models_service_plans import ServicePlanOperation
    from p1_support import register_p1_intent
    with plan_client(stock_database) as (client, menu):
        pid = new_plan(client, menu).json()["plan"]["plan_id"]
        before = get_plan(client, pid).json()
        intent = register_p1_intent(client, SITE_A)
        original = security.security_audit

        def fail_after_flush(session, actor, entity_type, entity_id, action, reason):
            original(session, actor, entity_type, entity_id, action, reason)
            if entity_type == "p1_service_plans":
                raise SQLAlchemyError("Synthetic controlled failure after audit flush")

        with monkeypatch.context() as patch:
            patch.setattr(security, "security_audit", fail_after_flush)
            reply = client.post(BASE + "/" + pid + "/allocations",
                                json=command("rolled-back", expected_revision=1, recipient_ref="SYN",
                                             allocated_portions=10), headers={"X-FWI-Intent": intent})
        assert reply.status_code == 503
        assert get_plan(client, pid).json() == before
        with stock_database() as session:
            assert session.get(WriteIntent, UUID(intent)).state == "registered"
            assert session.scalar(select(func.count()).select_from(ServicePlanOperation)) == 1
            assert session.scalar(select(func.count()).select_from(AuditEvent).where(
                AuditEvent.entity_type == "p1_service_plans")) == 1
        assert allocate_to(client, pid, "independent-after-rollback", 10).status_code == 201


@pytest.mark.parametrize("scenario,expected", [("create", [200, 201]), ("duplicate", [200, 201]),
                                               ("allocate", [201, 409]), ("finalize", [201, 409]),
                                               ("allocate_before_finalize", [201, 409])])
def test_two_principals_serialize_business_operations(stock_database, monkeypatch, scenario, expected):
    import threading
    import time
    from concurrent.futures import ThreadPoolExecutor
    from sqlalchemy import text
    from fwi.application import p1, service_plans
    from fwi.infrastructure.database.models_service_plans import ServicePlan, ServicePlanOperation
    from test_p1_stock_concurrency_postgresql import clients_and_lot
    from p1_support import register_p1_intent
    with clients_and_lot(stock_database, second_writer=True) as (first, second, _):
        menu = p1_post(first, "/p1/v0.1/menus", {"organization_id": ORG, "site_id": SITE_A,
                         "menu_code": "SYN-CONCURRENT", "name": "Synthetic"}, SITE_A).json()["menu_id"]
        if scenario == "create":
            url = BASE
            payload = command("create-concurrent", menu_id=menu, service_ref="lunch", total_portions=10)
            other = payload
        else:
            pid = new_plan(first, menu).json()["plan"]["plan_id"]
            url = BASE + "/" + pid + "/allocations"
            payload = command("allocate-concurrent", expected_revision=1, recipient_ref="SYN-A", allocated_portions=7)
            other = payload if scenario == "duplicate" else {
                **payload, "business_operation_ref": "different-source", "recipient_ref": "SYN-B"}
            if scenario == "finalize":
                assert allocate_to(first, pid, "initial", 10).status_code == 201
                url = BASE + "/" + pid + "/finalize"
                payload = command("final-concurrent", expected_revision=2)
                other = command("late-allocation", expected_revision=2, recipient_ref="SYN-A", allocated_portions=9)
            elif scenario == "allocate_before_finalize":
                assert allocate_to(first, pid, "initial", 10).status_code == 201
                payload = command("revised-allocation", expected_revision=2, recipient_ref="SYN-SCHOOL-A", allocated_portions=9)
                other = command("final-concurrent", expected_revision=2)
        intents = [register_p1_intent(c, SITE_A) for c in (first, second)]
        locked, release, ready = (threading.Event() for _ in range(3))
        original_record, original_unit = service_plans._record, p1.unit
        pids = {}

        @contextmanager
        def traced_unit(factory, access):
            with original_unit(factory, access) as session:
                pids[access.principal.username] = session.scalar(text("SELECT pg_backend_pid()"))
                if access.principal.username == "site_a_reader":
                    ready.set()
                yield session

        def hold_first(*args, **kwargs):
            result = original_record(*args, **kwargs)
            if args[1].principal.username == "site_a_writer":
                locked.set()
                assert release.wait(8)
            return result

        monkeypatch.setattr(p1, "unit", traced_unit)
        monkeypatch.setattr(service_plans, "_record", hold_first)
        with ThreadPoolExecutor(max_workers=2) as pool:
            one = pool.submit(first.post, url, json=payload, headers={"X-FWI-Intent": intents[0]})
            try:
                assert locked.wait(4)
                second_url = (BASE + "/" + pid + "/allocations" if scenario == "finalize" else
                              BASE + "/" + pid + "/finalize" if scenario == "allocate_before_finalize" else url)
                two = pool.submit(second.post, second_url, json=other, headers={"X-FWI-Intent": intents[1]})
                assert ready.wait(4)
                blocked = False
                deadline = time.monotonic() + 2
                with stock_database.kw["bind"].connect() as monitor:
                    while time.monotonic() < deadline:
                        blocked = bool(monitor.scalar(text("SELECT :a = ANY(pg_blocking_pids(:b))"),
                                       {"a": pids["site_a_writer"], "b": pids["site_a_reader"]}))
                        if blocked:
                            break
                        ready.wait(.01)
                assert blocked, "Real PostgreSQL blocking edge required, not thread scheduling alone"
            finally:
                release.set()
            responses = [one.result(timeout=10), two.result(timeout=10)]
        assert sorted(r.status_code for r in responses) == expected, [r.text for r in responses]
        with stock_database() as session:
            assert session.scalar(select(func.count()).select_from(ServicePlan)) == 1
            count = session.scalar(select(func.count()).select_from(ServicePlanOperation))
            assert count == (1 if scenario == "create" else 3 if scenario in ("finalize", "allocate_before_finalize") else 2)
        if scenario == "allocate":
            current = get_plan(first, pid).json()
            assert current["allocated_portions"] == 7 and len(current["allocations"]) == 1
            # New explicit command with current revision is rejected by reconciliation, not replayed.
            assert allocate_to(first, pid, "explicit-overalloc", 7, revision=current["revision"],
                               recipient="SYN-B").status_code == 422
        print("SERVICE_PLAN_CONCURRENCY", scenario, [r.status_code for r in responses], "blocking_edge=True")


@pytest.mark.parametrize("failed_table", ["p1_service_allocations", "p1_procurement_receipt_lines", "p1_execution_inputs", "p1_dispatch_observations"])
def test_additive_upgrade_preserves_legacy_rows_and_rolls_back_partial_ddl(monkeypatch, failed_table):
    import ast
    import os
    from pathlib import Path
    from uuid import uuid4
    from sqlalchemy import text
    from sqlalchemy.engine import make_url
    from alembic import command as migrations, op
    from alembic.config import Config
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext
    from test_demo_postgresql import verify_test_target, drop_created_schema
    from fwi.infrastructure.database.session import create_engine_for_url, create_session_factory
    from fwi.infrastructure.database.demo_seed import seed_demo
    from fwi.infrastructure.database.models import Base
    from fwi.infrastructure.database.models_p1 import P1Menu
    root = Path(__file__).resolve().parents[1]
    url = os.getenv("FWI_TEST_DATABASE_URL")
    assert url, "Real isolated PostgreSQL is required"
    schema = "fwi_demo_test_" + uuid4().hex
    engine = create_engine_for_url(url)
    factory = None
    created_oid = None
    try:
        with engine.begin() as connection:
            verify_test_target(connection, schema)
            connection.execute(text('CREATE SCHEMA "' + schema + '"'))
            oid = connection.scalar(text("SELECT oid FROM pg_namespace WHERE nspname=:s"), {"s": schema})
        created_oid = oid
        factory = create_session_factory(make_url(url).update_query_dict(
            {"options": "-csearch_path=" + schema}).render_as_string(hide_password=False))
        with factory.kw["bind"].begin() as connection:
            assert connection.scalar(text("SHOW search_path")) == schema
            assert connection.scalar(text("SELECT nspowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) "
                                          "FROM pg_namespace WHERE nspname=:s"), {"s": schema}) is True
            config = Config(str(root / "alembic.ini"))
            config.attributes["connection"] = connection
            migrations.upgrade(config, "p0_0008")
        seed_demo(factory)
        with factory() as session, session.begin():
            session.add(P1Menu(organization_id=UUID(ORG), site_id=UUID(SITE_A),
                               menu_code="SYN-LEGACY", name="Synthetic existing menu",
                               recorded_at=datetime.now(timezone.utc)))

        def snapshot(connection):
            tables = connection.scalars(text(
                "SELECT tablename FROM pg_tables WHERE schemaname=:s ORDER BY tablename"), {"s": schema}).all()
            return {name: list(connection.execute(text('SELECT * FROM "' + name + '"')).mappings())
                    for name in tables}

        with factory.kw["bind"].connect() as connection:
            before = snapshot(connection)
        original = op.create_table

        def fail_mid_upgrade(name, *args, **kwargs):
            result = original(name, *args, **kwargs)
            if name == failed_table:
                raise RuntimeError("Synthetic controlled DDL failure")
            return result

        with monkeypatch.context() as scope:
            scope.setattr(op, "create_table", fail_mid_upgrade)
            with pytest.raises(RuntimeError, match="controlled DDL"):
                with factory.kw["bind"].begin() as connection:
                    config.attributes["connection"] = connection
                    migrations.upgrade(config, "head")
        with factory.kw["bind"].connect() as connection:
            assert snapshot(connection) == before, "Partial schema upgrade must roll back atomically"
        with factory.kw["bind"].begin() as connection:
            config.attributes["connection"] = connection
            migrations.upgrade(config, "head")
        with factory.kw["bind"].connect() as connection:
            after = snapshot(connection)
            for name, rows in before.items():
                if name != "alembic_version":
                    assert after[name] == rows
            assert after["alembic_version"][0]["version_num"] == "fin_0014"
            for name in ("p1_service_plans", "p1_service_allocations", "p1_service_plan_operations",
                         "p1_procurement_orders", "p1_procurement_lines", "p1_procurement_allocations",
                         "p1_procurement_receipt_lines", "p1_procurement_receipt_lots", "p1_procurement_operations",
                         "p1_executions", "p1_execution_inputs", "p1_execution_dispatches", "p1_execution_operations", "p1_dispatch_observations"):
                assert after[name] == [], "No invented historical data or backfill"
            assert compare_metadata(MigrationContext.configure(connection), Base.metadata) == []
        # Static guard verification only: no downgrade is executed.
        source = (root / "migrations/versions/plan_0009_service_plans.py").read_text(encoding="utf-8")
        downgrade = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef) and n.name == "downgrade")
        assert len(downgrade.body) == 1 and isinstance(downgrade.body[0], ast.Raise)
        print("SERVICE_PLAN_UPGRADE", schema, "legacy_preserved=True partial_ddl_rollback=True no_backfill=True")
    finally:
        if factory is not None:
            factory.kw["bind"].dispose()
        if created_oid is not None:
            with engine.begin() as connection:
                drop_created_schema(connection, schema, created_oid)
        engine.dispose()


def test_explicit_total_update_missing_zero_and_replay_snapshot(stock_database):
    with plan_client(stock_database) as (client, menu):
        created = new_plan(client, menu, total_portions=None)
        pid = created.json()["plan"]["plan_id"]
        assert allocate_to(client, pid, "missing", None).status_code == 201
        total = p1_post(client, BASE + "/" + pid + "/total",
                        command("explicit-zero", expected_revision=2, total_portions=0), SITE_A)
        assert total.status_code == 201
        assert total.json()["plan"]["allocated_portions"] is None
        assert allocate_to(client, pid, "explicit-zero-allocation", 0, revision=3).status_code == 201
        assert p1_post(client, BASE + "/" + pid + "/finalize",
                       command("final-zero", expected_revision=4), SITE_A).status_code == 201
        # A duplicate source command is acknowledged without undoing later finalization.
        replay = new_plan(client, menu, total_portions=None)
        assert replay.status_code == 200 and replay.json()["plan"]["revision"] == 1
        assert get_plan(client, pid).json()["status"] == "finalized"


@pytest.mark.parametrize("change,write_status,read_status", [("demote", 403, 200), ("revoke", 404, 404)])
def test_current_membership_is_checked_before_replay(stock_database, change, write_status, read_status):
    from p1_support import register_p1_intent
    from fwi.infrastructure.database.models import Principal, Membership
    from fwi.application import security
    with plan_client(stock_database) as (client, menu):
        first = new_plan(client, menu)
        pid = first.json()["plan"]["plan_id"]
        intent = register_p1_intent(client, SITE_A)
        with stock_database() as session, session.begin():
            principal = session.scalar(select(Principal).where(Principal.username == "site_a_writer"))
            membership = session.scalar(select(Membership).where(
                Membership.principal_id == principal.principal_id, Membership.site_id == UUID(SITE_A)))
            if change == "demote":
                membership.role = "reader"
            else:
                membership.active = False
            security.security_audit(session, None, "auth_memberships", membership.membership_id,
                                    "test_fixture", "Disposable synthetic authorization regression")
        reply = client.post(BASE, json=command("plan-create", service_ref="lunch", menu_id=menu,
                                              total_portions=10), headers={"X-FWI-Intent": intent})
        assert reply.status_code == write_status
        assert get_plan(client, pid).status_code == read_status


@pytest.mark.parametrize("lookup_reader", [False, True])
@pytest.mark.parametrize("finalize_writer", [False, True])
def test_read_snapshot_is_consistent_during_concurrent_writes(stock_database, finalize_writer, lookup_reader):
    """Pause the reader after its parent SQL executes, commit writes on another connection."""
    import threading
    from concurrent.futures import ThreadPoolExecutor
    from sqlalchemy import event
    from sqlalchemy.engine import Engine
    from test_p1_stock_concurrency_postgresql import clients_and_lot

    with clients_and_lot(stock_database, second_writer=True) as (reader, writer, _):
        menu = p1_post(reader, "/p1/v0.1/menus",
                       {"organization_id": ORG, "site_id": SITE_A,
                        "menu_code": "SYN-READ-SNAPSHOT", "name": "Synthetic snapshot menu"}, SITE_A)
        assert menu.status_code == 201
        created = new_plan(reader, menu.json()["menu_id"])
        assert created.status_code == 201
        old = created.json()["plan"]
        pid = old["plan_id"]
        barrier, release = threading.Barrier(2), threading.Event()
        captured, guard = threading.Event(), threading.Lock()
        reader_pid, writer_pids, statements = [], set(), []
        def pause_after_parent_sql(connection, cursor, statement, parameters, context, executemany):
            if not statement.lstrip().upper().startswith("SELECT") or "FROM p1_service_plans" not in statement:
                return
            backend_pid = cursor.connection.info.backend_pid
            first = False
            with guard:
                if not captured.is_set():
                    captured.set()
                    reader_pid.append(backend_pid)
                    statements.append(statement)
                    first = True
                elif backend_pid == reader_pid[0]:
                    statements.append(statement)
                else:
                    writer_pids.add(backend_pid)
            if first:
                barrier.wait(timeout=5)
                assert release.wait(10), "Reader must be released explicitly after writer commits"

        event.listen(Engine, "after_cursor_execute", pause_after_parent_sql)
        try:
            with ThreadPoolExecutor(max_workers=1) as pool:
                pending = pool.submit(lookup_plan, reader, menu.json()["menu_id"], created.json()) if lookup_reader else pool.submit(get_plan, reader, pid)
                try:
                    barrier.wait(timeout=5)
                    total = p1_post(writer, BASE + "/" + pid + "/total",
                                   command("snapshot-total", expected_revision=1, total_portions=20), SITE_A)
                    assert total.status_code == 201, total.text
                    allocated = allocate_to(writer, pid, "snapshot-allocation", 20, revision=2)
                    assert allocated.status_code == 201, allocated.text
                    new = allocated.json()["plan"]
                    if finalize_writer:
                        finalized = p1_post(writer, BASE + "/" + pid + "/finalize",
                                            command("snapshot-final", expected_revision=3), SITE_A)
                        assert finalized.status_code == 201, finalized.text
                        new = finalized.json()["plan"]
                finally:
                    release.set()
                reply = pending.result(timeout=12)
        finally:
            release.set()
            event.remove(Engine, "after_cursor_execute", pause_after_parent_sql)
        assert reader_pid and writer_pids and all(p != reader_pid[0] for p in writer_pids)
        assert reply.status_code == 200
        observed = reply.json()["plan"] if lookup_reader else reply.json()
        print("SERVICE_PLAN_READ_SNAPSHOT", {"finalize_writer": finalize_writer,
              "reader_pid": reader_pid[0], "writer_pids": sorted(writer_pids),
              "revision": observed["revision"], "total": observed["total_portions"],
              "allocated": observed["allocated_portions"], "status": observed["status"]})
        # Compare the whole response, including allocation metadata/provenance and status.
        assert observed in (old, new), "GET combined fields from different committed snapshots"
        assert get_plan(reader, pid).json() == new


def lookup_plan(client, menu, operation, **overrides):
    intents = client.get("/auth/intents").json()
    matching = next(i for i in intents if i["result_id"] == operation["operation_id"])
    params = dict(site_id=SITE_A, operation_date=DAY, service_ref="lunch", menu_id=menu,
                  business_operation_ref="plan-create", intent_id=matching["intent_id"])
    return client.get(BASE + "/lookup", params={**params, **overrides})


def test_lookup_exact_create_identity_reads_current_snapshot_without_domain_writes(stock_database):
    from fwi.infrastructure.database.models_service_plans import ServicePlanOperation
    with plan_client(stock_database) as (client, menu):
        created = new_plan(client, menu).json()
        plan_id = created["plan"]["plan_id"]
        allocate_to(client, plan_id, "alloc", 0)
        with stock_database() as session:
            before = session.scalar(select(func.count()).select_from(ServicePlanOperation))
        response = lookup_plan(client, menu, created)
        assert response.status_code == 200, response.text
        value = response.json()
        assert value["operation_id"] == created["operation_id"]
        assert value["business_operation_ref"] == "plan-create"
        assert value["plan"] == get_plan(client, plan_id).json()
        assert value["plan"]["allocated_portions"] == 0
        assert value["plan"]["total_portions"] == 10
        assert response.headers["cache-control"] == "no-store"
        with stock_database() as session:
            assert session.scalar(select(func.count()).select_from(ServicePlanOperation)) == before


@pytest.mark.parametrize("override", [
    {"operation_date": "2026-12-04"}, {"service_ref": "another"},
    {"business_operation_ref": "another"}, {"menu_id": "99999999-9999-4999-8999-999999999999"},
    {"intent_id": "99999999-9999-4999-8999-999999999999"}, {"site_id": str(SITE_B_ID)},
])
def test_lookup_identity_mismatch_does_not_confirm_or_leak(stock_database, override):
    with plan_client(stock_database) as (client, menu):
        created = new_plan(client, menu).json()
        result = lookup_plan(client, menu, created, **override)
        assert result.status_code == 404, result.text
        assert result.json() == {"detail": "not found"}


def test_menu_catalogue_is_authorized_scoped_and_matches_persisted_source(stock_database):
    with plan_client(stock_database) as (client, menu):
        response = client.get("/p1/v0.1/menus", params={"site_id": SITE_A})
        assert response.status_code == 200, response.text
        values = response.json()
        assert any(m["menu_id"] == menu and m["menu_code"] == "SYN-PLAN-MENU" for m in values)
        assert all(m["site_id"] == SITE_A and m["organization_id"] == ORG for m in values)
        assert response.headers["cache-control"] == "no-store"
        foreign = client.get("/p1/v0.1/menus", params={"site_id": str(SITE_B_ID)})
        assert foreign.status_code == 404


def test_lookup_private_intent_and_menu_reader_permission_are_separate(stock_database):
    from p1_support import register_p1_intent
    with plan_client(stock_database) as (client, menu):
        created = new_plan(client, menu).json()
        intent = client.get("/auth/intents").json()[-1]["intent_id"]
        uncommitted = register_p1_intent(client, SITE_A)
        assert lookup_plan(client, menu, created, intent_id=uncommitted).status_code == 404
        query = dict(site_id=SITE_A, operation_date=DAY, service_ref="lunch", menu_id=menu,
                     business_operation_ref="plan-create", intent_id=intent)
        login_client(client, "site_a_reader")
        # Site readers can read menus/plans, never another principal's private receipt.
        assert client.get("/p1/v0.1/menus", params={"site_id": SITE_A}).status_code == 200
        assert get_plan(client, created["plan"]["plan_id"]).status_code == 200
        assert client.get(BASE + "/lookup", params=query).status_code == 404
        login_client(client, "site_b_writer")
        assert client.get(BASE + "/lookup", params=query).status_code == 404
        assert client.get("/p1/v0.1/menus", params={"site_id": SITE_A}).status_code == 404
        client.cookies.clear()
        assert client.get(BASE + "/lookup", params=query).status_code == 401
        assert client.get("/p1/v0.1/menus", params={"site_id": SITE_A}).status_code == 401


def test_lookup_and_menu_catalogue_recheck_revoked_membership(stock_database):
    from fwi.infrastructure.database.models import Principal, Membership
    with plan_client(stock_database) as (client, menu):
        created = new_plan(client, menu).json()
        assert lookup_plan(client, menu, created).status_code == 200
        with stock_database() as session, session.begin():
            principal = session.scalar(select(Principal).where(Principal.username == "site_a_writer"))
            member = session.scalar(select(Membership).where(
                Membership.principal_id == principal.principal_id, Membership.site_id == UUID(SITE_A)))
            member.active = False
        # GET /auth/intents also hides revoked-site receipts; query the known immutable intent directly.
        from fwi.infrastructure.database.models import WriteIntent
        with stock_database() as session:
            intent = session.scalar(select(WriteIntent.intent_id).where(WriteIntent.result_id == UUID(created["operation_id"])))
        params = dict(site_id=SITE_A, operation_date=DAY, service_ref="lunch", menu_id=menu,
                      business_operation_ref="plan-create", intent_id=str(intent))
        assert client.get(BASE + "/lookup", params=params).status_code == 404
        assert client.get("/p1/v0.1/menus", params={"site_id": SITE_A}).status_code == 404
