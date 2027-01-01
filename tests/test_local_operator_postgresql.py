"""LOCAL_OPERATOR mode (ADR-005) against real PostgreSQL in an isolated random schema.

No password, account or login is used for the local operator. Every rejection case also proves that nothing was
stored. Standard mode keeps ADR-004 login unchanged (covered by the existing security suites)."""
from datetime import date, timedelta
from uuid import UUID
import pytest
from fastapi.testclient import TestClient as RawClient
from sqlalchemy import func, select
from auth_support import login_client
from test_demo_postgresql import database
from fwi.api.app import create_app
from fwi.application import local_operator, security
from fwi.application.local_operator import ORGANIZATION_ID, PRINCIPAL_ID, SITE_ID
from fwi.infrastructure.database.models import (AuditEvent, AuthSession, Measurement, Membership, Principal,
    WasteEvent, WriteIntent)
from fwi.infrastructure.database.models_finance import FinanceAuthority
from fwi.infrastructure.database.models_p1 import P2KpiEntry
from fwi.infrastructure.ingress import local_server_config

TODAY = date.today()


def client_for(app, base_url=security.ORIGIN, origin=security.ORIGIN, peer=('127.0.0.1', 50000)):
    config = local_server_config(app)
    config.load()
    return RawClient(config.loaded_app, base_url=base_url, headers={'Origin': origin} if origin else {}, client=peer)


def sign_in(client):
    response = client.post('/auth/local-session', json={})
    assert response.status_code == 200, response.text
    client.headers['X-CSRF-Token'] = response.json()['csrf_token']
    return response


def local_app(monkeypatch, factory, initialize=True):
    monkeypatch.setenv('FWI_RUNTIME_MODE', 'local_operator')
    if initialize:
        local_operator.initialize(factory)
    return create_app()


def count(factory, model, *where):
    with factory() as session:
        return session.scalar(select(func.count()).select_from(model).where(*where))


def intent(client, kind='event', event_id=None):
    body = {'site_id': str(SITE_ID), 'kind': kind, **({'event_id': event_id} if event_id else {})}
    response = client.post('/auth/intents', json=body)
    assert response.status_code == 201, response.text
    return response.json()['intent_id']


def manual_event(client):
    response = client.post('/demo/v0.1/events', headers={'X-FWI-Intent': intent(client)}, json=dict(
        organization_id=str(ORGANIZATION_ID), site_id=str(SITE_ID), event_type='actual_loss_discard',
        stage_code='consumption', operation_date=str(TODAY), occurred_at=f'{TODAY}T12:30:00+08:00'))
    assert response.status_code == 201, response.text
    return response.json()['event_id']


def manual_measurement(client, event_id, **values):
    body = dict(gross='3.40', tare='0.40', net='3.00', original_unit='kg', mass_basis='as_served',
                measurement_method='timbangan dapur', provenance='Ditimbang operator lokal',
                observation_status='observed', measured_at=f'{TODAY}T12:45:00+08:00')
    body.update(values)
    return client.post(f'/demo/v0.1/events/{event_id}/measurements', json=body,
                       headers={'X-FWI-Intent': intent(client, 'measurement', event_id)})


def public_body(**changes):
    body = dict(source_title='Laporan agregat sisa pangan contoh', source_publisher='Penerbit data publik contoh',
                source_url='https://data.example.org/laporan-agregat', published_on=str(TODAY - timedelta(days=10)),
                retrieved_on=str(TODAY), rows=[
                    dict(operation_date=str(TODAY - timedelta(days=12)), event_type='actual_loss_discard',
                         stage_code='consumption', mass_basis='as_served', reported_net_kg='12.5'),
                    dict(operation_date=str(TODAY - timedelta(days=12)), event_type='at_risk_surplus',
                         mass_basis='cooked', reported_net_kg='0'),
                    dict(operation_date=str(TODAY - timedelta(days=11)), event_type='actual_loss_discard',
                         mass_basis='raw')])
    body.update(changes)
    return body


def test_runtime_mode_is_standard_unless_exactly_local_operator():
    assert local_operator.runtime_mode({}) == 'standard'
    assert local_operator.runtime_mode({'FWI_RUNTIME_MODE': 'standard'}) == 'standard'
    assert local_operator.runtime_mode({'FWI_RUNTIME_MODE': 'local_operator'}) == 'local_operator'
    for value in ('LOCAL_OPERATOR', 'local', 'local_operator ', 'field'):
        with pytest.raises(RuntimeError):
            local_operator.runtime_mode({'FWI_RUNTIME_MODE': value})


