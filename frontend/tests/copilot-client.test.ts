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
it("accepts a typed refusal and a null rule version", async () => {
  reply = refused("provider_not_configured");
  (reply as any).inference = { ...(reply as any).inference, mode: "none", provider: null };
  await expect(askCopilot(ID, SITE, "Mengapa?", undefined, EXPECTED)).resolves.toMatchObject({ status: "refused",
    refusal: "provider_not_configured", inference: { mode: "none", invocation_count: 0 } });
});
it("rejects invalid questions and identifiers before any request", async () => {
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
