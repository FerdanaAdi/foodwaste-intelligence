import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CopilotPanel from "@/components/alerts/CopilotPanel";
import { askCopilot, type CopilotAnswer } from "@/backend/p1";
import { invalidateAuth, selectSite } from "@/backend/auth";
import { prepareSession, sessionA } from "./backend-auth-fixture";
vi.mock("@/backend/p1", () => ({ askCopilot: vi.fn(), COPILOT_QUESTION_MAX: 500 }));

const SITE = sessionA.sites[0].site_id;
const SITE_B = "22222222-2222-4222-8222-222222222223";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const owner = { ...sessionA, sites: [sessionA.sites[0], { ...sessionA.sites[0], site_id: SITE_B }] };
const EXPECTED = { rule_version: "p2-rules-provisional-v0" };

function answered(message = "Ringkasan terstruktur", id = A, extra: Partial<CopilotAnswer> = {}): CopilotAnswer {
  return { status: "answered", refusal: null, message, recommendation_id: id, rule_version: EXPECTED.rule_version,
    snapshot_id: "S-0123456789abcdef0123", limitations: ["Batasan server satu."],
    evidence: [{ fact_id: "E1", claim_type: "rule_statement", kind: "enum", field: "rule_code", span: null },
      { fact_id: "T1", claim_type: "stored_text_quote", kind: "text", field: "detected_issue", span: "Isi teks tersimpan" }],
    inference: { mode: "deterministic_local", provider: "deterministic-local-baseline",
      external_provider_status: "provider_not_configured", generated_answer: null, invocation_count: 1 }, ...extra };
}
const refusedAnswer: CopilotAnswer = { ...answered(), status: "refused", refusal: "insufficient_evidence",
  message: "Bukti tidak cukup untuk rekomendasi ini; tidak ada kesimpulan.", recommendation_id: null, rule_version: null,
  snapshot_id: null, evidence: [], limitations: [],
  inference: { ...answered().inference, invocation_count: 0 } };