def test_data_origin_labels_are_distinct():
    provenance = local_operator.provenance_for('3f0c9f0e-1d2b-4c3d-9e4f-5a6b7c8d9e0f', dict(
        source_publisher='P', source_title='T', source_url='https://e.example/x', published_on=None,
        retrieved_on=TODAY))
    assert local_operator.data_origin(provenance) == 'PUBLIC'
    assert local_operator.data_origin('Fixture sintetis FWI-DEMO-001') == 'SYNTHETIC'
    assert local_operator.data_origin('synthetic browser fixture') == 'SYNTHETIC'
    assert local_operator.data_origin('Ditimbang operator lokal') == 'MANUAL'
    assert local_operator.data_origin('PUBLIC | typed by hand | https://e.example') == 'MANUAL'


def test_standard_mode_offers_no_local_session_and_no_local_routes(database, monkeypatch):
    monkeypatch.delenv('FWI_RUNTIME_MODE', raising=False)
    app = create_app()
    try:
        client = client_for(app)
        assert client.get('/auth/mode').json() == {'mode': 'standard'}
        assert client.post('/auth/local-session', json={}).status_code == 404
        anonymous = client.get('/auth/session')
        assert anonymous.status_code == 401 and 'X-FWI-Runtime-Mode' not in anonymous.headers
        assert client.get('/local/v0.1/setup').status_code in (401, 404)
        assert client.get('/auth/preauth').status_code == 200  # ADR-004 login is unchanged
        assert count(database, AuthSession) == 0 and count(database, Principal, Principal.username == 'local-operator') == 0
        login_client(client, 'site_a_writer')
        signed_in = client.get('/auth/session')
        assert signed_in.status_code == 200 and 'X-FWI-Runtime-Mode' not in signed_in.headers
        assert 'runtime_mode' not in signed_in.json() and 'organization_id' not in signed_in.json()  # shape unchanged
        assert client.get('/local/v0.1/setup').status_code == 404  # never mounted in standard mode
    finally:
        app.state.session_factory.kw['bind'].dispose()


def test_local_mode_serves_one_internal_operator_without_any_credential(database, monkeypatch):
    app = local_app(monkeypatch, database)
    try:
        client = client_for(app)
        assert client.get('/auth/mode').json() == {'mode': 'local_operator', 'data_origins': ['MANUAL', 'PUBLIC']}
        anonymous = client.get('/auth/session')
        assert anonymous.status_code == 401 and anonymous.headers['X-FWI-Runtime-Mode'] == 'local_operator'
        assert 'X-FWI-Principal' not in anonymous.headers
        assert client.get('/auth/preauth').status_code == 404
        assert client.post('/auth/login', json={'username': 'local-operator', 'password': 'x' * 20}).status_code == 404
        issued = sign_in(client)
        assert issued.headers['X-FWI-Principal'] == str(PRINCIPAL_ID)
        assert 'httponly' in issued.headers['set-cookie'].lower() and 'secure' in issued.headers['set-cookie'].lower()
        session = client.get('/auth/session')
        assert session.status_code == 200
        body = session.json()
        assert body['principal_id'] == str(PRINCIPAL_ID) and body['runtime_mode'] == 'local_operator'
        assert body['organization_id'] == str(ORGANIZATION_ID)
        assert body['sites'] == [{'site_id': str(SITE_ID), 'permissions': sorted(security.PERMISSIONS['writer'])}]
        assert client.post('/demo/v0.1/events', json={}).status_code in (403, 409, 422)
        event_id = manual_event(client)
        measured = manual_measurement(client, event_id)
        assert measured.status_code == 201, measured.text
        assert local_operator.data_origin(measured.json()['provenance']) == 'MANUAL'
        missing = manual_measurement(client, event_id, gross=None, tare=None, net=None, observation_status='not_measured')
        assert missing.status_code == 201 and missing.json()['net'] is None  # missing stays missing, never zero
        with database() as s:
            actors = set(s.scalars(select(AuditEvent.actor_principal_id).where(AuditEvent.event_id == event_id)))
            assert actors == {PRINCIPAL_ID}
            assert s.scalar(select(func.count()).select_from(Measurement).where(Measurement.event_id == event_id)) == 2
        unsafe = client.post('/demo/v0.1/events', headers={'X-CSRF-Token': 'f' * 64}, json={})
        assert unsafe.status_code == 403  # CSRF still enforced on the issued session
    finally:
        app.state.session_factory.kw['bind'].dispose()


