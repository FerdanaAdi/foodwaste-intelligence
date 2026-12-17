import { Link } from "react-router";
import { HELD_KPIS } from "@/domain/types";

const STEPS = [
  { to: "/backend-demo/ledger", title: "1. Riwayat kejadian",
    body: "Satu kejadian = satu identitas. Kejadian yang diukur dua kali tetap satu kejadian; kedua observasi tetap terpisah dan tidak dijumlahkan." },
  { to: "/backend-demo/data-quality", title: "2. Mutu data",
    body: "Lihat perbedaan kejadian tanpa pengukuran, pengukuran tidak tercatat (missing), dan nol terukur. Missing bukan nol." },
  { to: "/backend-distribution", title: "3. Distribusi",
    body: "Jumlah kirim dan jumlah terima dicatat terpisah. Selisih ditandai untuk ditinjau, bukan dihitung sebagai waste." },
  { to: "/backend-insights", title: "4. Insight dan Copilot",
    body: "Pilih alert, buka \"Lihat sumber\", lalu tanya Copilot lokal. Jawabannya hanya memilih bukti terverifikasi, lengkap dengan batasan." },
  { to: "/backend-demo/evidence", title: "5. Bukti dan pemeriksaan",
    body: "Metadata bukti dan usulan pemeriksaan tercatat tanpa mengubah catatan sumber." },
  { to: "/backend-demo/export", title: "6. Ekspor",
    body: "Ekspor CSV dibatasi pada site Anda dan dihasilkan dari data backend yang sama." },
];

/** Orientation page for the synthetic demonstration; static text, no network request. */
export default function BackendStartPage() {
  return <div className="space-y-6">
    <header className="space-y-2">
      <h1 className="text-2xl font-bold">Mulai: alur demonstrasi FWI</h1>
      <p>FWI adalah prototipe riset independen dengan data sintetis. Ini bukan sistem resmi BGN, belum tervalidasi di lapangan, dan bukan layanan produksi.</p>
    </header>
    <section aria-labelledby="start-steps" className="space-y-3">
      <h2 id="start-steps" className="text-lg font-semibold">Enam langkah</h2>
      <ol className="space-y-3">
        {STEPS.map(step => <li key={step.to} className="rounded border bg-white p-3">
          <Link className="font-semibold underline" to={step.to}>{step.title}</Link>
          <p className="mt-1 text-sm">{step.body}</p>
        </li>)}
      </ol>
    </section>
    <section aria-labelledby="start-limits" className="space-y-2 rounded border border-slate-300 bg-slate-50 p-3 text-sm">
      <h2 id="start-limits" className="font-semibold">Batas yang berlaku</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>KPI {HELD_KPIS.join(", ")} tetap HELD dan tidak dihitung.</li>
        <li>Missing, tidak diukur, dan nol terukur adalah tiga hal berbeda.</li>
        <li>Mode Copilot adalah aturan tetap lokal, bukan model AI; tidak ada penyedia eksternal dan tidak ada yang disimpan.</li>
        <li>Basis massa (mentah, matang, tersaji) tidak boleh ditukar dan nilai tidak dijumlahkan lintas basis.</li>
      </ul>
    </section>
  </div>;
}
