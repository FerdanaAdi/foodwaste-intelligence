"""One coherent synthetic demonstration scenario ("hari layanan sintetik", 7 Nov 2026).

Explicit fixture, never run on app startup. It uses the application's own create/add functions (with their
validation and audit trail) and the real recommendation evaluation, so everything shown in the demo is data the
product itself produced. Synthetic only: not real SPPG data, not an official BGN record.

What it shows, per the accepted measurement rules:
* A1: one waste event measured twice (remeasurement is NOT a new event); the two observations stay separate.
* A2: a measured zero. A3: an observation that was not measured (missing, not zero).
* A4: an event with no measurement at all (an evidence gap that raises a recommendation).
* One delivery SITE_A -> SITE_B with dispatch and receiving recorded separately and a discrepancy that is
  explained, not attributed (raises a recommendation).
"""
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from fwi.application import demo, p1, p2
from fwi.infrastructure.database.demo_seed import ORGANIZATION_ID, SITE_ID
from fwi.infrastructure.database.security_seed import SITE_B

DAY = datetime(2026, 11, 7, 4, 0, tzinfo=timezone.utc)  # 12:00 WITA
METHOD, PROVENANCE = 'synthetic_demo_scale', 'Fixture sintetis FWI-DEMO-001'


def _event(factory, kind, hour_offset):
    return demo.create_event(factory, dict(organization_id=ORGANIZATION_ID, site_id=SITE_ID, event_type=kind,
                                           occurred_at=DAY + timedelta(minutes=30 * hour_offset)))['event_id']


def _measure(factory, event_id, minute, status='observed', gross=None, tare=None, net=None, basis='as_served'):
    return demo.add_measurement(factory, event_id, dict(
        gross=None if gross is None else Decimal(gross), tare=None if tare is None else Decimal(tare),
        net=None if net is None else Decimal(net), original_unit='kg', mass_basis=basis,
        measurement_method=METHOD, provenance=PROVENANCE, observation_status=status,
        measured_at=DAY + timedelta(minutes=minute)))


def seed_demo_scenario(factory):
    """Create the scenario once per schema; returns the identities a presenter needs."""
    a1 = _event(factory, 'at_risk_surplus', 0)
    _measure(factory, a1, 5, gross='2.4', tare='0.4', net='2.0')
    _measure(factory, a1, 20, gross='2.3', tare='0.4', net='1.9')         # remeasurement of the SAME event
    a2 = _event(factory, 'actual_loss_discard', 1)
    _measure(factory, a2, 40, status='measured_zero', gross='0.4', tare='0.4', net='0')
    a3 = _event(factory, 'at_risk_surplus', 2)
    _measure(factory, a3, 50, status='not_measured', basis='raw')           # missing, not zero
    a4 = _event(factory, 'at_risk_surplus', 3)                              # no measurement yet
    delivery = p1.create_delivery(factory, dict(
        organization_id=ORGANIZATION_ID, site_id=SITE_ID, run_id=None, from_site_id=SITE_ID, to_site_id=SITE_B,
        dispatch_quantity=Decimal('100.00'), original_unit='kg', mass_basis='as_served', dispatched_at=DAY))
    p1.record_receiving(factory, delivery['delivery_id'], dict(
        received_quantity=Decimal('95.00'), received_at=DAY + timedelta(minutes=90)))
    evaluation = p2.evaluate_recommendations(factory, SITE_ID)
    return {'events': {'remeasured': str(a1), 'measured_zero': str(a2), 'not_measured': str(a3), 'no_measurement': str(a4)},
            'delivery': str(delivery['delivery_id']), 'recommendations': len(evaluation['alerts'])}
