"""Authorized synthetic measurement facts in the Copilot answer (FWI-FINAL-DEV-01), over HTTP on isolated
PostgreSQL. Each stored observation of the recommendation's own event or delivery becomes its own fact; nothing
is summed, converted or selected; missing stays distinct from a measured zero; other sites are not read."""
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import pytest
from fastapi.testclient import TestClient as RawClient
from sqlalchemy import func, select
from auth_support import TestClient, login_client
from test_demo_postgresql import database  # noqa: F401  (shared isolated schema fixture)
from test_copilot_route_postgresql import ORG, RECORDED, SITE_A, SITE_B, close
from fwi.api.app import create_app
from fwi.application import p1
from fwi.infrastructure.database.models import AuditEvent, Measurement, Membership, Principal, WasteEvent
from fwi.infrastructure.database.models_p1 import P1Delivery, P2Recommendation

BASE = datetime(2026, 11, 7, 4, 0, tzinfo=timezone.utc)


def make_event(database, site=SITE_A, kind='at_risk_surplus'):
    with database() as session, session.begin():
        event = WasteEvent(organization_id=ORG, site_id=site, event_type=kind, occurred_at=BASE,
                           recorded_at=BASE)
        session.add(event)
        session.flush()
        return event.event_id


def measure(database, event_id, status='observed', gross='2.4', tare='0.4', net='2.0', minute=0, basis='as_served',
            event_site=None):
    values = dict(gross=None, tare=None, net=None) if status in ('missing', 'not_measured') else dict(
        gross=Decimal(gross), tare=Decimal(tare), net=Decimal(net))
    with database() as session, session.begin():
        row = Measurement(event_id=event_id, original_unit='kg', mass_basis=basis,
                          measurement_method='synthetic_demo_scale', provenance='Fixture sintetis FWI-DEMO-001',
                          observation_status=status, measured_at=BASE + timedelta(minutes=minute),
                          recorded_at=BASE + timedelta(minutes=minute), **values)
        session.add(row)


def make_alert(database, target_type, target_ref, site=SITE_A):
    recommendation_id = uuid.uuid4()
    with database() as session, session.begin():
        session.add(P2Recommendation(
            recommendation_id=recommendation_id, organization_id=ORG, site_id=site,
            rule_code='event_coverage_insufficient', rule_version='p2-rules-provisional-v0', target_type=target_type,
            target_ref=target_ref, detected_issue='Event has no usable observation.', coverage='partial',
            recommended_action='Review the observations recorded for this event.', state='open', recorded_at=RECORDED))
    return recommendation_id


def counts(database):
    with database() as session:
        return tuple(session.scalar(select(func.count()).select_from(model))
                     for model in (WasteEvent, Measurement, AuditEvent, P2Recommendation, P1Delivery))


def ask(database, recommendation_id, question='Apa kuantitas dan jumlahnya?', login=None):
    app = create_app()
    try:
        with TestClient(app) as client:
            if login:
                login_client(client, login)
            return RawClient.post(client, f'/p2/v0.1/recommendations/{recommendation_id}/copilot',
                                  json={'site_id': str(SITE_A), 'question': question})
    finally:
        close(app)


def quantity_ids(response):
    return [e['fact_id'] for e in response.json()['evidence'] if e['kind'] == 'quantity']


