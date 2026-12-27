"""Inventory serialization regressions: real PostgreSQL, existing guarded UUID fixtures only."""
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, ExitStack
from decimal import Decimal
from uuid import UUID

import pytest
from sqlalchemy import select, text, func
from sqlalchemy.exc import SQLAlchemyError

from auth_support import TestClient, login_client
from p1_support import p1_post, register_p1_intent
from test_demo_postgresql import database, verify_test_target  # noqa: F401
from test_p1_postgresql import receipt_payload, lot_payload, movement_payload, SITE_A, SITE_B_ID, ORG
from fwi.api.app import create_app
from fwi.application import p1, security
from fwi.infrastructure.database.models import AuditEvent, Membership, Principal, WriteIntent
from fwi.infrastructure.database.models_p1 import P1InventoryMovement


@pytest.fixture
def stock_database(database):
    with database() as session:
        connection = session.connection()
        schema = session.scalar(text("SELECT current_schema()"))
        verify_test_target(connection, schema)
        owner = session.scalar(text(
            "SELECT nspowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) "
            "FROM pg_namespace WHERE nspname=:s"), {"s": schema})
        assert owner is True
        assert schema in session.scalar(text("SHOW search_path"))
        print("STAGE2_SCHEMA " + json.dumps({"schema": schema, "owner": "fwi_test",
                                            "database": "fwi_demo_test", "search_path_verified": True}))
    return database


@contextmanager
def clients_and_lot(factory, second_writer=False):
    app = create_app()
    try:
        with ExitStack() as stack:
            first = stack.enter_context(TestClient(app))
            receipt = p1_post(first, "/p1/v0.1/receipts", receipt_payload(), SITE_A)
            assert receipt.status_code == 201
            lot = p1_post(first, "/p1/v0.1/receipts/" + receipt.json()["receipt_id"] + "/lots",
                          {**lot_payload(), "quantity": "10.00"}, SITE_A)
            assert lot.status_code == 201
            second = None
            if second_writer:
                # Explicit bootstrap only in this test's owned UUID schema, never normal app startup.
                with factory() as session, session.begin():
                    principal = session.scalar(select(Principal).where(Principal.username == "site_a_reader"))
                    member = session.scalar(select(Membership).where(
                        Membership.principal_id == principal.principal_id, Membership.site_id == UUID(SITE_A)))
                    member.role = "writer"
                    security.security_audit(session, None, "auth_memberships", member.membership_id,
                                            "test_fixture", "Second synthetic writer; disposable Stage2 schema only")
                second = TestClient(app)
                stack.callback(second.close)
                login_client(second, "site_a_reader")
            yield first, second, lot.json()["lot_id"]
    finally:
        app.state.session_factory.kw["bind"].dispose()


def movement_snapshot(factory, lot_id):
    with factory() as session:
        rows = session.scalars(select(P1InventoryMovement).where(
            P1InventoryMovement.lot_id == UUID(lot_id))).all()
        audits = session.scalars(select(AuditEvent).where(
            AuditEvent.entity_type == "p1_inventory_movements")).all()
        assert {a.entity_id for a in audits} == {row.movement_id for row in rows}
        return {"movements": len(rows), "movement_audits": len(audits),
                "audit_actors": [str(a.actor_principal_id) for a in audits]}


@pytest.mark.parametrize("quantity,statuses,remaining", [
    ("7.00", [201, 422], "3.00"), ("4.00", [201, 201], "2.00"),
])
def test_shared_lot_outflows_are_serialized_for_distinct_writers(
        stock_database, monkeypatch, quantity, statuses, remaining):
    factory = stock_database
    with clients_and_lot(factory, second_writer=True) as (first, second, lot_id):
        intents = [register_p1_intent(c, SITE_A) for c in (first, second)]
        at_first_check, second_ready, second_checked = (threading.Event() for _ in range(3))
        release_first = threading.Event()
        local = threading.local()
        pids, seen = {}, []
        original_unit, original_allowed = p1.unit, p1.operations_domain.movement_allowed

        @contextmanager
        def traced_unit(factory, access):
            with original_unit(factory, access) as session:
                local.actor = access.principal.username
                pids[local.actor] = session.scalar(text("SELECT pg_backend_pid()"))
                if local.actor == "site_a_reader":
                    second_ready.set()
                try:
                    yield session
                finally:
                    del local.actor

        def traced_allowed(stock, direction, quantity):
            seen.append((local.actor, str(stock)))
            if local.actor == "site_a_writer":
                at_first_check.set()
                assert release_first.wait(8), "First worker was not explicitly released"
            else:
                second_checked.set()
            return original_allowed(stock, direction, quantity)

        monkeypatch.setattr(p1, "unit", traced_unit)
        monkeypatch.setattr(p1.operations_domain, "movement_allowed", traced_allowed)
        lock_observed = False
        with ThreadPoolExecutor(max_workers=2) as pool:
            one = pool.submit(first.post, "/p1/v0.1/lots/" + lot_id + "/movements",
                              json=movement_payload(quantity=quantity), headers={"X-FWI-Intent": intents[0]})
            try:
                assert at_first_check.wait(4), "First transaction did not reach stock validation"
                two = pool.submit(second.post, "/p1/v0.1/lots/" + lot_id + "/movements",
                                  json=movement_payload(quantity=quantity), headers={"X-FWI-Intent": intents[1]})
                assert second_ready.wait(4), "Second independent principal did not enter the transaction"
                deadline = time.monotonic() + 2
                with factory.kw["bind"].connect() as monitor:
                    while time.monotonic() < deadline:
                        if second_checked.is_set():
                            break
                        lock_observed = bool(monitor.scalar(text(
                            "SELECT :first = ANY(pg_blocking_pids(:second))"),
                            {"first": pids["site_a_writer"], "second": pids["site_a_reader"]}))
                        if lock_observed:
                            break
                        second_checked.wait(.01)  # condition wait; success requires observed progress/DB lock
                assert second_checked.is_set() or lock_observed, "No evidence of either overlap or serialization"
            finally:
                release_first.set()
            replies = [one.result(timeout=10), two.result(timeout=10)]
        stock = Decimal(first.get("/p1/v0.1/lots/" + lot_id).json()["observed_stock"])
        snapshot = movement_snapshot(factory, lot_id)
        print("STAGE2_RACE " + json.dumps({"http_statuses": [v.status_code for v in replies],
              "stock_reads": seen, "database_lock_observed": lock_observed,
              "final_stock": str(stock), **snapshot}))
        assert sorted(v.status_code for v in replies) == statuses
        assert lock_observed, "Second writer must wait on the shared lot, not only on actor/intent locks"
        assert stock == Decimal(remaining)
        assert snapshot["movements"] == snapshot["movement_audits"] == statuses.count(201)
        assert all(actor != "None" for actor in snapshot["audit_actors"])


