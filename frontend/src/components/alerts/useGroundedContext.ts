import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { assertCurrent, authSnapshot, subscribeAuth } from "@/backend/auth";
import { isUUID } from "@/backend/contract";
import { readGroundedContext, type GroundedContext, type GroundedExpected } from "@/backend/p1";
import { alertContextKey } from "./useAlertSource";

type GroundedState = { key: string; phase: "loading" | "ready" | "error"; data?: GroundedContext };
export type GroundedView = { phase: "loading" | "error" } | { phase: "ready"; data: GroundedContext } |
  { phase: "unavailable"; contextInvalid: boolean };

/**
 * GET-only. Same identity discipline as useAlertSource: A -> B -> A never reuses A's old result.
 * `expected` is the selected alert's own target/rule identity; a mismatching envelope fails closed.
 */
export function useGroundedContext(recommendationId: string, siteId: string, expected: GroundedExpected): GroundedView {
  const auth = useSyncExternalStore(subscribeAuth, authSnapshot);
  const key = JSON.stringify([alertContextKey(auth), recommendationId, siteId,
    expected.target_type, expected.target_ref, expected.rule_version]);
  const allowed = auth.phase === "ready" && !!auth.session && siteId === auth.site;
  const valid = isUUID(recommendationId) && isUUID(siteId) && isUUID(expected.target_ref);
  const [state, setState] = useState<GroundedState>({ key, phase: "loading" });
  const sequence = useRef(0);
  useEffect(() => {
    const request = ++sequence.current;
    const controller = new AbortController();
    let active = true;
    const current = () => active && !controller.signal.aborted && request === sequence.current;
    if (!allowed || !valid) return () => { active = false; controller.abort(); };
    const snapshot = authSnapshot();
    setState({ key, phase: "loading" });
    readGroundedContext(recommendationId, siteId, controller.signal,
      { target_type: expected.target_type, target_ref: expected.target_ref, rule_version: expected.rule_version })
      .then(data => {
        if (!current()) return;
        assertCurrent(snapshot);
        setState({ key, phase: "ready", data });
      }).catch(() => { if (current()) setState({ key, phase: "error" }); });
    return () => { active = false; controller.abort(); };
    // key carries every auth/site/recommendation/target identity.
  }, [key, allowed, valid]);
  // Synchronous guard: before the effect runs, never render data from another identity.
  if (!allowed || !valid) return { phase: "unavailable", contextInvalid: !allowed };
  if (state.key !== key) return { phase: "loading" };
  if (state.phase === "ready" && state.data) return { phase: "ready", data: state.data };
  return { phase: state.phase === "error" ? "error" : "loading" };
}
