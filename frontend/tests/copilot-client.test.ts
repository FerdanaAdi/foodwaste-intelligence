import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { askCopilot, COPILOT_REFUSALS } from "@/backend/p1";
import { authSnapshot, invalidateAuth } from "@/backend/auth";
import { authResponse, prepareSession, sessionA } from "./backend-auth-fixture";

const SITE = sessionA.sites[0].site_id;
const OTHER_SITE = "22222222-2222-4222-8222-222222222223";
const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const OTHER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const RULE = "p2-rules-provisional-v0";
const PATH = `/p2/v0.1/recommendations/${ID}/copilot`;
const EXPECTED = { rule_version: RULE };

function answered(): Record<string, any> {
  return { status: "answered", refusal: null, message: "Ringkasan terstruktur…", recommendation_id: ID, rule_version: RULE,
    snapshot_id: "S-0123456789abcdef0123", limitations: ["Synthetic limitation."],
    evidence: [{ fact_id: "E1", claim_type: "rule_statement", kind: "enum", field: "rule_code", span: null },
      { fact_id: "T1", claim_type: "stored_text_quote", kind: "text", field: "detected_issue", span: "Stored issue" }],
    inference: { mode: "deterministic_local", provider: "deterministic-local-baseline",
      external_provider_status: "provider_not_configured", generated_answer: null, invocation_count: 1 } };
}
function refused(code = "insufficient_evidence"): Record<string, any> {
  return { status: "refused", refusal: code, message: "Bukti tidak cukup.", recommendation_id: null, rule_version: null,
    snapshot_id: null, limitations: [], evidence: [],
    inference: { mode: "deterministic_local", provider: "deterministic-local-baseline",
      external_provider_status: "provider_not_configured", generated_answer: null, invocation_count: 0 } };
}
let reply: unknown;
let status: number;
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(async () => {
  await prepareSession();
  reply = answered(); status = 200;
  fetcher = vi.fn(async () => authResponse(reply, status, authSnapshot().session ?? sessionA));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { invalidateAuth(); });

it("sends exactly one POST with only site_id and question, the session CSRF token, and no query string", async () => {
  const value = await askCopilot(ID, SITE, "Mengapa?", undefined, EXPECTED);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, options] = fetcher.mock.calls[0] as [string, RequestInit];
  expect(url).toBe(PATH);
  expect(options.method).toBe("POST");
  expect(JSON.parse(String(options.body))).toEqual({ site_id: SITE, question: "Mengapa?" });
  expect((options.headers as Record<string, string>)["X-CSRF-Token"]).toBe(authSnapshot().session!.csrf_token);
  expect(value.status).toBe("answered");
  expect(value.inference.generated_answer).toBeNull();
});
const PRE_SNAPSHOT = ["insufficient_evidence", "ineligible_evidence"];
const NO_CALL = [...PRE_SNAPSHOT, "question_invalid", "provider_not_configured"];
function refusedAfterSnapshot(code: string): Record<string, any> {
  const body = refused(code);
  body.recommendation_id = ID; body.rule_version = RULE; body.snapshot_id = "S-0123456789abcdef0123";
  body.limitations = ["Synthetic limitation."];
  body.inference.invocation_count = NO_CALL.includes(code) ? 0 : 1;
  if (code === "provider_not_configured") body.inference = { ...body.inference, mode: "none", provider: null };
  return body;
}
it("accepts every refusal code in its consistent shape (before or after the snapshot, with or without a call)", async () => {
  for (const code of COPILOT_REFUSALS) {
    reply = PRE_SNAPSHOT.includes(code) ? refused(code) : refusedAfterSnapshot(code);
    await expect(askCopilot(ID, SITE, "Mengapa?", undefined, EXPECTED)).resolves.toMatchObject({ status: "refused", refusal: code });
  }
});
it("accepts the no-provider mode only as a pre-call refusal with no provider identity", async () => {
  reply = refusedAfterSnapshot("provider_not_configured");
  await expect(askCopilot(ID, SITE, "Mengapa?", undefined, EXPECTED)).resolves.toMatchObject({
    refusal: "provider_not_configured", inference: { mode: "none", provider: null, invocation_count: 0 } });
});it("rejects invalid questions and identifiers before any request", async () => {
  await expect(askCopilot(ID, SITE, "   ")).rejects.toThrow();
  await expect(askCopilot(ID, SITE, "x".repeat(501))).rejects.toThrow();
  await expect(askCopilot("not-a-uuid", SITE, "ok")).rejects.toThrow();
  await expect(askCopilot(ID, "../auth", "ok")).rejects.toThrow();
  await expect(askCopilot(ID, OTHER_SITE, "ok")).rejects.toThrow();  // not the active site
  expect(fetcher).not.toHaveBeenCalled();
});
type Mutate = (body: Record<string, any>) => void;
it.each<[string, Mutate]>([
  ["a generated answer", b => { b.inference.generated_answer = "invented prose"; }],
  ["an external provider reported as configured", b => { b.inference.external_provider_status = "configured"; }],
  ["an unknown inference mode", b => { b.inference.mode = "external_llm"; }],
  ["an invocation count of two", b => { b.inference.invocation_count = 2; }],
  ["another recommendation", b => { b.recommendation_id = OTHER_ID; }],
  ["another rule version", b => { b.rule_version = "p2-rules-other"; }],
  ["an answer without evidence", b => { b.evidence = []; }],
  ["an answer without a provider call", b => { b.inference.invocation_count = 0; }],
  ["an answer in no-provider mode", b => { b.inference.mode = "none"; }],
  ["a refusal code on an answer", b => { b.refusal = "output_invalid"; }],
  ["an unknown refusal code", b => { b.status = "refused"; b.refusal = "model_said_no"; b.evidence = []; }],
  ["a refused answer carrying evidence", b => { b.status = "refused"; b.refusal = "unknown_fact"; }],
  ["an unknown status", b => { b.status = "maybe"; }],
  ["an unknown evidence kind", b => { b.evidence[0].kind = "html"; }],
  ["a non-string limitation", b => { b.limitations = [1]; }],
  ["an empty message", b => { b.message = ""; }],
])("fails closed on %s", async (_label, mutate) => {
  const body = answered(); mutate(body); reply = body;
  await expect(askCopilot(ID, SITE, "Mengapa?", undefined, EXPECTED)).rejects.toThrow();
});
it("knows every refusal code the backend defines", () => {
  expect([...COPILOT_REFUSALS].sort()).toEqual(["citation_invalid", "claim_unsupported", "held_indicator",
    "ineligible_evidence", "insufficient_evidence", "invocation_limit", "output_invalid", "provider_cancelled",
    "provider_error", "provider_not_configured", "provider_timeout", "question_invalid", "quantity_mismatch",
    "snapshot_mismatch", "unknown_fact"].sort());
});
it.each([[404, /tidak ditemukan/], [422, /menolak/], [503, /tidak tersedia/], [500, /HTTP 500/]])(
  "turns HTTP %s into a sanitized error without showing the body", async (code, pattern) => {
    status = code; reply = { detail: "SECRET_SERVER_DETAIL" };
    const error = await askCopilot(ID, SITE, "Mengapa?").catch(e => e as Error);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toMatch(pattern);
    expect(error.message).not.toContain("SECRET_SERVER_DETAIL");
  });