def test_audit_failure_rolls_back_movement_intent_and_releases_lot(stock_database, monkeypatch):
    factory = stock_database
    with clients_and_lot(factory, second_writer=True) as (first, second, lot_id):
        intent = register_p1_intent(first, SITE_A)
        baseline = movement_snapshot(factory, lot_id)
        original_audit = p1.audit

        def failing_audit(session, record, actor=None, event_id=None, *, entity_id):
            original_audit(session, record, actor, event_id, entity_id=entity_id)
            if isinstance(record, P1InventoryMovement):
                raise SQLAlchemyError("Stage2 controlled failure after movement and audit flush")

        with monkeypatch.context() as scope:
            scope.setattr(p1, "audit", failing_audit)
            failed = first.post("/p1/v0.1/lots/" + lot_id + "/movements",
                                json=movement_payload(quantity="7"), headers={"X-FWI-Intent": intent})
        assert failed.status_code == 503
        assert movement_snapshot(factory, lot_id) == baseline
        assert Decimal(first.get("/p1/v0.1/lots/" + lot_id).json()["observed_stock"]) == Decimal("10")
        with factory() as session:
            saved_intent = session.get(WriteIntent, UUID(intent))
            assert saved_intent.state == "registered" and saved_intent.result_id is None
        # A distinct authorized request, not an automatic retry of the UNKNOWN operation.
        accepted = p1_post(second, "/p1/v0.1/lots/" + lot_id + "/movements",
                           movement_payload(quantity="7"), SITE_A)
        assert accepted.status_code == 201
        assert Decimal(second.get("/p1/v0.1/lots/" + lot_id).json()["observed_stock"]) == Decimal("3")
        after = movement_snapshot(factory, lot_id)
        assert after["movements"] == after["movement_audits"] == 1


@pytest.mark.parametrize("simultaneous", [False, True])
def test_one_intent_cannot_deduct_the_same_lot_twice(stock_database, simultaneous):
    factory = stock_database
    with clients_and_lot(factory) as (client, _, lot_id):
        intent = register_p1_intent(client, SITE_A)
        barrier = threading.Barrier(2)

        def submit():
            if simultaneous:
                barrier.wait(timeout=4)
            return client.post("/p1/v0.1/lots/" + lot_id + "/movements",
                               json=movement_payload(quantity="4"), headers={"X-FWI-Intent": intent})
        if simultaneous:
            with ThreadPoolExecutor(max_workers=2) as pool:
                futures = [pool.submit(submit) for _ in range(2)]
                replies = [f.result(timeout=10) for f in futures]
        else:
            replies = [submit(), submit()]
        assert sorted(r.status_code for r in replies) == [201, 409]
        assert Decimal(client.get("/p1/v0.1/lots/" + lot_id).json()["observed_stock"]) == Decimal("6")
        snapshot = movement_snapshot(factory, lot_id)
        assert snapshot["movements"] == snapshot["movement_audits"] == 1
        with factory() as session:
            record = session.get(WriteIntent, UUID(intent))
            assert record.state == "committed"
            assert str(record.result_id) == next(r.json()["movement_id"] for r in replies if r.status_code == 201)