@pytest.mark.parametrize('case', ['foreign origin', 'no origin', 'foreign host', 'remote peer', 'plain http'])
def test_local_session_requires_loopback_exact_host_pinned_origin_and_https(database, monkeypatch, case):
    app = local_app(monkeypatch, database)
    try:
        client = {'foreign origin': lambda: client_for(app, origin='https://attacker.example'),
                  'no origin': lambda: client_for(app, origin=None),
                  'foreign host': lambda: client_for(app, base_url='https://localhost:5173'),
                  'remote peer': lambda: client_for(app, peer=('192.0.2.10', 50000)),
                  'plain http': lambda: client_for(app, base_url='http://127.0.0.1:5173')}[case]()
        assert client.post('/auth/local-session', json={}).status_code == 403
        assert count(database, AuthSession) == 0
    finally:
        app.state.session_factory.kw['bind'].dispose()


def test_ipv6_loopback_peer_is_accepted_and_foreign_host_blocks_domain_routes(database, monkeypatch):
    app = local_app(monkeypatch, database)
    try:
        sign_in(client_for(app, peer=('::1', 50000)))
        client = client_for(app)
        sign_in(client)
        assert client.get('/local/v0.1/setup').status_code == 200
        assert client.get('/local/v0.1/setup', headers={'Host': 'attacker.example'}).status_code == 403
        assert client.get(f'/demo/v0.1/events?site_id={SITE_ID}', headers={'Host': 'attacker.example'}).status_code == 403
    finally:
        app.state.session_factory.kw['bind'].dispose()


def test_initialization_is_idempotent_and_never_reenables(database, monkeypatch):
    first = local_operator.initialize(database)
    assert {'organization', 'site', 'principal', 'membership', 'finance.read', 'finance.record'} <= set(first['created'])
    totals = lambda: (count(database, Principal), count(database, Membership), count(database, FinanceAuthority),
                      count(database, P2KpiEntry), count(database, AuditEvent))
    before = totals()
    assert local_operator.initialize(database)['created'] == []
    assert totals() == before
    assert count(database, FinanceAuthority, FinanceAuthority.action == 'review') == 0
    security.disable_principal(database, PRINCIPAL_ID)
    local_operator.initialize(database)
    with database() as s:
        assert s.get(Principal, PRINCIPAL_ID).enabled is False
    app = local_app(monkeypatch, database, initialize=False)
    try:
        assert client_for(app).post('/auth/local-session', json={}).status_code == 403
    finally:
        app.state.session_factory.kw['bind'].dispose()


def test_local_session_is_refused_until_initialized(database, monkeypatch):
    app = local_app(monkeypatch, database, initialize=False)
    try:
        assert client_for(app).post('/auth/local-session', json={}).status_code == 503
        assert count(database, AuthSession) == 0
    finally:
        app.state.session_factory.kw['bind'].dispose()


def test_data_persists_across_application_restart(database, monkeypatch):
    first = local_app(monkeypatch, database)
    try:
        client = client_for(first)
        sign_in(client)
        event_id = manual_event(client)
        assert manual_measurement(client, event_id).status_code == 201
    finally:
        first.state.session_factory.kw['bind'].dispose()
    second = create_app()  # a new process view of the same persistent schema
    try:
        client = client_for(second)
        sign_in(client)
        assert client.get(f'/demo/v0.1/events/{event_id}').status_code == 200
        measurements = client.get(f'/demo/v0.1/events/{event_id}/measurements').json()
        assert [m['net'] for m in measurements] == ['3.00']
        assert local_operator.initialize(database)['created'] == []
    finally:
        second.state.session_factory.kw['bind'].dispose()


def test_public_import_keeps_provenance_values_as_reported_and_missing_distinct(database, monkeypatch):
    app = local_app(monkeypatch, database)
    try:
        client = client_for(app)
        sign_in(client)
        reference = intent(client)
        response = client.post('/local/v0.1/public-imports', json=public_body(), headers={'X-FWI-Intent': reference})
        assert response.status_code == 201, response.text
        result = response.json()
        assert result['events'] == result['measurements'] == 3 and result['data_origin'] == 'PUBLIC'
        assert local_operator.data_origin(result['provenance']) == 'PUBLIC'
        assert 'https://data.example.org/laporan-agregat' in result['provenance']
        rows = [client.get(f'/demo/v0.1/events/{e}/measurements').json()[0] for e in result['event_ids']]
        assert [r['observation_status'] for r in rows] == ['not_measured'] * 3
        assert all(r['gross'] is None and r['tare'] is None and r['net'] is None for r in rows)  # no invented mass
        assert [r['original_value_lexeme'] for r in rows] == ['12.5', '0', None]
        assert 'reports net 12.5 kg' in rows[0]['sample_context'] and 'reports net 0 kg' in rows[1]['sample_context']
        assert 'reports no value' in rows[2]['sample_context']  # missing is not zero
        with database() as s:
            committed = s.scalar(select(WriteIntent).where(WriteIntent.intent_id == reference))
            assert committed.state == 'committed' and str(committed.result_id) == result['import_id']
            assert s.scalar(select(func.count()).select_from(AuditEvent).where(AuditEvent.entity_type == 'public_imports')) == 1
        replay = client.post('/local/v0.1/public-imports', json=public_body(), headers={'X-FWI-Intent': reference})
        assert replay.status_code == 409 and count(database, WasteEvent) == 3  # no replay of a committed intent
    finally:
        app.state.session_factory.kw['bind'].dispose()


