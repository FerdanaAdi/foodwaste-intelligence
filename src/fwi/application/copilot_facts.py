"""Authorized, read-only quantity facts for the Copilot snapshot (FWI-FINAL-DEV-01).

Runs in the worker thread that owns ``access``. It reuses the existing, permission-checked read functions
(``demo.read_event``, ``demo.read_measurements``, ``p1.read_delivery``), so event/measurement/delivery
permissions and concealment are the application's own. The target must belong to the authorized site; a
pointer to another site yields no facts. Nothing is summed, converted, selected as an effective value or
estimated: each stored observation becomes its own fact with its original unit, mass basis and provenance.
Missing and not-measured observations stay missing; only a stored measured_zero becomes a verified zero.
"""
from decimal import Decimal
from uuid import UUID
from pydantic import ValidationError
from fwi.application import demo, p1, security
from fwi.application.copilot_contract import QuantityFact

MAX_MEASUREMENTS = 5
_NOT_MEASURED = ('missing', 'not_measured')


def _plain(value):
    return format(value, 'f') if isinstance(value, Decimal) else (None if value is None else str(value))


def _same(left, right):
    return left is not None and str(left).lower() == str(right).lower()


def _measurement_fact(index, row):
    observation = row['observation_status']
    base = dict(fact_id=f'Q{index}', indicator='net_mass', observation_status=observation,
                provenance=f"{row['provenance']}; metode: {row['measurement_method']}"[:120],
                source_ref=f"measurement:{row['measurement_id']}")
    if observation in _NOT_MEASURED:
        return QuantityFact(status='missing', **base)
    if observation == 'measured_zero':
        status = 'verified_zero'
    elif observation == 'observed':
        status = 'value'
    else:
        return None  # e.g. 'estimated': never presented as a measured value
    return QuantityFact(status=status, value=_plain(row['net']), unit=row['original_unit'],
                        mass_basis=row['mass_basis'], **base)


def _event_facts(factory, access, site_id, target):
    event = demo.read_event(factory, target, access=access)
    if not _same(event['site_id'], site_id):
        return (), ('Kejadian sumber berada di site lain; kuantitasnya tidak dibaca.',)
    rows = demo.read_measurements(factory, target, access=access)
    if not rows:
        return (), ('Belum ada pengukuran tercatat untuk kejadian sumber (bukan pengukuran nol).',)
    shown, facts, skipped = rows[-MAX_MEASUREMENTS:], [], 0
    for row in shown:
        try:
            fact = _measurement_fact(len(facts) + 1, row)
        except (ValidationError, KeyError, TypeError, ValueError):
            fact = None
        if fact is None:
            skipped += 1
        else:
            facts.append(fact)
    notes = ['Setiap pengukuran ditampilkan sebagai observasi aslinya pada kejadian yang sama; tidak dijumlahkan, '
             'tidak dikonversi dan tidak ada nilai efektif yang dipilih.']
    if len(rows) > len(shown):
        notes.append(f'Hanya {len(shown)} dari {len(rows)} pengukuran terbaru yang ditampilkan.')
    if skipped:
        notes.append(f'{skipped} pengukuran tidak ditampilkan (estimasi atau tidak memenuhi kosakata nilai).')
    return tuple(facts), tuple(notes)


def _delivery_facts(factory, access, site_id, target):
    delivery = p1.read_delivery(factory, target, access=access)
    if not (_same(delivery['site_id'], site_id) or _same(delivery['to_site_id'], site_id)):
        return (), ('Pengiriman sumber tidak melibatkan site ini; kuantitasnya tidak dibaca.',)
    facts, skipped = [], 0
    for index, (indicator, key) in enumerate((('dispatch_quantity', 'dispatch_quantity'),
                                              ('received_quantity', 'received_quantity')), start=1):
        value = delivery[key]
        common = dict(fact_id=f'Q{index}', indicator=indicator, provenance='catatan pengiriman (p1_delivery)',
                      source_ref=f"delivery:{delivery['delivery_id']}")
        try:
            if value is None:
                facts.append(QuantityFact(status='missing', observation_status='missing', **common))
            elif Decimal(value) == 0:
                skipped += 1  # a stored zero here has no measured-zero observation to verify it
            else:
                facts.append(QuantityFact(status='value', observation_status='observed', value=_plain(value),
                                          unit=delivery['original_unit'], mass_basis=delivery['mass_basis'], **common))
        except (ValidationError, KeyError, TypeError, ValueError):
            skipped += 1
    notes = ['Kuantitas kirim dan terima ditampilkan terpisah; selisih tidak dihitung oleh Copilot. '
             f"Status rekonsiliasi dari server: {delivery.get('reconciliation_status')}."]
    if skipped:
        notes.append(f'{skipped} kuantitas pengiriman tidak ditampilkan (nol tanpa observasi nol terukur atau tidak valid).')
    return tuple(facts), tuple(notes)


def read_quantity_facts(factory, access, site_id, grounded):
    """Return ``(facts, notes)`` for the recommendation's target, or no facts with an explanatory note."""
    pointer = grounded['target_reference'] if isinstance(grounded, dict) else None
    if not pointer:
        return (), ()
    try:
        target = UUID(str(pointer['target_ref']))
    except (KeyError, TypeError, ValueError):
        return (), ('Rujukan sumber tidak valid; kuantitas tidak dibaca.',)
    kind = pointer.get('target_type')
    try:
        if kind == 'waste_event':
            return _event_facts(factory, access, site_id, target)
        if kind == 'delivery':
            return _delivery_facts(factory, access, site_id, target)
    except (security.Denied, demo.NotFound, p1.NotFound):
        return (), ('Kuantitas sumber tidak ditampilkan: akses ke sumber tidak tersedia untuk akun ini.',)
    return (), ('Jenis sumber ini belum menyediakan kuantitas untuk Copilot.',)