def test_event_measurements_are_shown_as_separate_original_observations_without_summing(database):
    event_id = make_event(database)
    measure(database, event_id, net='2.0', minute=0)                       # first observation
    measure(database, event_id, gross='2.3', net='1.9', minute=1)          # remeasurement of the same event
    measure(database, event_id, status='missing', minute=2)                # missing is not zero
    measure(database, event_id, status='measured_zero', gross='0.4', tare='0.4', net='0', minute=3)
    alert = make_alert(database, 'waste_event', event_id)
    before = counts(database)
    response = ask(database, alert)
    body = response.json()
    assert response.status_code == 200 and body['status'] == 'answered' and counts(database) == before
    assert quantity_ids(response) == ['Q1', 'Q2', 'Q3', 'Q4']
    message = body['message']
    assert 'net_mass: 2.0 kg;' in message and 'net_mass: 1.9 kg;' in message and 'mass basis: as_served' in message
    assert 'net_mass: belum dicatat (missing); bukan nol.' in message
    assert 'net_mass: 0 kg (nol terukur, verified zero)' in message
    assert 'asal data: Fixture sintetis FWI-DEMO-001; metode: synthetic_demo_scale' in message
    assert '3.9' not in message and '3.8' not in message  # no sum of 2.0 and 1.9
    assert any('tidak dijumlahkan' in text for text in body['limitations'])
    assert body['inference']['generated_answer'] is None and body['inference']['mode'] == 'deterministic_local'


def test_a_missing_observation_never_renders_as_zero_and_a_zero_never_as_missing(database):
    event_id = make_event(database)
    measure(database, event_id, status='missing', minute=0)
    alert = make_alert(database, 'waste_event', event_id)
    only_missing = ask(database, alert).json()['message']
    assert 'belum dicatat (missing); bukan nol' in only_missing and '0 kg' not in only_missing
    measure(database, event_id, status='measured_zero', gross='0.1', tare='0.1', net='0', minute=1)
    both = ask(database, alert).json()['message']
    assert both.count('belum dicatat (missing)') == 1 and both.count('nol terukur, verified zero') == 1


def test_an_event_without_measurements_is_reported_as_not_recorded_not_as_zero(database):
    alert = make_alert(database, 'waste_event', make_event(database))
    response = ask(database, alert)
    assert response.status_code == 200 and quantity_ids(response) == []
    assert any('bukan pengukuran nol' in text for text in response.json()['limitations'])


def test_estimated_observations_are_never_presented_as_measured_values(database):
    event_id = make_event(database)
    measure(database, event_id, status='estimated', gross='3.0', tare='1.0', net='2.0', minute=0)
    measure(database, event_id, net='2.0', minute=1)
    response = ask(database, make_alert(database, 'waste_event', event_id))
    assert quantity_ids(response) == ['Q1']
    assert any('1 pengukuran tidak ditampilkan' in text for text in response.json()['limitations'])


def test_only_the_five_newest_measurements_are_shown_and_the_limit_is_stated(database):
    event_id = make_event(database)
    for index in range(7):
        measure(database, event_id, net=f'{index + 1}.0', gross=f'{index + 1}.4', minute=index)
    response = ask(database, make_alert(database, 'waste_event', event_id))
    message = response.json()['message']
    assert quantity_ids(response) == ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']
    assert 'net_mass: 1.0 kg;' not in message and 'net_mass: 3.0 kg;' in message and 'net_mass: 7.0 kg;' in message
    assert any('5 dari 7 pengukuran' in text for text in response.json()['limitations'])


def test_a_target_on_another_site_is_not_read_even_with_a_pointer_in_this_site(database):
    foreign_event = make_event(database, site=SITE_B)
    measure(database, foreign_event, net='9.0', gross='9.4', minute=0)
    response = ask(database, make_alert(database, 'waste_event', foreign_event))
    body = response.json()
    assert response.status_code == 200 and quantity_ids(response) == []
    assert 'net_mass: 9.0' not in response.text
    assert any('tidak tersedia untuk akun ini' in text or 'site lain' in text for text in body['limitations'])


def test_a_reader_without_write_rights_sees_the_same_authorized_facts(database):
    event_id = make_event(database)
    measure(database, event_id, net='2.0')
    alert = make_alert(database, 'waste_event', event_id)
    writer = ask(database, alert).json()
    reader = ask(database, alert, login='site_a_reader').json()
    assert writer == reader and any(e['kind'] == 'quantity' for e in reader['evidence'])


