"""Old exec_0011 history survives additive migration and a forced DDL rollback."""
from pathlib import Path
from uuid import uuid4
from datetime import datetime,date,timezone
import os,ast
from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.autogenerate import compare_metadata
from sqlalchemy import text,inspect
from sqlalchemy.engine import make_url
from fwi.infrastructure.database.session import create_engine_for_url,create_session_factory
from fwi.infrastructure.database.models import Base
from fwi.infrastructure.database import models_p1
from fwi.infrastructure.database.models_p1 import P1Menu,P1Recipe,P1ProductionBatch
from fwi.infrastructure.database.models_service_plans import ServicePlan
from fwi.infrastructure.database.models_execution import Execution,ExecutionDispatch
from fwi.infrastructure.database.demo_seed import seed_demo
from test_demo_postgresql import verify_test_target,drop_created_schema
from test_p1_postgresql import ORG,SITE_A

def test_exec0011_dispatch_history_is_preserved_and_partial_ddl_rolls_back(monkeypatch):
    engine=create_engine_for_url(os.environ["FWI_TEST_DATABASE_URL"])
    schema="fwi_demo_test_"+uuid4().hex;created_oid=None;factory=None
    try:
        with engine.begin() as c:
            verify_test_target(c,schema);c.execute(text('CREATE SCHEMA "'+schema+'"'))
            created_oid=c.scalar(text("SELECT oid FROM pg_namespace WHERE nspname=:s"),{"s":schema})
        url=make_url(os.environ["FWI_TEST_DATABASE_URL"]).update_query_dict({"options":"-csearch_path="+schema})
        factory=create_session_factory(url.render_as_string(hide_password=False))
        config=Config(str(Path("alembic.ini").resolve()))
        with factory.kw["bind"].begin() as c:
            verify_test_target(c,schema);assert schema in c.scalar(text("SHOW search_path"))
            config.attributes["connection"]=c;command.upgrade(config,"exec_0011")
        seed_demo(factory)
        now=datetime.now(timezone.utc);menu,recipe,batch,plan,run,dispatch=[uuid4() for _ in range(6)]
        org=__import__("uuid").UUID(ORG);site=__import__("uuid").UUID(SITE_A)
        with factory() as s,s.begin():
            s.execute(P1Menu.__table__.insert().values(menu_id=menu,organization_id=org,site_id=site,
                menu_code="LEGACY-OBS",name="Synthetic",recorded_at=now))
            s.execute(P1Recipe.__table__.insert().values(recipe_id=recipe,organization_id=org,site_id=site,
                menu_id=menu,recipe_code="LEGACY-OBS",version_no=1,recorded_at=now))
            s.execute(P1ProductionBatch.__table__.insert().values(batch_id=batch,organization_id=org,site_id=site,
                recipe_id=recipe,operation_date=date(2026,12,3),planned_output=None,original_unit="kg",mass_basis="cooked",recorded_at=now))
            s.execute(ServicePlan.__table__.insert().values(plan_id=plan,organization_id=org,site_id=site,
                operation_date=date(2026,12,3),service_ref="lunch",menu_id=menu,total_portions=8,status="draft",
                revision=1,provenance="Synthetic old source",recorded_at=now,finalized_at=None))
            s.execute(Execution.__table__.insert().values(execution_id=run,batch_id=batch,plan_id=plan,plan_revision=1,
                organization_id=org,site_id=site,revision=1,actual_portions=None,provenance="Synthetic legacy",recorded_at=now))
            # Core explicit old columns: no fake value for a column not yet present.
            s.execute(ExecutionDispatch.__table__.insert().values(dispatch_id=dispatch,execution_id=run,
                recipient_ref="EXTERNAL-OLD",dispatched_portions=8,served_portions=4,leftover_event_id=None,
                provenance="Original dispatch fact",occurred_at=now,recorded_at=now))
        with factory.kw["bind"].connect() as c:
            before=dict(c.execute(text("SELECT * FROM p1_execution_dispatches")).mappings().one())
        from alembic import op
        original=op.create_table
        def fail(name,*a,**k):
            result=original(name,*a,**k)
            if name=="p1_dispatch_observations":raise RuntimeError("Synthetic obs_0012 DDL rollback")
            return result
        with monkeypatch.context() as m:
            m.setattr(op,"create_table",fail)
            try:
                with factory.kw["bind"].begin() as c:
                    config.attributes["connection"]=c;command.upgrade(config,"head")
            except RuntimeError as exc:assert "DDL rollback" in str(exc)
            else:raise AssertionError("Expected synthetic DDL failure")
        with factory.kw["bind"].connect() as c:
            assert c.scalar(text("SELECT version_num FROM alembic_version"))=="exec_0011"
            assert "p1_dispatch_observations" not in inspect(c).get_table_names()
            assert "dispatch_revision" not in [x["name"] for x in inspect(c).get_columns("p1_execution_dispatches")]
            assert dict(c.execute(text("SELECT * FROM p1_execution_dispatches")).mappings().one())==before
            checks=inspect(c).get_check_constraints("p1_execution_operations")
            assert "observe" not in next(x["sqltext"] for x in checks if x["name"]=="execution_operation_action")
        with factory.kw["bind"].begin() as c:
            config.attributes["connection"]=c;command.upgrade(config,"head")
            assert c.scalar(text("SELECT version_num FROM alembic_version"))=="fin_0014"
            after=dict(c.execute(text("SELECT * FROM p1_execution_dispatches")).mappings().one())
            assert {k:after[k] for k in before}==before
            assert all(after[k] is None for k in ["dispatch_revision","finalized_at","finalized_by","finalization_provenance"])
            assert c.scalar(text("SELECT count(*) FROM p1_dispatch_observations"))==0
            assert compare_metadata(MigrationContext.configure(c),Base.metadata)==[]
            checks=inspect(c).get_check_constraints("p1_execution_operations")
            widened=next(x["sqltext"] for x in checks if x["name"]=="execution_operation_action")
            assert "observe" in widened and "finalize" in widened
        # New API also accepts an unchanged old dispatch whose added revision column is NULL.
        monkeypatch.setenv("FWI_DATABASE_URL",url.render_as_string(hide_password=False))
        from fwi.api.app import create_app
        from auth_support import TestClient
        from p1_support import p1_post
        from test_service_plans_postgresql import command as body
        app=create_app()
        try:
            with TestClient(app) as client:
                response=p1_post(client,"/p1/v0.1/executions/"+str(run)+"/dispatches/"+str(dispatch)+"/observations",
                    body("legacy-observe",recipient_ref="EXTERNAL-OLD",expected_dispatch_revision=0,
                         served_portions=5,occurred_at=now.isoformat()),SITE_A)
                assert response.status_code==201,response.text
                item=response.json()["execution"]["dispatches"][0]
                assert item["dispatch_revision"]==1 and item["original_served_portions"]==4
                assert item["served_portions"]==5 and len(item["observations"])==1
        finally:app.state.session_factory.kw["bind"].dispose()
        print("OBS_MIGRATION legacy_dispatch_preserved=True no_backfill=True transactional_constraint_rollback=True")
    finally:
        if factory is not None:factory.kw["bind"].dispose()
        if created_oid is not None:
            with engine.begin() as c:drop_created_schema(c,schema,created_oid)
        engine.dispose()
