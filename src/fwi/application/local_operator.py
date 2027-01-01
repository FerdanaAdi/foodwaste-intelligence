"""LOCAL_OPERATOR runtime mode (ADR-005): one operator on this machine, no login, loopback only.

Off unless FWI_RUNTIME_MODE=local_operator. There is no login form, registration, password or synthetic account:
the browser at the pinned origin asks for a session and the server issues it for one fixed internal principal, so
the existing session cookie, CSRF, site authorization, intent and audit rules stay in force unchanged. Requests must
come from a loopback peer with an exact local Host and the pinned Origin. Field or remote use keeps normal
authentication (ADR-004) and is not served by this mode.

Data in this mode is MANUAL (typed by the operator) or PUBLIC (imported from a cited public aggregate source).
It never holds personal or children's data; missing stays distinct from zero; KPIs stay HELD.
"""
import os
import re
import secrets
from datetime import datetime, time, timedelta, timezone
from ipaddress import ip_address
from uuid import NAMESPACE_URL, uuid4, uuid5
from sqlalchemy import select
from fwi.application import security
from fwi.application.demo import audit as domain_audit, snapshot
from fwi.domain.demo_measurements import validate_demo_measurement
from fwi.infrastructure.database.models import (AuthSession, Measurement, Membership, Organization, Principal, Site,
    WasteEvent, WriteIntent)
from fwi.infrastructure.database.models_finance import FinanceAuthority
from fwi.infrastructure.database.p2_seed import seed_kpi_registry
from fwi.infrastructure.ingress import trusted_peer

MODE_ENV = 'FWI_RUNTIME_MODE'
LOCAL = 'local_operator'
STANDARD = 'standard'
_NAMESPACE = uuid5(NAMESPACE_URL, 'urn:fwi:local-operator:v1')
ORGANIZATION_ID = uuid5(_NAMESPACE, 'organization')
SITE_ID = uuid5(_NAMESPACE, 'site')
PRINCIPAL_ID = uuid5(_NAMESPACE, 'principal')
USERNAME = 'local-operator'
HOSTS = frozenset({'127.0.0.1:5173', '127.0.0.1:8000'})
FINANCE_ACTIONS = ('read', 'record')  # never 'review': one person cannot review their own facts
SESSION_HOURS = 8
# An unconfirmed save can be closed only after this delay, so the operator never races their own request in flight.
UNCONFIRMED_CLOSE_AFTER = timedelta(minutes=2)
PUBLIC_METHOD = 'public_aggregate_report'
WITA = timezone(timedelta(hours=8))
_PUBLIC_PROVENANCE = re.compile(r'^PUBLIC \| import [0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12} \| ')


def runtime_mode(environ=None):
    value = (os.environ if environ is None else environ).get(MODE_ENV, '')
    if value == LOCAL:
        return LOCAL
    if value in ('', STANDARD):
        return STANDARD
    raise RuntimeError(f'{MODE_ENV} must be {STANDARD!r} or {LOCAL!r}')


def data_origin(provenance):
    """Label shown beside every measurement: PUBLIC (import), SYNTHETIC (fixtures) or MANUAL (typed)."""
    text = (provenance or '').strip()
    if _PUBLIC_PROVENANCE.match(text):
        return 'PUBLIC'
    if 'sintetis' in text.lower() or 'synthetic' in text.lower():
        return 'SYNTHETIC'
    return 'MANUAL'


def check_request(request):
    """Loopback socket peer and one exact local Host. Origin, HTTPS and CSRF stay with security.transport/protected."""
    try:
        peer = ip_address(trusted_peer(request.scope))
    except ValueError:
        raise security.Denied(403) from None
    if not peer.is_loopback:
        raise security.Denied(403)
    hosts = request.headers.getlist('host')
    if len(hosts) != 1 or hosts[0] not in HOSTS:
        raise security.Denied(403)


