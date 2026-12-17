"""Protected transactions bound both lock waits and single statements (FWI-FINAL-DEV-01). Requires
FWI_TEST_DATABASE_URL; the settings are transaction-local, so nothing outlives the test transaction."""
import pytest
from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from test_demo_postgresql import database  # noqa: F401  (shared isolated schema fixture)
from fwi.application import security


def test_protected_transactions_set_lock_and_statement_timeouts(database):
    with database() as session, session.begin():
        security.transaction_settings(session)
        assert session.scalar(text('SHOW lock_timeout')) == '5s'
        assert session.scalar(text('SHOW statement_timeout')) == '30s'
    with database() as session:  # SET LOCAL does not leak to the next transaction
        assert session.scalar(text('SHOW statement_timeout')) in ('0', '0ms')


def test_a_slow_statement_is_cancelled_by_the_statement_timeout(database, monkeypatch):
    monkeypatch.setattr(security, 'STATEMENT_TIMEOUT', '200ms')
    with pytest.raises(OperationalError) as caught:
        with database() as session, session.begin():
            security.transaction_settings(session)
            session.execute(text('SELECT pg_sleep(3)'))
    assert 'statement timeout' in str(caught.value.orig).lower()
    with database() as session, session.begin():  # the connection is usable again afterwards
        assert session.scalar(text('SELECT 1')) == 1