def test_questions_without_a_quantity_intent_do_not_include_every_measurement(database):
    event_id = make_event(database)
    for index in range(4):
        measure(database, event_id, net=f'{index + 1}.0', gross=f'{index + 1}.4', minute=index)
    alert = make_alert(database, 'waste_event', event_id)
    overview = ask(database, alert, 'Jelaskan').json()
    assert [e['fact_id'] for e in overview['evidence']] == ['E1', 'T1', 'E3', 'E4', 'P1', 'T2', 'Q1', 'Q2']
    why = ask(database, alert, 'Mengapa muncul?').json()
    assert not any(e['kind'] == 'quantity' for e in why['evidence'])


def test_delivery_quantities_stay_separate_and_the_difference_is_not_computed(database):
    delivery = p1.create_delivery(database, dict(
        organization_id=ORG, site_id=SITE_A, run_id=None, from_site_id=SITE_A, to_site_id=SITE_B,
        dispatch_quantity=Decimal('100.00'), original_unit='kg', mass_basis='as_served',
        dispatched_at=BASE))
    alert = make_alert(database, 'delivery', delivery['delivery_id'])
    pending = ask(database, alert).json()
    assert [e['fact_id'] for e in pending['evidence'] if e['kind'] == 'quantity'] == ['Q1', 'Q2']
    assert 'dispatch_quantity: 100.00 kg;' in pending['message']
    assert 'received_quantity: belum dicatat (missing); bukan nol.' in pending['message']
    p1.record_receiving(database, delivery['delivery_id'], dict(received_quantity=Decimal('95.00'), received_at=BASE))
    received = ask(database, alert).json()
    assert 'received_quantity: 95.00 kg;' in received['message']
    assert ': 5.00 kg' not in received['message'] and any('selisih tidak dihitung' in t for t in received['limitations'])


def test_an_unsupported_target_type_has_no_quantities_and_says_so(database):
    alert = make_alert(database, 'meal_service', uuid.uuid4())
    response = ask(database, alert)
    assert response.status_code == 200 and quantity_ids(response) == []
    assert any('belum menyediakan kuantitas' in text for text in response.json()['limitations'])


def test_held_indicator_codes_never_appear_in_measurement_answers(database):
    event_id = make_event(database)
    measure(database, event_id)
    body = ask(database, make_alert(database, 'waste_event', event_id), 'Berapa OP-08, FI-02 dan NI-03 untuk kuantitas?').json()
    for code in ('OP-08', 'FI-02', 'NI-03'):
        assert code not in body['message']


def test_a_pointer_to_another_site_is_not_read_even_for_a_user_who_may_read_both_sites(database):
    """Authorization alone would allow the read; the site binding of the recommendation must still refuse it."""
    foreign_event = make_event(database, site=SITE_B)
    measure(database, foreign_event, net='9.0', gross='9.4', minute=0)
    with database() as session, session.begin():
        principal = session.scalar(select(Principal.principal_id).where(Principal.username == 'site_a_writer'))
        session.add(Membership(principal_id=principal, site_id=SITE_B, role='writer'))
    response = ask(database, make_alert(database, 'waste_event', foreign_event))
    assert response.status_code == 200 and quantity_ids(response) == []
    assert 'net_mass: 9.0' not in response.text
    assert any('site lain' in text for text in response.json()['limitations'])


def test_a_delivery_that_does_not_involve_this_site_is_not_read_even_for_a_user_who_may_read_it(database):
    delivery = p1.create_delivery(database, dict(
        organization_id=ORG, site_id=SITE_B, run_id=None, from_site_id=SITE_B, to_site_id=SITE_B,
        dispatch_quantity=Decimal('77.00'), original_unit='kg', mass_basis='as_served', dispatched_at=BASE))
    with database() as session, session.begin():
        principal = session.scalar(select(Principal.principal_id).where(Principal.username == 'site_a_writer'))
        session.add(Membership(principal_id=principal, site_id=SITE_B, role='writer'))
    response = ask(database, make_alert(database, 'delivery', delivery['delivery_id']))
    assert response.status_code == 200 and quantity_ids(response) == []
    assert '77.00' not in response.text
    assert any('tidak melibatkan site ini' in text for text in response.json()['limitations'])