def initialize(factory, organization_name='Organisasi lokal', site_name='Dapur lokal'):
    """Idempotent: creates only what is missing and never re-enables or rewrites existing rows."""
    created = []
    with factory() as session, session.begin():
        security.transaction_settings(session)
        instant = security.now()
        if session.get(Organization, ORGANIZATION_ID) is None:
            session.add(Organization(organization_id=ORGANIZATION_ID, name=organization_name, recorded_at=instant))
            session.flush()
            created.append('organization')
        if session.get(Site, SITE_ID) is None:
            session.add(Site(site_id=SITE_ID, organization_id=ORGANIZATION_ID, name=site_name, recorded_at=instant))
            session.flush()
            created.append('site')
        if session.get(Principal, PRINCIPAL_ID) is None:
            # The hash is of a random value that is never stored or shown, so password login can never succeed.
            session.add(Principal(principal_id=PRINCIPAL_ID, username=USERNAME,
                                  password_hash=security.HASHER.hash(secrets.token_urlsafe(32)), enabled=True))
            session.flush()
            security.security_audit(session, PRINCIPAL_ID, 'auth_principals', PRINCIPAL_ID, 'created',
                                    'local operator initialization; no password, no login')
            created.append('principal')
        member = session.scalar(select(Membership).where(Membership.principal_id == PRINCIPAL_ID,
                                                         Membership.site_id == SITE_ID))
        if member is None:
            member = Membership(principal_id=PRINCIPAL_ID, site_id=SITE_ID, role='writer', active=True)
            session.add(member)
            session.flush()
            security.security_audit(session, PRINCIPAL_ID, 'auth_memberships', member.membership_id, 'granted',
                                    'local operator initialization; writer on the local site')
            created.append('membership')
        for action in FINANCE_ACTIONS:
            if session.get(FinanceAuthority, (PRINCIPAL_ID, SITE_ID, action)) is None:
                session.add(FinanceAuthority(principal_id=PRINCIPAL_ID, site_id=SITE_ID, action=action))
                session.flush()
                created.append('finance.' + action)
    seed_kpi_registry(factory)  # read-only HELD catalogue metadata; never overwrites an entry
    return {'organization_id': str(ORGANIZATION_ID), 'site_id': str(SITE_ID), 'principal_id': str(PRINCIPAL_ID),
            'created': created}


def issue_session(factory):
    secret = secrets.token_urlsafe(32)
    with factory() as session, session.begin():
        security.transaction_settings(session)
        principal = session.scalar(select(Principal).where(Principal.principal_id == PRINCIPAL_ID).with_for_update())
        member = session.scalar(select(Membership).where(Membership.principal_id == PRINCIPAL_ID,
                                                         Membership.site_id == SITE_ID))
        if principal is None or member is None:
            raise security.Denied(503)  # not initialized: run the launcher's prepare step
        if not principal.enabled or not member.active or principal.username != USERNAME:
            raise security.Denied(403)
        instant = security.now()
        record = AuthSession(principal_id=PRINCIPAL_ID, secret_hash=security.digest(secret),
                             csrf_hash=security.digest(security.csrf_for(secret)), issued_at=instant,
                             last_seen_at=instant, expires_at=instant + timedelta(hours=SESSION_HOURS))
        session.add(record)
        session.flush()
        security.security_audit(session, PRINCIPAL_ID, 'auth_sessions', record.session_id, 'issued',
                                'local operator session; loopback peer, pinned origin, no password')
        identity = (str(PRINCIPAL_ID), str(record.session_id))
    return secret, security.csrf_for(secret), identity


def read_setup(access):
    security.permit(access, SITE_ID, 'event.read', conceal=True)
    site = access.session.get(Site, SITE_ID)
    organization = access.session.get(Organization, ORGANIZATION_ID)
    return {'mode': LOCAL, 'organization_id': str(ORGANIZATION_ID), 'organization_name': organization.name,
            'site_id': str(SITE_ID), 'site_name': site.name}


def update_setup(access, organization_name, site_name):
    security.permit(access, SITE_ID, 'event.create')
    site = access.session.scalar(select(Site).where(Site.site_id == SITE_ID).with_for_update())
    organization = access.session.scalar(select(Organization).where(
        Organization.organization_id == ORGANIZATION_ID).with_for_update())
    before = (organization.name, site.name)
    organization.name, site.name = organization_name, site_name
    security.security_audit(access.session, access.principal.principal_id, 'sites', SITE_ID, 'renamed',
                            f'local setup; before {before[0]!r} / {before[1]!r}')
    return read_setup(access)


