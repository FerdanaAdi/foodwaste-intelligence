"""Additive upgrade and transaction rollback in explicitly owned UUID schemas."""
import os
from pathlib import Path
from uuid import uuid4
import pytest
from sqlalchemy import text,event,inspect
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.engine import make_url
from alembic import command
from alembic.config import Config
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fwi.infrastructure.database.session import create_engine_for_url,create_session_factory
from fwi.infrastructure.database.models import Base
from test_demo_postgresql import verify_test_target,drop_created_schema

@pytest.mark.parametrize('fail_ddl',[False,True])
def test_upgrade_obs0012_preserves_history_and_rolls_back_partial_ddl(fail_ddl):
    url=os.environ.get('FWI_TEST_DATABASE_URL')
    if not url:pytest.skip('PostgreSQL not configured')
    schema='fwi_demo_test_'+uuid4().hex;engine=create_engine_for_url(url);factory=None;oid=None
    try:
        with engine.begin() as c:
            verify_test_target(c,schema);c.execute(text('CREATE SCHEMA "'+schema+'"'))
            created=c.scalar(text('SELECT oid FROM pg_namespace WHERE nspname=:s'),{'s':schema})
        oid=created;scoped=make_url(url).update_query_dict({'options':'-csearch_path='+schema})
        factory=create_session_factory(scoped.render_as_string(hide_password=False))
        cfg=Config(str(Path(__file__).resolve().parents[1]/'alembic.ini'))
        with factory.kw['bind'].begin() as c:
            cfg.attributes['connection']=c;command.upgrade(cfg,'obs_0012')
            before={t:c.scalar(text('SELECT count(*) FROM "'+t+'"')) for t in inspect(c).get_table_names() if t!='alembic_version'}
        def fail(conn,cursor,statement,params,context,many):
            if 'CREATE TABLE p1_ccp_entries' in statement:raise SQLAlchemyError('Synthetic partial DDL rollback')
        if fail_ddl:event.listen(factory.kw['bind'],'before_cursor_execute',fail)
        try:
            if fail_ddl:
                with pytest.raises(SQLAlchemyError):
                    with factory.kw['bind'].begin() as c:
                        cfg.attributes['connection']=c;command.upgrade(cfg,'head')
            else:
                with factory.kw['bind'].begin() as c:
                    cfg.attributes['connection']=c;command.upgrade(cfg,'head')
        finally:
            if fail_ddl:event.remove(factory.kw['bind'],'before_cursor_execute',fail)
        with factory.kw['bind'].connect() as c:
            assert c.scalar(text('SELECT version_num FROM alembic_version'))==('obs_0012' if fail_ddl else 'ccp_0013')
            assert {t:c.scalar(text('SELECT count(*) FROM "'+t+'"')) for t in before}==before
            if fail_ddl:assert not any(t.startswith('p1_ccp_') for t in inspect(c).get_table_names())
            else:
                assert compare_metadata(MigrationContext.configure(c),Base.metadata)==[]
                assert all(c.scalar(text('SELECT count(*) FROM "'+t+'"'))==0 for t in inspect(c).get_table_names() if t.startswith('p1_ccp_'))
    finally:
        if factory:factory.kw['bind'].dispose()
        if oid is not None:
            with engine.begin() as c:drop_created_schema(c,schema,oid)
        engine.dispose()
