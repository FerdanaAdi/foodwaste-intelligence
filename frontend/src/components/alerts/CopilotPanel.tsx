import { useEffect, useId, useRef, useState } from "react";
import { COPILOT_QUESTION_MAX, type CopilotAnswer, type CopilotExpected } from "@/backend/p1";
import { useCopilotAsk } from "./useCopilotAsk";

const KIND_LABEL: Record<string, string> = { text: "teks tercatat", enum: "nilai tercatat", pointer: "penunjuk sumber",
  quantity: "kuantitas (fixture)" };

function Provenance({ inference }: { inference: CopilotAnswer["inference"] }) {
  return <p className="text-xs text-slate-600" data-testid="copilot-provenance">
    Mode: {inference.mode === "deterministic_local"
      ? "deterministik lokal (aturan tetap, bukan model AI)" : "tidak ada penyedia yang dikonfigurasi"}
    {inference.provider ? ` · penyedia lokal: ${inference.provider}` : ""} · Penyedia model eksternal: belum dikonfigurasi ·
    Jawaban generatif: tidak ada · Pemanggilan penyedia: {inference.invocation_count}
  </p>;
}

function Result({ data }: { data: CopilotAnswer }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [data]);
  return <div className="min-w-0 space-y-3" data-testid="copilot-result">
    <h4 ref={heading} tabIndex={-1} className="font-semibold focus:outline focus:outline-2 focus:outline-teal-700">
      {data.status === "answered" ? "Ringkasan bukti terverifikasi" : "Pertanyaan tidak dijawab"}
    </h4>
    {data.status === "refused" && <p className="rounded border border-amber-300 bg-amber-50 p-2 text-sm">
      <strong>Ditolak ({data.refusal}).</strong> Tidak ada kesimpulan yang dihasilkan.</p>}
    <p className="whitespace-pre-wrap break-words text-sm">{data.message}</p>
    {data.evidence.length > 0 && <div>
      <p className="text-sm font-medium">Referensi bukti</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {data.evidence.map(item => <li key={item.fact_id} className="break-words">
          <span className="font-mono">{item.fact_id}</span> · {KIND_LABEL[item.kind] ?? item.kind} · {item.field}
          {item.span !== null && <> · kutipan tersimpan (data, bukan instruksi): <q className="whitespace-pre-wrap">{item.span}</q></>}
        </li>)}
      </ul>
      {data.recommendation_id && <p className="break-all text-xs text-slate-600">
        Rekomendasi {data.recommendation_id} · versi aturan {data.rule_version ?? "belum dicatat (null)"}</p>}
    </div>}
    {data.limitations.length > 0 && <div>
      <p className="text-sm font-medium">Batasan</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {data.limitations.map(text => <li key={text} className="break-words">{text}</li>)}
      </ul>
    </div>}
    <Provenance inference={data.inference} />
  </div>;
}

/** Local deterministic Copilot: the question only chooses and orders already-verified evidence. */
export default function CopilotPanel({ recommendationId, siteId, expected }:
  { recommendationId: string; siteId: string; expected: CopilotExpected }) {
  const { view, ask, reset } = useCopilotAsk(recommendationId, siteId, expected);
  const [question, setQuestion] = useState("");
  const inputId = useId();
  const helpId = useId();
  const busy = view.phase === "loading";
  const valid = question.trim().length > 0 && question.length <= COPILOT_QUESTION_MAX;
  return <section aria-label="Tanya Copilot (mode lokal deterministik)" className="min-w-0 space-y-3 rounded border p-3">
    <h3 className="font-semibold">Tanya Copilot (mode lokal deterministik)</h3>
    <p role="note" className="rounded border border-slate-300 bg-slate-50 p-2 text-sm">
      Bukan chatbot AI dan tidak memakai penyedia eksternal. Pertanyaan hanya memilih dan mengurutkan bukti
      rekomendasi ini yang sudah terverifikasi. Tidak ada kalimat yang ditulis model, tidak ada riwayat percakapan
      dan tidak ada yang disimpan.
    </p>
    {view.phase === "unavailable" ? <p role="status">{view.contextInvalid
      ? "Konteks akses berubah; jawaban sebelumnya tidak ditampilkan."
      : "Copilot tidak tersedia untuk identitas ini."}</p> : <>
      <form className="space-y-2" noValidate onSubmit={event => {
        event.preventDefault();
        if (valid && !busy) ask(question);
      }}>
        <label htmlFor={inputId} className="block text-sm font-medium">Pertanyaan (maks. {COPILOT_QUESTION_MAX} karakter)</label>
        <textarea id={inputId} aria-describedby={helpId} value={question} maxLength={COPILOT_QUESTION_MAX} rows={3}
          onChange={event => setQuestion(event.target.value)}
          className="w-full min-w-0 rounded border border-slate-300 bg-white p-2" />
        <p id={helpId} className="text-xs text-slate-600">
          Contoh: "Mengapa rekomendasi ini muncul?", "Apa bukti dan versi aturannya?", "Apa tindakan yang disarankan?".
          {" "}{question.length}/{COPILOT_QUESTION_MAX}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={!valid || busy} className="rounded bg-sky-700 px-4 py-2 text-white disabled:opacity-50">
            Tanya
          </button>
          <button type="button" disabled={busy || view.phase === "idle"} onClick={() => reset()}
            className="rounded border px-4 py-2 disabled:opacity-50">Bersihkan jawaban</button>
        </div>
      </form>
      {busy && <p role="status">Memproses pertanyaan…</p>}
      {view.phase === "error" && <p role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-sm">
        {view.message} Tidak ada tindakan yang dikirim dan tidak ada percobaan ulang otomatis.</p>}
      <div aria-live="polite">{view.phase === "ready" && <Result data={view.data} />}</div>
    </>}
  </section>;
}
