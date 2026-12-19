/** Natural Indonesian vocabulary for backend codes. Unknown codes are shown verbatim, never guessed. */
import type { BackendMeasurement } from '@/backend/contract';

export const EVENT_TYPE: Record<string, string> = {
  at_risk_surplus: 'Surplus berisiko terbuang',
  actual_loss_discard: 'Pangan terbuang',
};
export const EVENT_TYPE_HINT: Record<string, string> = {
  at_risk_surplus: 'Makanan masih ada dan berisiko terbuang. Belum tentu menjadi sisa.',
  actual_loss_discard: 'Makanan sudah dibuang atau hilang.',
};

/** Measurement status as a kitchen user would say it. The three "no number" states stay distinct. */
export const OBSERVATION: Record<BackendMeasurement['observation_status'], string> = {
  observed: 'Ditimbang',
  estimated: 'Perkiraan',
  measured_zero: 'Ditimbang, hasil nol',
  not_measured: 'Tidak ditimbang',
  missing: 'Belum dicatat',
};
export const OBSERVATION_HINT: Record<BackendMeasurement['observation_status'], string> = {
  observed: 'Berat hasil penimbangan.',
  estimated: 'Berat perkiraan, bukan hasil timbang.',
  measured_zero: 'Sudah ditimbang dan hasilnya benar-benar 0 kg.',
  not_measured: 'Tidak ada penimbangan. Ini bukan 0 kg.',
  missing: 'Angka belum tersedia. Ini bukan 0 kg.',
};

export const MASS_BASIS: Record<BackendMeasurement['mass_basis'], string> = {
  raw: 'Bahan mentah',
  after_preparation: 'Setelah persiapan',
  cooked: 'Sudah dimasak',
  ready_to_eat: 'Siap dimakan',
  as_served: 'Saat disajikan',
  other_documented: 'Lainnya (terdokumentasi)',
};

const STAGE: Record<string, string> = {
  receiving: 'Penerimaan', storage: 'Penyimpanan', preparation: 'Persiapan', cooking: 'Pemasakan',
  holding: 'Penahanan', packing: 'Pengemasan', distribution: 'Distribusi', serving: 'Penyajian', plate: 'Sisa piring',
};
export const stageLabel = (code: string | null | undefined): string =>
  !code ? 'Belum dicatat' : STAGE[code] ?? code;

export const STAGE_OPTIONS = Object.entries(STAGE).map(([value, label]) => ({ value, label }));

export const ALERT_STATE: Record<string, string> = {
  open: 'Perlu ditinjau',
  acknowledged: 'Sudah ditinjau',
  dismissed: 'Ditutup petugas',
  insufficient_data: 'Data belum cukup',
};

export const TARGET_TYPE: Record<string, string> = {
  delivery: 'Pengiriman', waste_event: 'Kejadian', disposition: 'Penanganan akhir', meal_service: 'Layanan makan',
};

export const EDIBILITY: Record<string, string> = {
  edible: 'Bagian dapat dimakan', inedible: 'Bagian tidak dapat dimakan', mixed: 'Campuran', unknown: 'Belum diketahui',
};

export const HELD_NOTE = 'Indikator OP-08, FI-02, dan NI-03 ditahan dan tidak dihitung.';