def bad_rows(**row):
    return public_body(rows=[{**public_body()['rows'][0], **row}])


@pytest.mark.parametrize('body,status', [
    (bad_rows(student_name='x'), 422), (public_body(operator_name='x'), 422), (bad_rows(child_age=7), 422),
    (public_body(source_url='http://data.example.org/x'), 422), (public_body(source_title='a | b'), 422),
    (bad_rows(reported_net_kg='-1'), 422), (bad_rows(reported_net_kg='1,5'), 422), (bad_rows(reported_net_kg='NaN'), 422),
    (bad_rows(mass_basis='kilogram'), 422), (bad_rows(event_type='donation'), 422), (public_body(rows=[]), 422),
    (public_body(rows=public_body()['rows'][:1] * 501), 422), (public_body(retrieved_on=str(TODAY + timedelta(days=1))), 422),
    (bad_rows(operation_date=str(TODAY + timedelta(days=1))), 422),
    (public_body(source_title='T' * 200, source_publisher='P' * 200, source_url='https://e.example/' + 'u' * 480), 422),
])
def test_public_import_rejections_store_nothing(database, monkeypatch, body, status):
    app = local_app(monkeypatch, database)
    try:
        client = client_for(app)
        sign_in(client)
        reference = intent(client)
        response = client.post('/local/v0.1/public-imports', json=body, headers={'X-FWI-Intent': reference})
        assert response.status_code == status, response.text
        assert count(database, WasteEvent) == count(database, Measurement) == 0
        assert count(database, AuditEvent, AuditEvent.entity_type == 'public_imports') == 0
    finally:
        app.state.session_factory.kw['bind'].dispose()


def test_public_import_requires_a_fresh_intent(database, monkeypatch):
    app = local_app(monkeypatch, database)
    try:
        client = client_for(app)
        sign_in(client)
        assert client.post('/local/v0.1/public-imports', json=public_body()).status_code == 409
        measurement_intent = intent(client, 'p1')
        assert client.post('/local/v0.1/public-imports', json=public_body(),
                           headers={'X-FWI-Intent': measurement_intent}).status_code == 409
        assert count(database, WasteEvent) == 0
    finally:
        app.state.session_factory.kw['bind'].dispose()


def test_setup_renames_site_and_organization_with_audit(database, monkeypatch):
    app = local_app(monkeypatch, database)
    try:
        client = client_for(app)
        sign_in(client)
        assert client.get('/local/v0.1/setup').json()['site_name'] == 'Dapur lokal'
        changed = client.post('/local/v0.1/setup', json={'organization_name': 'Yayasan Contoh', 'site_name': 'Dapur Contoh 1'})
        assert changed.status_code == 200 and changed.json()['site_name'] == 'Dapur Contoh 1'
        assert client.get('/local/v0.1/setup').json()['organization_name'] == 'Yayasan Contoh'
        assert client.post('/local/v0.1/setup', json={'organization_name': 'a|b', 'site_name': 'x'}).status_code == 422
        assert client.post('/local/v0.1/setup', json={'organization_name': 'a', 'site_name': 'b', 'owner': 'x'}).status_code == 422
        assert client.get('/local/v0.1/setup?x=1').status_code == 400
        assert count(database, AuditEvent, AuditEvent.entity_type == 'sites', AuditEvent.action == 'renamed') == 1
    finally:
        app.state.session_factory.kw['bind'].dispose()


