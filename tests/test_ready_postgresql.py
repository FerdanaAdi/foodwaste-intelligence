"""GET /ready: honest database readiness, separate from the liveness-only GET /health."""
import os
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import text

from fwi.api.app import create_app
from fwi.infrastructure.database.session import DATABASE_URL_ENV
from test_demo_postgresql import database  # noqa: F401 (shared real-PostgreSQL fixture)


def _client_without_database() -> TestClient:
    with patch.dict(os.environ, {}, clear=False):
        os.environ.pop(DATABASE_URL_ENV, None)
        return TestClient(create_app())


def test_not_configured_is_not_ready_and_leaks_nothing():
    response = _client_without_database().get('/ready')
    assert response.status_code == 503
    assert response.json() == {'ready': False, 'database': 'not_configured', 'migrations': 'unknown'}
    assert response.headers['cache-control'] == 'no-store'


def test_unreachable_database_is_not_ready_without_error_detail():
    with patch.dict(os.environ, {DATABASE_URL_ENV: 'postgresql+psycopg://nobody@127.0.0.1:1/none'}, clear=False):
        response = TestClient(create_app()).get('/ready')
    assert response.status_code == 503
    body = response.json()
    assert body == {'ready': False, 'database': 'unreachable', 'migrations': 'unknown'}
    assert '127.0.0.1' not in response.text and 'nobody' not in response.text and 'psycopg' not in response.text


def test_migrated_schema_is_ready(database):
    response = TestClient(create_app()).get('/ready')
    assert response.status_code == 200
    assert response.json() == {'ready': True, 'database': 'ok', 'migrations': 'current'}


def test_schema_behind_the_code_is_not_ready_and_health_still_reports_liveness(database):
    client = TestClient(create_app())
    factory = client.app.state.session_factory
    with factory() as session, session.begin():
        session.execute(text("UPDATE alembic_version SET version_num = 'demo_0001'"))   # only inside the isolated test schema
    response = client.get('/ready')
    assert response.status_code == 503
    assert response.json() == {'ready': False, 'database': 'migrations_behind', 'migrations': 'behind'}
    # liveness is independent: the process is up even when it should not take traffic
    health = client.get('/health')
    assert health.status_code == 200 and health.json()['status'] == 'ok'
    assert health.json()['database']['connectivity'] == 'not_checked'


def test_ready_is_read_only(database):
    client = TestClient(create_app())
    factory = client.app.state.session_factory

    def counts():
        with factory() as session:
            return {t: session.execute(text(f'SELECT count(*) FROM {t}')).scalar() for t in ('waste_events', 'measurements', 'audit_events')}
    before = counts()
    for _ in range(3):
        assert client.get('/ready').status_code == 200
    assert counts() == before
