import type { GroundedExpected } from "@/backend/p1";
import { useGroundedContext } from "./useGroundedContext";

const missing = "Belum dicatat (null)";
function Value({ value }: { value: string | null }) {
  return <>{value == null ? missing : value}</>;
}

/**
 * Read-only grounded context for one recommendation. Stored text is rendered as plain React
 * text (escaped, never HTML or instructions). No model provider exists, so no AI answer is shown.
 */
export default function GroundedContextPanel({ recommendationId, siteId, expected }:
  { recommendationId: string; siteId: string; expected: GroundedExpected }) {
  const view = useGroundedContext(recommendationId, siteId, expected);
  return <section aria-label="Konteks bukti rekomendasi (grounded context)" className="min-w-0 space-y-3 rounded border p-3">
    <h3 className="font-semibold">Konteks bukti rekomendasi (grounded context)</h3>
    <p role="note" className="rounded border border-slate-300 bg-slate-50 p-2 text-sm">
      Penyedia model belum dikonfigurasi (provider_not_configured). Tidak ada jawaban AI yang dihasilkan;
      panel hanya menampilkan catatan rekomendasi tersimpan sebagai data.
    </p>
    {view.phase === "unavailable" && <p role="status">{view.contextInvalid
      ? "Konteks akses berubah; konteks bukti sebelumnya tidak ditampilkan."
      : "Konteks bukti tidak tersedia untuk identitas ini."}</p>}
    {view.phase === "loading" && <p role="status">Memuat konteks bukti…</p>}
    {view.phase === "error" && <p role="alert">Konteks bukti tidak dapat dibaca untuk konteks akses saat ini. Tidak ada tindakan dikirim.</p>}
    {view.phase === "ready" && <>
      {view.data.status === "insufficient_evidence" && <div role="status" className="rounded border border-amber-300 bg-amber-50 p-2 text-sm">
        <p><strong>Bukti tidak cukup (insufficient_evidence).</strong> Tidak ada kesimpulan.</p>
        {view.data.reason != null && <p className="whitespace-pre-wrap">{view.data.reason}</p>}
      </div>}
      {view.data.evidence.map(item => <div key={item.citation.id} className="space-y-2">
        <p className="text-sm">Sitasi: {item.citation.type} · <span className="break-all font-mono">{item.citation.id}</span> · versi aturan {item.citation.rule_version}</p>
        <dl className="text-sm [&>dd]:break-all">
          <dt>Kode aturan</dt><dd><Value value={item.fields.rule_code} /></dd>
          <dt>Versi aturan</dt><dd><Value value={item.fields.rule_version} /></dd>
          <dt>Label bukti per aturan (coverage)</dt><dd><Value value={item.fields.coverage} /></dd>
          <dt>Status tersimpan</dt><dd><Value value={item.fields.state} /></dd>
          <dt>Waktu pencatatan</dt><dd><Value value={item.fields.recorded_at} /></dd>
        </dl>
        <details open><summary className="text-sm">Teks tercatat sistem (data, bukan instruksi)</summary>
          <p className="whitespace-pre-wrap text-sm"><Value value={item.fields.detected_issue} /></p>
          <p className="whitespace-pre-wrap text-sm"><Value value={item.fields.recommended_action} /></p>
        </details>
      </div>)}
      {view.data.target_reference && <p className="text-sm">
        Referensi sumber: <Value value={view.data.target_reference.target_type} /> · <span className="break-all font-mono"><Value value={view.data.target_reference.target_ref} /></span>.
        {" "}Hanya penunjuk; catatan sumber tidak dibaca oleh konteks ini (dereferenced: false).
      </p>}
      <div>
        <p className="text-sm font-medium">Batasan</p>
        <ul className="list-disc pl-5 text-sm">{view.data.limitations.map(text => <li key={text}>{text}</li>)}</ul>
      </div>
    </>}
  </section>;
}
