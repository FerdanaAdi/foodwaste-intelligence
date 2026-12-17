import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { assertCurrent, authSnapshot, subscribeAuth } from "@/backend/auth";
import { isUUID } from "@/backend/contract";
import { askCopilot, type CopilotAnswer, type CopilotExpected } from "@/backend/p1";
import { alertContextKey } from "./useAlertSource";

type CopilotState = { key: string; phase: "idle" | "loading" | "ready" | "error"; data?: CopilotAnswer; message?: string };
export type CopilotView = { phase: "idle" | "loading" } | { phase: "ready"; data: CopilotAnswer } |
  { phase: "error"; message: string } | { phase: "unavailable"; contextInvalid: boolean };

/**
 * One user-initiated, read-only request at a time. The identity key covers session, generation, site,
 * recommendation and rule version: a result can only be shown for the exact context that asked, and any
 * change (A-B-A selection, site switch, logout/login, unmount) aborts the request and discards its outcome.
 * Nothing is sent automatically, retried or stored.
 */
export function useCopilotAsk(recommendationId: string, siteId: string, expected: CopilotExpected) {
  const auth = useSyncExternalStore(subscribeAuth, authSnapshot);
  const key = JSON.stringify([alertContextKey(auth), recommendationId, siteId, expected.rule_version]);
  const allowed = auth.phase === "ready" && !!auth.session && siteId === auth.site &&
    isUUID(recommendationId) && isUUID(siteId);
  const [state, setState] = useState<CopilotState>({ key, phase: "idle" });
  const sequence = useRef(0);
  const controller = useRef<AbortController | null>(null);
  // Runs on identity change and on unmount: invalidates any in-flight request and forgets its state, so an
  // A -> B -> A round trip can never revive A's old loading or result state.
  useEffect(() => () => {
    sequence.current += 1;
    controller.current?.abort();
    controller.current = null;
    setState({ key: '', phase: 'idle' });
  }, [key]);
  const ask = useCallback((question: string) => {
    if (!allowed) return;
    controller.current?.abort();
    const request = ++sequence.current;
    const own = new AbortController();
    controller.current = own;
    const snapshot = authSnapshot();
    setState({ key, phase: "loading" });  // the previous answer is dropped before the new one is requested
    const current = () => request === sequence.current && !own.signal.aborted;
    askCopilot(recommendationId, siteId, question, own.signal, expected).then(data => {
      if (!current()) return;
      assertCurrent(snapshot);
      setState({ key, phase: "ready", data });
    }).catch(error => {
      if (!current()) return;
      setState({ key, phase: "error", message: error instanceof Error && error.message
        ? error.message : "Pertanyaan tidak dapat diproses." });
    });
  }, [allowed, key, recommendationId, siteId, expected.rule_version]);
  const reset = useCallback(() => {
    sequence.current += 1;
    controller.current?.abort();
    controller.current = null;
    setState({ key, phase: "idle" });
  }, [key]);
  let view: CopilotView;
  if (!allowed) view = { phase: "unavailable", contextInvalid: !(auth.phase === "ready" && siteId === auth.site) };
  else if (state.key !== key) view = { phase: "idle" };  // synchronous guard: never show another identity's data
  else if (state.phase === "ready" && state.data) view = { phase: "ready", data: state.data };
  else if (state.phase === "error") view = { phase: "error", message: state.message ?? "Pertanyaan tidak dapat diproses." };
  else view = { phase: state.phase === "loading" ? "loading" : "idle" };
  return { view, ask, reset };
}
