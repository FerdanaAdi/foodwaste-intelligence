/** LOCAL_OPERATOR public aggregate import (ADR-005): strict CSV parsing and data-origin labels. No personal data. */
export const CSV_HEADER = ['tanggal_operasi', 'jenis_kejadian', 'kode_tahap', 'basis_massa', 'berat_bersih_kg_dilaporkan'] as const;
export const MASS_BASES = ['raw', 'after_preparation', 'cooked', 'ready_to_eat', 'as_served', 'other_documented'] as const;
export const EVENT_TYPES = ['actual_loss_discard', 'at_risk_surplus'] as const;
export const MAX_ROWS = 500;
export type PublicRow = {
  operation_date: string; event_type: (typeof EVENT_TYPES)[number]; mass_basis: (typeof MASS_BASES)[number];
  stage_code?: string; reported_net_kg?: string;
};
export type DataOrigin = 'PUBLIC' | 'SYNTHETIC' | 'MANUAL';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STAGE = /^[a-z][a-z0-9_]{0,79}$/;
const REPORTED = /^(0|[1-9]\d{0,11})(\.\d{1,6})?$/;
const PUBLIC = /^PUBLIC \| import [0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12} \| /;

function validDate(value: string) {
  if (!DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Same rule as the server: only import-generated provenance is PUBLIC; typed text is MANUAL. */
export function dataOrigin(provenance: string): DataOrigin {
  const text = (provenance ?? '').trim();
  if (PUBLIC.test(text)) return 'PUBLIC';
  if (/sintetis|synthetic/i.test(text)) return 'SYNTHETIC';
  return 'MANUAL';
}

/** Comma-separated, header row first, no quoting. An empty weight means the source reports no value (never 0). */
export function parsePublicCsv(text: string): { rows: PublicRow[]; errors: string[] } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map(l => l.trim());
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const errors: string[] = [];
  if (!lines.length) return { rows: [], errors: ['Tempel data CSV dengan baris judul terlebih dahulu.'] };
  if (lines[0].split(',').map(c => c.trim()).join(',') !== CSV_HEADER.join(','))
    return { rows: [], errors: [`Baris judul harus persis: ${CSV_HEADER.join(',')}`] };
  const rows: PublicRow[] = [];
  lines.slice(1).forEach((line, index) => {
    const at = `Baris ${index + 2}`;
    if (!line) { errors.push(`${at}: kosong.`); return; }
    if (/["\t;]/.test(line)) { errors.push(`${at}: tanda kutip, tab dan titik koma tidak didukung.`); return; }
    const cells = line.split(',').map(c => c.trim());
    if (cells.length !== CSV_HEADER.length) { errors.push(`${at}: harus ${CSV_HEADER.length} kolom.`); return; }
    const [date, type, stage, basis, reported] = cells;
    if (!validDate(date)) errors.push(`${at}: tanggal_operasi harus YYYY-MM-DD.`);
    if (!(EVENT_TYPES as readonly string[]).includes(type)) errors.push(`${at}: jenis_kejadian harus ${EVENT_TYPES.join(' atau ')}.`);
    if (stage && !STAGE.test(stage)) errors.push(`${at}: kode_tahap hanya huruf kecil, angka dan garis bawah.`);
    if (!(MASS_BASES as readonly string[]).includes(basis)) errors.push(`${at}: basis_massa tidak dikenal.`);
    if (reported && !REPORTED.test(reported)) errors.push(`${at}: berat harus angka desimal dengan titik, tanpa satuan atau tanda minus.`);
    rows.push({ operation_date: date, event_type: type as PublicRow['event_type'], mass_basis: basis as PublicRow['mass_basis'],
      ...(stage ? { stage_code: stage } : {}), ...(reported ? { reported_net_kg: reported } : {}) });
  });
  if (rows.length > MAX_ROWS) errors.push(`Paling banyak ${MAX_ROWS} baris per impor.`);
  if (!rows.length && !errors.length) errors.push('Belum ada baris data di bawah baris judul.');
  return { rows: errors.length ? [] : rows, errors };
}