it("closes the private session on 401 and does not retry", async () => {
  status = 401; reply = { detail: "authentication required" };
  await expect(askCopilot(ID, SITE, "Mengapa?")).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(authSnapshot().phase).not.toBe("ready");
});

const afterSnapshot = (code: string) => (b: Record<string, any>) => Object.assign(b, refusedAfterSnapshot(code));
it.each<[string, (body: Record<string, any>) => void]>([
  ["no-provider mode that names a provider", b => afterSnapshot("provider_not_configured")(b) && (b.inference.provider = "deterministic-local-baseline")],
  ["no-provider mode that reports a call", b => { afterSnapshot("provider_not_configured")(b); b.inference.invocation_count = 1; }],
  ["no-provider mode on an answer", b => { b.inference.mode = "none"; b.inference.provider = null; }],
  ["deterministic mode without a provider identity", b => { b.inference.provider = null; }],
  ["deterministic mode with an empty provider identity", b => { b.inference.provider = ""; }],
  ["provider_not_configured in deterministic mode", b => { afterSnapshot("provider_not_configured")(b); b.inference.mode = "deterministic_local"; b.inference.provider = "deterministic-local-baseline"; }],
  ["an answer with no provider call", b => { b.inference.invocation_count = 0; }],
  ["a pre-call refusal that reports a call", b => { Object.assign(b, refused("insufficient_evidence")); b.inference.invocation_count = 1; }],
  ["a question_invalid refusal that reports a call", b => { afterSnapshot("question_invalid")(b); b.inference.invocation_count = 1; }],
  ["a post-call refusal that reports no call", b => { afterSnapshot("provider_timeout")(b); b.inference.invocation_count = 0; }],
  ["a pre-snapshot refusal carrying a recommendation id", b => { Object.assign(b, refused("insufficient_evidence")); b.recommendation_id = ID; }],
  ["a pre-snapshot refusal carrying a rule version", b => { Object.assign(b, refused("ineligible_evidence")); b.rule_version = RULE; }],
  ["a pre-snapshot refusal carrying a snapshot id", b => { Object.assign(b, refused("insufficient_evidence")); b.snapshot_id = "S-0123456789abcdef0123"; }],
  ["a pre-snapshot refusal carrying limitations", b => { Object.assign(b, refused("insufficient_evidence")); b.limitations = ["x"]; }],
  ["a post-snapshot refusal without identity", b => { afterSnapshot("provider_error")(b); b.recommendation_id = null; }],
  ["a post-snapshot refusal for another recommendation", b => { afterSnapshot("provider_error")(b); b.recommendation_id = OTHER_ID; }],
  ["a post-snapshot refusal with another rule version", b => { afterSnapshot("provider_error")(b); b.rule_version = "p2-rules-other"; }],
  ["a post-snapshot refusal without a snapshot id", b => { afterSnapshot("provider_error")(b); b.snapshot_id = null; }],
  ["an answer without a snapshot id", b => { b.snapshot_id = null; }],
  ["a malformed snapshot id", b => { b.snapshot_id = "S-not-hex"; }],
  ["duplicate fact ids", b => { b.evidence[1].fact_id = "E1"; }],
  ["the same fact claimed twice", b => { b.evidence.push({ ...b.evidence[0] }); }],
  ["an unknown claim type", b => { b.evidence[0].claim_type = "sum_statement"; }],
  ["a prototype-named claim type", b => { b.evidence[0].claim_type = "toString"; }],
  ["a quote carried by a non-quote claim", b => { b.evidence[0].span = "extra text"; }],
  ["a quote claim without text", b => { b.evidence[1].span = null; }],
  ["an empty quote", b => { b.evidence[1].span = ""; }],
  ["an over-long quote", b => { b.evidence[1].span = "x".repeat(301); }],
  ["a quote on an enum fact", b => { b.evidence[1].kind = "enum"; b.evidence[1].fact_id = "E2"; }],
  ["a text fact id on an enum kind", b => { b.evidence[0].fact_id = "T1"; }],
  ["a state claim on the wrong field", b => { b.evidence[0].claim_type = "state_statement"; }],
  ["a pointer claim on an enum kind", b => { b.evidence[0].claim_type = "target_pointer_statement"; }],
  ["a quote of a non-text field", b => { b.evidence[1].field = "rule_code"; }],
  ["a refusal that carries evidence", b => { afterSnapshot("unknown_fact")(b); b.evidence = answered().evidence; }],
])("rejects an inconsistent response: %s", async (_label, mutate) => {
  const body = answered(); mutate(body); reply = body;
  await expect(askCopilot(ID, SITE, "Mengapa?", undefined, EXPECTED)).rejects.toThrow();
});
it("still accepts a consistent answer that quotes stored text, points to the source and reports a missing value", async () => {
  const body = answered();
  body.evidence.push({ fact_id: "P1", claim_type: "target_pointer_statement", kind: "pointer", field: "target_reference", span: null },
    { fact_id: "E3", claim_type: "not_available_statement", kind: "enum", field: "coverage", span: null },
    { fact_id: "Q1", claim_type: "quantity_statement", kind: "quantity", field: "LOSS-RAW", span: null });
  reply = body;
  await expect(askCopilot(ID, SITE, "Mengapa?", undefined, EXPECTED)).resolves.toMatchObject({ status: "answered" });
});