@pytest.mark.parametrize("quantity", ["10.01", "-1"])
def test_invalid_outflow_has_no_stock_or_audit_side_effect(stock_database, quantity):
    with clients_and_lot(stock_database) as (client, _, lot_id):
        before = movement_snapshot(stock_database, lot_id)
        result = p1_post(client, "/p1/v0.1/lots/" + lot_id + "/movements",
                         movement_payload(quantity=quantity), SITE_A)
        assert result.status_code == 422
        assert movement_snapshot(stock_database, lot_id) == before
        assert Decimal(client.get("/p1/v0.1/lots/" + lot_id).json()["observed_stock"]) == Decimal("10")


def test_foreign_site_cannot_read_or_mutate_lot(stock_database):
    with clients_and_lot(stock_database) as (client, _, lot_id):
        before = movement_snapshot(stock_database, lot_id)
        login_client(client, "site_b_writer")
        denied_read = client.get("/p1/v0.1/lots/" + lot_id)
        denied_write = p1_post(client, "/p1/v0.1/lots/" + lot_id + "/movements",
                               movement_payload(quantity="1"), SITE_B_ID)
        assert denied_read.status_code == denied_write.status_code == 404
        assert lot_id not in denied_read.text and lot_id not in denied_write.text
        assert movement_snapshot(stock_database, lot_id) == before


def test_explicit_operation_day_is_not_inferred_from_timestamp_or_foreign_site(stock_database):
    app = create_app()
    try:
        with TestClient(app) as client:
            ids = {}
            for day in ["2026-12-03", "2026-12-04"]:
                event = client.post("/demo/v0.1/events", json={
                    "organization_id": ORG, "site_id": SITE_A, "event_type": "actual_loss_discard",
                    "operation_date": day, "occurred_at": "2026-12-03T23:30:00Z"})
                assert event.status_code == 201
                ids[day] = event.json()["event_id"]
            response = client.get("/demo/v0.1/events", params={
                "site_id": SITE_A, "operation_date_from": "2026-12-03", "operation_date_to": "2026-12-03"})
            assert response.status_code == 200
            assert [e["event_id"] for e in response.json()["events"]] == [ids["2026-12-03"]]
            with stock_database() as session:
                audit = session.scalar(select(AuditEvent).where(AuditEvent.event_id == UUID(ids["2026-12-03"])))
                assert audit.actor_principal_id is not None and audit.recorded_at is not None
            login_client(client, "site_b_writer")
            denied = client.get("/demo/v0.1/events", params={"site_id": SITE_A})
            assert denied.status_code in (403, 404)
            assert ids["2026-12-03"] not in denied.text and ids["2026-12-04"] not in denied.text
    finally:
        app.state.session_factory.kw["bind"].dispose()


def test_portion_counts_preserve_missing_zero_and_reject_fractional_negative(stock_database):
    app = create_app()
    try:
        with TestClient(app) as client:
            for count in [None, 0, 7]:
                body = {"organization_id": ORG, "site_id": SITE_A, "served_count": count,
                        "served_mass": None, "mass_basis": None}
                saved = p1_post(client, "/p1/v0.1/services", body, SITE_A)
                assert saved.status_code == 201
                record = saved.json()
                assert record["served_count"] == count and record["served_mass"] is None
                assert "population_estimate" not in record
                persisted = client.get("/p1/v0.1/services/" + record["service_id"])
                assert persisted.status_code == 200 and persisted.json()["served_count"] == count
                with stock_database() as session:
                    audit = session.scalar(select(AuditEvent).where(AuditEvent.entity_id == UUID(record["service_id"])))
                    assert audit.actor_principal_id is not None and audit.entity_type == "p1_meal_services"
            with stock_database() as session:
                before_audits = session.scalar(select(func.count()).select_from(AuditEvent).where(
                    AuditEvent.entity_type == "p1_meal_services"))
            for invalid in [-1, 1.5]:
                rejected = p1_post(client, "/p1/v0.1/services",
                                   {"organization_id": ORG, "site_id": SITE_A, "served_count": invalid}, SITE_A)
                assert rejected.status_code == 422
            # Intent registration is separately audited; no rejected service row is created.
            with stock_database() as session:
                from fwi.infrastructure.database.models_p1 import P1MealService
                assert session.scalar(select(func.count()).select_from(P1MealService)) == 3
                assert session.scalar(select(func.count()).select_from(AuditEvent).where(
                    AuditEvent.entity_type == "p1_meal_services")) == before_audits == 3
    finally:
        app.state.session_factory.kw["bind"].dispose()


def test_menu_has_no_silent_day_portion_allocation_contract(stock_database):
    app = create_app()
    try:
        with TestClient(app) as client:
            response = p1_post(client, "/p1/v0.1/menus",
                               {"organization_id": ORG, "site_id": SITE_A, "menu_code": "SYN-STAGE2",
                                "name": "Menu sintetis uji", "operation_date": "2026-12-03",
                                "planned_portions": 1321}, SITE_A)
            assert response.status_code == 422  # extra fields fail closed, not a new policy
            with stock_database() as session:
                from fwi.infrastructure.database.models_p1 import P1Menu
                assert session.scalar(select(func.count()).select_from(P1Menu)) == 0
    finally:
        app.state.session_factory.kw["bind"].dispose()
