"""HTTP boundary for the grounded context route (T3 Stage 2B-S1).

``GET /p2/v0.1/recommendations/{id}/grounded-context?site_id=`` runs through the real
authenticated router, real session cookies and the real site permission check. The
PostgreSQL tests use the guarded per-test synthetic schema fixture from
test_demo_postgresql and require FWI_TEST_DATABASE_URL; without it they fail or skip
and must not be reported as PASS. The 503 test needs no database and runs anywhere.
"""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient as RawClient
from sqlalchemy import select

from auth_support import TestClient, login_client
from test_demo_postgresql import database  # noqa: F401  (shared isolated schema fixture)
from fwi.api.app import create_app
from fwi.application import security
from fwi.infrastructure.database.demo_seed import ORGANIZATION_ID, SITE_ID
from fwi.infrastructure.database.models import AuthSession, Principal
from fwi.infrastructure.database.models_p1 import P2Recommendation
from fwi.infrastructure.ingress import local_server_config

ORG = ORGANIZATION_ID
SITE_A = SITE_ID
ALERT_ID = uuid.UUID('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1')
TARGET = uuid.UUID('dddddddd-dddd-4ddd-8ddd-ddddddddddd1')
RECORDED = datetime(2026, 11, 5, 7, 0, tzinfo=timezone.utc)
ROUTE = f'/p2/v0.1/recommendations/{ALERT_ID}/grounded-context'
HIDDEN = ('ack_actor', 'ack_at', 'ack_reason', 'organization_id')


def insert_alert(factory):
    with factory() as session, session.begin():
        session.add(P2Recommendation(
            recommendation_id=ALERT_ID, organization_id=ORG, site_id=SITE_A,
            rule_code='event_coverage_insufficient', rule_version='p2-rules-provisional-v0',
            target_type='waste_event', target_ref=TARGET,
            detected_issue='Event has no usable observation.', coverage='partial',
            recommended_action='Review the observations recorded for this event.',
            state='open', recorded_at=RECORDED))


def recommendation_rows(factory):
    with factory() as session:
        rows = session.scalars(select(P2Recommendation)).all()
        return sorted((r.recommendation_id, r.state, r.ack_at, r.ack_actor, r.ack_reason,
                       r.detected_issue, r.recommended_action) for r in rows)


def close(app):
    app.state.session_factory.kw['bind'].dispose()


def test_authorized_site_a_gets_the_grounded_envelope_over_http(database):
    insert_alert(database)
    before = recommendation_rows(database)
    app = create_app()
    try:
        with TestClient(app) as client:  # site_a_writer session from the real login route
            response = client.get(ROUTE, params={'site_id': str(SITE_A)})
    finally:
        close(app)
    assert response.status_code == 200
    assert response.headers['cache-control'] == 'no-store'
    body = response.json()
    assert body['status'] == 'grounded_context_only'
    assert body['inference'] == {'status': 'provider_not_configured', 'generated_answer': None}
    evidence = body['evidence'][0]
    assert evidence['citation'] == {'type': 'p2_recommendation', 'id': str(ALERT_ID),
                                    'rule_version': 'p2-rules-provisional-v0'}
    assert evidence['stored_text_is_data'] is True
    assert evidence['fields']['coverage'] == 'partial'
    assert body['target_reference'] == {'target_type': 'waste_event', 'target_ref': str(TARGET),
                                        'dereferenced': False}
    assert body['limitations'] and body['reason'] is None
    for hidden in HIDDEN:
        assert hidden not in response.text
    assert recommendation_rows(database) == before  # GET writes no recommendation rows


def test_foreign_site_principal_gets_a_concealed_404_with_no_record_content(database):
    insert_alert(database)
    app = create_app()
    try:
        with TestClient(app) as client_b:
            login_client(client_b, 'site_b_writer')  # membership exists only for Site B
            response = client_b.get(ROUTE, params={'site_id': str(SITE_A)})
    finally:
        close(app)
    assert response.status_code == 404
    assert response.json() == {'detail': 'not found'}
    assert str(ALERT_ID) not in response.text and 'Event has no usable' not in response.text


def test_unknown_id_is_insufficient_evidence_without_a_global_claim(database):
    insert_alert(database)
    app = create_app()
    try:
        with TestClient(app) as client:
            response = client.get(
                f'/p2/v0.1/recommendations/{uuid.uuid4()}/grounded-context',
                params={'site_id': str(SITE_A)})
    finally:
        close(app)
    assert response.status_code == 200
    body = response.json()
    assert body['status'] == 'insufficient_evidence'
    assert body['evidence'] == [] and body['target_reference'] is None
    assert 'does not exist' not in body['reason']


def test_anonymous_and_revoked_sessions_are_rejected_with_401(database):
    insert_alert(database)
    app = create_app()
    try:
        with TestClient(app) as client:
            client.cookies.clear()  # no session cookie at all
            anonymous = client.get(ROUTE, params={'site_id': str(SITE_A)})
        with TestClient(app) as revoked_client:
            with database() as session, session.begin():
                pid = session.scalar(select(Principal.principal_id).where(
                    Principal.username == 'site_a_writer'))
                for row in session.scalars(select(AuthSession).where(AuthSession.principal_id == pid)):
                    row.revoked = True
            revoked = revoked_client.get(ROUTE, params={'site_id': str(SITE_A)})
    finally:
        close(app)
    assert anonymous.status_code == 401
    assert revoked.status_code == 401


def test_malformed_identifiers_return_422_and_no_store(database):
    insert_alert(database)
    app = create_app()
    try:
        with TestClient(app) as client:
            bad_id = client.get('/p2/v0.1/recommendations/not-a-uuid/grounded-context',
                                params={'site_id': str(SITE_A)})
            bad_site = client.get(ROUTE, params={'site_id': 'not-a-uuid'})
    finally:
        close(app)
    assert bad_id.status_code == 422 and bad_site.status_code == 422
    assert bad_id.headers['cache-control'] == 'no-store'
    assert 'not-a-uuid' not in bad_id.text  # validation echo is suppressed


def test_database_absent_returns_503_without_any_database(monkeypatch):
    # No database fixture: FWI_DATABASE_URL is removed, so the session factory is None.
    monkeypatch.delenv('FWI_DATABASE_URL', raising=False)
    app = create_app()
    assert app.state.session_factory is None
    # Same ingress and peer setup as auth_support.TestClient, without its login/seed steps.
    config = local_server_config(app)
    config.load()
    client = RawClient(config.loaded_app, base_url=security.ORIGIN,
                       headers={'Origin': security.ORIGIN}, client=('127.0.0.1', 50000))
    response = client.get(ROUTE, params={'site_id': str(SITE_A)})
    assert response.status_code == 503
    assert response.headers['cache-control'] == 'no-store'