def close_unconfirmed(access, intent_id):
    """Close one unconfirmed save of the operator after they checked the history (UNKNOWN recovery, never a replay).

    A registered intent has no committed record: every record commits in the same transaction that marks its intent
    committed. The row is locked first, so a request still using it finishes before this check. Once the row is
    removed, a delayed request carrying it is refused with 409, so nothing can ever be stored with it. The audit
    event keeps the intent identity, kind and registration time. In standard mode an authorized officer does this;
    the single local operator has no second person to ask.
    """
    security.permit(access, SITE_ID, 'event.create')
    intent = access.session.scalar(select(WriteIntent).where(
        WriteIntent.intent_id == intent_id, WriteIntent.principal_id == access.principal.principal_id,
        WriteIntent.site_id == SITE_ID).with_for_update())
    if intent is None:
        raise security.Denied(404)
    if intent.state != 'registered' or security.now() - intent.registered_at < UNCONFIRMED_CLOSE_AFTER:
        raise security.Denied(409)
    detail = (f'unconfirmed {intent.kind} save registered {intent.registered_at.isoformat()} closed by the local '
              'operator after checking the history; no record was committed with it')
    access.session.delete(intent)
    access.session.flush()
    security.security_audit(access.session, access.principal.principal_id, 'auth_write_intents', intent_id,
                            'closed_unconfirmed', detail)
    return {'intent_id': str(intent_id), 'closed': True}


def provenance_for(import_id, values):
    published = values['published_on'].isoformat() if values.get('published_on') else 'not stated'
    return (f"PUBLIC | import {import_id} | {values['source_publisher']} | {values['source_title']} | "
            f"{values['source_url']} | published {published} | retrieved {values['retrieved_on'].isoformat()}")


def import_public(access, intent, values):
    """One intent, one transaction: every row becomes one event with one measurement, or nothing is stored."""
    security.permit(access, SITE_ID, 'event.create')
    security.permit(access, SITE_ID, 'measurement.create')
    security.consume_intent(access, intent, 'event', SITE_ID)
    import_id = uuid4()
    provenance = provenance_for(import_id, values)
    if len(provenance) > 1000:
        raise ValueError('source metadata too long for provenance')
    session, actor = access.session, access.principal.principal_id
    instant = datetime.now(timezone.utc)
    events = []
    for row in values['rows']:
        # Public aggregate figures carry a date, not a time of day: the event is anchored at 00:00 WITA on that date
        # and the measurement says so, instead of inventing a time.
        occurred_at = datetime.combine(row['operation_date'], time(0, 0), tzinfo=WITA)
        # A published figure is not a weighing at this kitchen and reports no gross or tare. It is kept verbatim as
        # the source's value; no mass is stored, so no gross, tare or zero is invented (net-only rules stay OPEN).
        reported = row.get('reported_net_kg')
        context = (f"public source reports net {reported} kg ({row['mass_basis']}); not measured at this kitchen; "
                   "date only, time of day not reported") if reported is not None else (
                   "public source reports no value; not measured at this kitchen; date only")
        measurement = dict(gross=None, tare=None, net=None, original_unit='kg', mass_basis=row['mass_basis'],
                           measurement_method=PUBLIC_METHOD, provenance=provenance,
                           observation_status='not_measured', original_value_lexeme=reported,
                           instrument_ref=None, sample_context=context, measured_at=occurred_at)
        validate_demo_measurement(measurement)
        event = WasteEvent(organization_id=ORGANIZATION_ID, site_id=SITE_ID, event_type=row['event_type'],
                           stage_code=row.get('stage_code'), operation_date=row['operation_date'],
                           occurred_at=occurred_at, recorded_at=instant)
        session.add(event)
        domain_audit(session, event, actor)
        record = Measurement(**measurement, event_id=event.event_id, recorded_at=instant)
        session.add(record)
        domain_audit(session, record, actor)
        events.append(snapshot(event))
    security.complete_intent(access, import_id, None)
    security.security_audit(session, actor, 'public_imports', import_id, 'imported',
                            f'{len(events)} public aggregate rows; {values["source_url"]}')
    return {'import_id': str(import_id), 'data_origin': 'PUBLIC', 'provenance': provenance,
            'events': len(events), 'measurements': len(events), 'event_ids': [str(e['event_id']) for e in events]}