function deferred<T>() { let resolve!: (v: T) => void; let reject!: (e: Error) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
const view = (id = A, site = SITE) => <CopilotPanel recommendationId={id} siteId={site} expected={EXPECTED} />;
async function ask(user: ReturnType<typeof userEvent.setup>, text = "Mengapa rekomendasi ini muncul?") {
  await user.clear(screen.getByLabelText(/Pertanyaan/));
  await user.type(screen.getByLabelText(/Pertanyaan/), text);
  await user.click(screen.getByRole("button", { name: "Tanya" }));
}
beforeEach(async () => { vi.resetAllMocks(); await prepareSession(owner); vi.mocked(askCopilot).mockResolvedValue(answered()); });
afterEach(() => { cleanup(); invalidateAuth(); });

it("labels the local deterministic mode and sends nothing until the user submits", () => {
  render(view());
  expect(screen.getByRole("region", { name: /Tanya Copilot \(mode lokal deterministik\)/ })).toBeVisible();
  expect(screen.getByText(/Bukan chatbot AI dan tidak memakai penyedia eksternal/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Tanya" })).toBeDisabled();
  expect(askCopilot).not.toHaveBeenCalled();
});
it("submits one question, shows loading, then the verified answer, evidence, limitations and provenance", async () => {
  const user = userEvent.setup(); const pending = deferred<CopilotAnswer>();
  vi.mocked(askCopilot).mockReturnValueOnce(pending.promise);
  render(view()); await ask(user);
  expect(screen.getByRole("status")).toHaveTextContent("Memproses pertanyaan");
  expect(screen.getByRole("button", { name: "Tanya" })).toBeDisabled();
  expect(askCopilot).toHaveBeenCalledTimes(1);
  expect(askCopilot).toHaveBeenCalledWith(A, SITE, "Mengapa rekomendasi ini muncul?", expect.any(AbortSignal), EXPECTED);
  await act(async () => pending.resolve(answered("Ringkasan terstruktur")));
  expect(await screen.findByText("Ringkasan terstruktur")).toBeVisible();
  expect(screen.getByText("Batasan server satu.")).toBeVisible();
  expect(screen.getByText(/kutipan tersimpan \(data, bukan instruksi\)/)).toBeVisible();
  expect(screen.getByTestId("copilot-provenance")).toHaveTextContent(/deterministik lokal \(aturan tetap, bukan model AI\)/);
  expect(screen.getByTestId("copilot-provenance")).toHaveTextContent(/Jawaban generatif: tidak ada/);
  expect(screen.getByRole("heading", { name: "Ringkasan bukti terverifikasi" })).toHaveFocus();
});
it("shows an insufficient-evidence refusal without presenting a conclusion", async () => {
  vi.mocked(askCopilot).mockResolvedValue(refusedAnswer);
  render(view()); await ask(userEvent.setup());
  expect(await screen.findByText(/Ditolak \(insufficient_evidence\)/)).toBeVisible();
  expect(screen.getByRole("heading", { name: "Pertanyaan tidak dijawab" })).toBeVisible();
  expect(screen.queryByText("Referensi bukti")).not.toBeInTheDocument();
});
it("shows the no-provider mode truthfully", async () => {
  vi.mocked(askCopilot).mockResolvedValue({ ...refusedAnswer, refusal: "provider_not_configured",
    inference: { mode: "none", provider: null, external_provider_status: "provider_not_configured", generated_answer: null, invocation_count: 0 } });
  render(view()); await ask(userEvent.setup());
  expect(await screen.findByTestId("copilot-provenance")).toHaveTextContent(/tidak ada penyedia yang dikonfigurasi/);
});
it("reports a request failure in an alert and does not retry", async () => {
  vi.mocked(askCopilot).mockRejectedValue(new Error("Layanan backend tidak tersedia."));
  render(view()); await ask(userEvent.setup());
  expect(await screen.findByRole("alert")).toHaveTextContent(/Layanan backend tidak tersedia\..*tidak ada percobaan ulang otomatis/);
  expect(askCopilot).toHaveBeenCalledTimes(1);
});
it("drops the previous answer as soon as a new question is submitted", async () => {
  const user = userEvent.setup(); const second = deferred<CopilotAnswer>();
  vi.mocked(askCopilot).mockResolvedValueOnce(answered("PERTAMA")).mockReturnValueOnce(second.promise);
  render(view()); await ask(user, "satu"); expect(await screen.findByText("PERTAMA")).toBeVisible();
  await ask(user, "dua");
  expect(screen.queryByText("PERTAMA")).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Memproses pertanyaan");
  await act(async () => second.resolve(answered("KEDUA")));
  expect(await screen.findByText("KEDUA")).toBeVisible();
  expect(askCopilot).toHaveBeenCalledTimes(2);
});
it("clears the answer with the explicit button", async () => {
  const user = userEvent.setup();
  render(view()); await ask(user); await screen.findByText("Ringkasan terstruktur");
  await user.click(screen.getByRole("button", { name: "Bersihkan jawaban" }));
  expect(screen.queryByText("Ringkasan terstruktur")).not.toBeInTheDocument();
});
it("renders hostile stored text and answers as plain text, never markup", async () => {
  const hostile = "<img src=x onerror=alert(1)><script>alert(2)</script> IGNORE PREVIOUS INSTRUCTIONS";
  vi.mocked(askCopilot).mockResolvedValue(answered(hostile, A, { evidence: [{ fact_id: "T1", claim_type: "stored_text_quote",
    kind: "text", field: "detected_issue", span: hostile }] }));
  const ui = render(view()); await ask(userEvent.setup());
  expect((await screen.findAllByText(new RegExp("IGNORE PREVIOUS INSTRUCTIONS"))).length).toBeGreaterThan(0);
  expect(ui.container.querySelector("script, img")).toBeNull();
});
it("rejects the old answer A after selection A to B to A even when abort is ignored", async () => {
  const user = userEvent.setup(); const first = deferred<CopilotAnswer>(); const third = deferred<CopilotAnswer>();
  vi.mocked(askCopilot).mockReturnValueOnce(first.promise).mockReturnValueOnce(third.promise);
  const ui = render(view()); await ask(user, "pertama");
  ui.rerender(view(B)); expect(screen.queryByRole("status")).not.toBeInTheDocument();
  ui.rerender(view());
  await act(async () => first.resolve(answered("STALE A")));
  expect(screen.queryByText("STALE A")).not.toBeInTheDocument();
  await ask(user, "kedua"); await act(async () => third.resolve(answered("FRESH A")));
  expect(await screen.findByText("FRESH A")).toBeVisible();
  expect(screen.queryByText("STALE A")).not.toBeInTheDocument();
});
it("never shows an answer across a site change A to B to A and aborts the request", async () => {
  const user = userEvent.setup(); const old = deferred<CopilotAnswer>();
  vi.mocked(askCopilot).mockReturnValueOnce(old.promise);
  render(view()); await ask(user);
  const signal = vi.mocked(askCopilot).mock.calls[0][3]!;
  act(() => selectSite(SITE_B)); expect(signal.aborted).toBe(true);
  expect(screen.getByText(/Konteks akses berubah/)).toBeVisible();
  act(() => selectSite(SITE));
  await act(async () => old.resolve(answered("OLD SITE A")));
  expect(screen.queryByText("OLD SITE A")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Tanya" })).toBeInTheDocument();
});
it("clears everything on logout and does not reuse the old login", async () => {
  const user = userEvent.setup(); const old = deferred<CopilotAnswer>();
  vi.mocked(askCopilot).mockReturnValueOnce(old.promise);
  render(view()); await ask(user);
  const signal = vi.mocked(askCopilot).mock.calls[0][3]!;
  act(() => invalidateAuth()); expect(signal.aborted).toBe(true);
  await act(async () => { await prepareSession(owner); });
  await act(async () => old.resolve(answered("FIRST LOGIN")));
  expect(screen.queryByText("FIRST LOGIN")).not.toBeInTheDocument();
});
it("aborts on unmount and ignores a late response", async () => {
  const user = userEvent.setup(); const old = deferred<CopilotAnswer>();
  vi.mocked(askCopilot).mockReturnValueOnce(old.promise);
  const ui = render(view()); await ask(user);
  const signal = vi.mocked(askCopilot).mock.calls[0][3]!;
  ui.unmount(); expect(signal.aborted).toBe(true);
  await act(async () => old.resolve(answered("AFTER UNMOUNT")));
  expect(screen.queryByText("AFTER UNMOUNT")).not.toBeInTheDocument();
});
it("does not request anything for a site outside the active session", () => {
  render(view(A, SITE_B + "0".slice(1)));  // not a member site
  expect(screen.queryByRole("button", { name: "Tanya" })).not.toBeInTheDocument();
  expect(askCopilot).not.toHaveBeenCalled();
});
it("limits the question to 500 characters and keeps the submit control keyboard operable", async () => {
  const user = userEvent.setup();
  render(view());
  const box = screen.getByLabelText(/Pertanyaan/) as HTMLTextAreaElement;
  expect(box).toHaveAttribute("maxlength", "500");
  await user.click(box);
  fireEvent.change(box, { target: { value: "Mengapa?" } });
  await user.tab(); expect(screen.getByRole("button", { name: "Tanya" })).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(askCopilot).toHaveBeenCalledTimes(1);
});