def test_single_operator_keeps_kpis_held_and_ccp_needs_validation(database, monkeypatch):
    app = local_app(monkeypatch, database)
    try:
        client = client_for(app)
        sign_in(client)
        catalogue = client.get('/p2/v0.1/kpi')
        assert catalogue.status_code == 200, catalogue.text
        design = {entry['kpi_code']: entry['design_status'] for entry in catalogue.json()}
        for code in ('OP-08', 'FI-02', 'NI-03'):
            assert design[code] == 'held'
            preview = client.get(f'/p2/v0.1/kpi/{code}/preview')
            assert preview.status_code == 200 and preview.json()['status'] == 'held_blocked'
        common = dict(organization_id=str(ORGANIZATION_ID), site_id=str(SITE_ID), provenance='Dicatat operator lokal')
        sop = client.post('/p1/v0.1/ccp/sops', headers={'X-FWI-Intent': intent(client, 'p1')}, json=dict(
            common, business_operation_ref='local-sop-1', sop_ref='LOCAL-SOP', version=1,
            source_ref='Prosedur dapur lokal, belum divalidasi', stage='cooking', service_ref='lunch',
            original_unit='degC', effective_from=str(TODAY - timedelta(days=1)), lower_limit='75'))
        assert sop.status_code == 201, sop.text
        record = sop.json()['record']
        assert record['validation_status'] == 'needs_validation'
        approval = client.post(f"/p1/v0.1/ccp/sops/{record['sop_version_id']}/approval",
                               headers={'X-FWI-Intent': intent(client, 'p1')}, json=dict(
                                   common, business_operation_ref='local-sop-approve', expected_revision=1,
                                   validation_evidence='self approval attempt'))
        assert approval.status_code == 403  # no CCP authority is granted, and self-approval is refused anyway
        observed = client.post('/p1/v0.1/ccp/observations', headers={'X-FWI-Intent': intent(client, 'p1')}, json=dict(
            common, business_operation_ref='local-observation-1', observation_ref='LOCAL-OBS-1',
            operation_date=str(TODAY), service_ref='lunch', stage='cooking', original_unit='degC', value='80',
            observed_at=f'{TODAY}T10:00:00+08:00', sop_version_id=record['sop_version_id']))
        assert observed.status_code == 201, observed.text
        assert observed.json()['record']['assessment_status'] == 'needs_validation'
        assert count(database, FinanceAuthority, FinanceAuthority.action == 'review') == 0
    finally:
        app.state.session_factory.kw['bind'].dispose()


def test_operator_closes_only_own_stale_unconfirmed_saves_and_a_late_request_can_never_commit(database, monkeypatch):
    app = local_app(monkeypatch, database)
    try:
        client = client_for(app)
        sign_in(client)
        stale, fresh = intent(client), intent(client)
        with database() as session, session.begin():
            session.get(WriteIntent, UUID(stale)).registered_at -= timedelta(minutes=5)
        confirm = {'checked_history': True}
        assert client.post(f'/local/v0.1/intents/{fresh}/close', json=confirm).status_code == 409  # may be in flight
        assert client.post(f'/local/v0.1/intents/{stale}/close', json={}).status_code == 422  # explicit confirmation
        assert client.post(f'/local/v0.1/intents/{stale}/close', json=confirm,
                           headers={'X-CSRF-Token': 'f' * 64}).status_code == 403
        closed = client.post(f'/local/v0.1/intents/{stale}/close', json=confirm)
        assert closed.status_code == 200 and closed.json() == {'intent_id': stale, 'closed': True}
        assert stale not in {i['intent_id'] for i in client.get('/auth/intents').json()}
        assert client.post(f'/local/v0.1/intents/{stale}/close', json=confirm).status_code == 404
        events = count(database, WasteEvent)
        late = client.post('/demo/v0.1/events', headers={'X-FWI-Intent': stale}, json=dict(
            organization_id=str(ORGANIZATION_ID), site_id=str(SITE_ID), event_type='actual_loss_discard',
            stage_code='plate', operation_date=str(TODAY), occurred_at=f'{TODAY}T12:30:00+08:00'))
        assert late.status_code == 409 and count(database, WasteEvent) == events  # nothing stored with a closed save
        manual_event(client)
        committed = [i['intent_id'] for i in client.get('/auth/intents').json() if i['state'] == 'committed']
        with database() as session, session.begin():
            session.get(WriteIntent, UUID(committed[0])).registered_at -= timedelta(minutes=5)
        assert client.post(f'/local/v0.1/intents/{committed[0]}/close', json=confirm).status_code == 409
        assert count(database, AuditEvent, AuditEvent.entity_type == 'auth_write_intents',
                     AuditEvent.action == 'closed_unconfirmed', AuditEvent.actor_principal_id == PRINCIPAL_ID) == 1
    finally:
        app.state.session_factory.kw['bind'].dispose()
