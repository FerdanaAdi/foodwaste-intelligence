import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readGroundedContext } from "@/backend/p1";
import { authSnapshot, invalidateAuth } from "@/backend/auth";
import { authResponse, prepareSession, sessionA } from "./backend-auth-fixture";

const SITE = sessionA.sites[0].site_id;
const OTHER = "22222222-2222-4222-8222-222222222223";
const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const TARGET = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
const PATH = `/p2/v0.1/recommendations/${ID}/grounded-context?site_id=${SITE}`;
function envelope(): Record<string, unknown> {
  return { status: "grounded_context_only", reason: null, limitations: ["Synthetic limitation."],
    inference: { status: "provider_not_configured", generated_answer: null },
    target_reference: { target_type: "waste_event", target_ref: TARGET, dereferenced: false },
    evidence: [{ citation: { type: "p2_recommendation", id: ID, rule_version: "p2-rules-provisional-v0" }, stored_text_is_data: true,
      fields: { recommendation_id: ID, site_id: SITE, rule_code: "event_coverage_insufficient", rule_version: "p2-rules-provisional-v0",
        detected_issue: "Stored issue", coverage: null, recommended_action: "Stored action", target_type: "waste_event",
        target_ref: TARGET, recorded_at: "2026-11-05T07:00:00Z", state: "open" } }] };
}
let reply: unknown;
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(async () => {
  await prepareSession();
  reply = envelope();
  fetcher = vi.fn(async () => authResponse(reply, 200, authSnapshot().session ?? sessionA));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { invalidateAuth(); });

it("issues one GET to the exact scoped route and keeps null fields null", async () => {
  const value = await readGroundedContext(ID, SITE);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, options] = fetcher.mock.calls[0] as [string, RequestInit | undefined];
  expect(url).toBe(PATH);
  expect(options?.method ?? "GET").toBe("GET");
  expect(value.inference).toEqual({ status: "provider_not_configured", generated_answer: null });
  expect(value.target_reference?.dereferenced).toBe(false);
  expect(value.evidence[0].fields.coverage).toBeNull();
});
it("rejects malformed identifiers before any request", async () => {
  await expect(readGroundedContext("not-a-uuid", SITE)).rejects.toThrow();
  await expect(readGroundedContext(ID, "../../auth")).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
type Mutate = (body: Record<string, any>) => void;
it.each<[string, Mutate]>([
  ["a generated answer", b => { b.inference.generated_answer = "invented"; }],
  ["a configured provider", b => { b.inference.status = "configured"; }],
  ["a dereferenced target", b => { b.target_reference.dereferenced = true; }],
  ["stored text marked as instructions", b => { b.evidence[0].stored_text_is_data = false; }],
  ["another site", b => { b.evidence[0].fields.site_id = OTHER; }],
  ["another recommendation", b => { b.evidence[0].fields.recommendation_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9"; }],
  ["an insufficient status carrying evidence", b => { b.status = "insufficient_evidence"; }],
  ["an unknown status", b => { b.status = "answered"; }],
  ["a citation of another recommendation", b => { b.evidence[0].citation.id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9"; }],
  ["a citation of another rule version", b => { b.evidence[0].citation.rule_version = "p2-rules-other"; }],
  ["a target pointer differing from the evidence row", b => { b.target_reference.target_ref = "dddddddd-dddd-4ddd-8ddd-ddddddddddd9"; }],
  ["a target type differing from the evidence row", b => { b.target_reference.target_type = "delivery"; }],
])("fails closed on %s", async (_label, mutate) => {
  const body = envelope() as Record<string, any>;
  mutate(body);
  reply = body;
  await expect(readGroundedContext(ID, SITE)).rejects.toThrow();
});

const EXPECTED = { target_type: "waste_event", target_ref: TARGET, rule_version: "p2-rules-provisional-v0" };
it("accepts an envelope that matches the selected alert's target and rule version", async () => {
  await expect(readGroundedContext(ID, SITE, undefined, EXPECTED)).resolves.toMatchObject({ status: "grounded_context_only" });
});
it.each<[string, Mutate]>([
  ["the same pointer but another target than the selected alert", b => {
    b.target_reference.target_ref = "dddddddd-dddd-4ddd-8ddd-ddddddddddd9"; b.evidence[0].fields.target_ref = "dddddddd-dddd-4ddd-8ddd-ddddddddddd9"; }],
  ["another rule version than the selected alert", b => {
    b.evidence[0].citation.rule_version = "p2-rules-other"; b.evidence[0].fields.rule_version = "p2-rules-other"; }],
])("fails closed on %s", async (_label, mutate) => {
  const body = envelope() as Record<string, any>;
  mutate(body);
  reply = body;
  await expect(readGroundedContext(ID, SITE, undefined, EXPECTED)).rejects.toThrow();
});