import { useAtom, useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@aoki/client-runtime/environment";
import type { SideThreadOpenIntent } from "@aoki/client-runtime/side-thread";
import {
  connectLinkedEnvironment,
  isLinkedThreadWorking,
  type LinkedThreadOpen,
  resolveLinkedThreadOpen,
} from "@aoki/client-runtime/linked-thread";
import type { EnvironmentId, ThreadId } from "@aoki/contracts/baseSchemas";
import type { ScopedThreadRef } from "@aoki/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useEffect, useRef } from "react";

import type { TurnItemSource } from "../components/chat/timelineRowContext";
import { connectPairing, reachesEnvironment } from "../connection/onboarding";
import { useOpenThreadPage } from "../hooks/useOpenThreadPage";
import { openSideThread } from "../lib/sideChatPane";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { executeAtomQuery } from "@aoki/client-runtime/state/runtime";
import { readEnvironment, useEnvironmentConnected, useEnvironmentLabel } from "./environments";
import { peerLinkEnvironment, useLinkedEnvironments } from "./peerLinks";
import { threadReadThroughAtom } from "./threads";
import { useAtomCommand } from "./use-atom-command";

/**
 * Whether this client opens a thread on `environmentId` directly, or read-only through
 * `viaEnvironmentId`, which links there. A saved environment whose link is gone opens directly.
 */
export function useLinkedThreadOpen(
  viaEnvironmentId: EnvironmentId,
  environmentId: EnvironmentId | null,
): Exclude<LinkedThreadOpen, "unavailable"> {
  const saved = useEnvironmentLabel(environmentId) !== null;
  const connected = useEnvironmentConnected(environmentId);
  const asks = environmentId !== null && environmentId !== viaEnvironmentId && !connected;
  const links = useLinkedEnvironments(asks ? viaEnvironmentId : null, environmentId ?? undefined);
  if (environmentId === null) return "direct";
  const resolved = resolveLinkedThreadOpen({
    environmentId,
    viaEnvironmentId,
    own: saved ? { connected } : undefined,
    linked: links.has(environmentId),
  });
  return resolved === "direct" ? "direct" : "linked";
}

/**
 * How a click opens a thread `panelRef` says is on a linked environment, in `panelRef`'s right
 * panel or on the main screen as the click asks: the thread itself when this client is connected
 * there, else read-only through `panelRef`'s environment. A saved environment whose link is gone
 * opens the thread itself.
 */
export function useLinkedThreadOpener(
  panelRef: ScopedThreadRef,
  thread:
    | {
        readonly environmentId: EnvironmentId;
        readonly threadId: ThreadId;
        readonly label: string;
      }
    | undefined,
): {
  readonly mode: Exclude<LinkedThreadOpen, "unavailable">;
  readonly open: (intent: SideThreadOpenIntent) => void;
} | null {
  const openThreadPage = useOpenThreadPage();
  const viaEnvironmentId = panelRef.environmentId;
  const ownLabel = useEnvironmentLabel(thread?.environmentId ?? null);
  const mode = useLinkedThreadOpen(viaEnvironmentId, thread?.environmentId ?? null);
  if (thread === undefined) return null;
  return {
    mode,
    open: (intent) => {
      openSideThread({
        threadRef: scopeThreadRef(thread.environmentId, thread.threadId),
        panelRef,
        linkedLabel: mode === "linked" ? (ownLabel ?? thread.label) : undefined,
        intent,
        navigate: (ref) => openThreadPage(ref, mode === "linked" ? viaEnvironmentId : undefined),
      });
    },
  };
}

/**
 * `useLinkedThreadOpen` for a link that never asked whether `viaEnvironmentId` links to the thread's
 * environment, such as the name of a message's sender: it asks when the link is clicked.
 * "unavailable" does not say a link was removed: a thread that came from there needed none back.
 */
export async function readLinkedThreadOpen(
  viaEnvironmentId: EnvironmentId,
  environmentId: EnvironmentId,
): Promise<LinkedThreadOpen> {
  if (environmentId === viaEnvironmentId) return "direct";
  const own = readEnvironment(environmentId);
  if (own?.connection.phase === "connected") return "direct";
  // Unanswered, the read-only view says why.
  if (own === null && readEnvironment(viaEnvironmentId)?.connection.phase !== "connected") {
    return "linked";
  }
  peerLinkEnvironment.refreshNamesLacking(appAtomRegistry, viaEnvironmentId, [environmentId]);
  const names = await executeAtomQuery(
    appAtomRegistry,
    peerLinkEnvironment.names({ environmentId: viaEnvironmentId, input: {} }),
    { label: "linked thread open", reportFailure: false },
  );
  if (names._tag !== "Success") return own === null ? "linked" : "direct";
  return resolveLinkedThreadOpen({
    environmentId,
    viaEnvironmentId,
    own: own === null ? undefined : { connected: false },
    linked: names.value.links.some((link) => link.environmentId === environmentId),
  });
}

const streamFailure = <E>(result: AsyncResult.AsyncResult<unknown, E>): E | null =>
  AsyncResult.isFailure(result) ? Option.getOrNull(Cause.findErrorOption(result.cause)) : null;

/**
 * Loads `threadRef` through `viaEnvironmentId`, which links to its environment, for as long as the
 * caller shows it: whatever draws a thread then draws this one. `ready` is false until it does.
 */
export function useThreadReadThrough(viaEnvironmentId: EnvironmentId, threadRef: ScopedThreadRef) {
  const { environmentId, threadId } = threadRef;
  const target = { environmentId: viaEnvironmentId, input: { environmentId, threadId } };
  const [through, setThrough] = useAtom(threadReadThroughAtom(threadRef));
  // oxlint-disable-next-line aoki/no-unreasoned-state-sync -- points the thread's shared state at the linking environment while this view is mounted
  useEffect(() => {
    if (through === null) setThrough(viaEnvironmentId);
  }, [through, setThrough, viaEnvironmentId]);
  // oxlint-disable-next-line aoki/no-unreasoned-state-sync -- gives the thread's shared state back to its own environment on unmount
  useEffect(() => () => setThrough(null), [setThrough]);
  const stream = peerLinkEnvironment.threadView(target);
  const failure = useAtomValue(stream, streamFailure);
  const answered = useAtomValue(stream, AsyncResult.isSuccess);
  const lastView = peerLinkEnvironment.lastThreadView(target);
  const viewError = useAtomValue(lastView, (view) => view?.error ?? null);
  const error = failure ?? viewError;
  const showsWork = useAtomValue(lastView, (view) =>
    isLinkedThreadWorking(view?.thread.projection ?? null, null),
  );
  return {
    ready: useAtomValue(lastView, (view) => through !== null && view?.thread.projection != null),
    working: showsWork && error === null,
    title: useAtomValue(lastView, (view) => view?.thread.projection?.thread.title ?? null),
    hasEarlier: useAtomValue(
      lastView,
      (view) => view != null && view.thread.historyCursor !== null,
    ),
    history: useAtomValue(lastView, (view) => view?.history ?? null),
    loadEarlier: useAtomValue(lastView, (view) => view?.loadEarlier ?? null),
    /** What shows is what was kept: this stream has not answered yet. */
    syncing: !answered && failure === null,
    /** Why the stream is not running: it ended, or it waits to ask again. */
    error,
    /** Asks again now. */
    retry: useAtomRefresh(stream),
  };
}

/** A linked environment the add-environment dialog opens for, with what is known about it filled in. */
export interface AddEnvironmentPrefill {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly host: string | null;
}

export const addEnvironmentPrefillAtom = Atom.make<AddEnvironmentPrefill | null>(null).pipe(
  Atom.withLabel("add-environment-prefill"),
);

export type LinkedEnvironmentConnectState =
  | { readonly phase: "idle" | "connecting" }
  | { readonly phase: "unreachable"; readonly label: string }
  /** The user pairs with a code of their own; `prefill` reopens the dialog for it. */
  | { readonly phase: "manual"; readonly prefill: AddEnvironmentPrefill };

// Kept like the tab's reads, so the tab still says what happened after a visit to Settings.
const linkedEnvironmentConnectAtom = Atom.family((key: string) =>
  Atom.make<LinkedEnvironmentConnectState>({ phase: "idle" }).pipe(
    Atom.setIdleTTL(5 * 60_000),
    Atom.withLabel(`linked-environment-connect:${key}`),
  ),
);

/**
 * Connects this client to the environment a thread read through `viaEnvironmentId` lives in. One
 * step when that one can get a pairing for this client: the view then loads the thread itself.
 * Otherwise the add-environment dialog opens for that machine.
 */
export function useConnectLinkedEnvironment(
  viaEnvironmentId: EnvironmentId,
  threadRef: ScopedThreadRef,
  label: string,
) {
  const { environmentId } = threadRef;
  const navigate = useNavigate();
  const setPrefill = useAtomSet(addEnvironmentPrefillAtom);
  const mayPair = useAtomValue(peerLinkEnvironment.pairClient.permissionAtom(viaEnvironmentId));
  const quiet = { reportFailure: false, reportDefect: false } as const;
  const requestPairing = useAtomCommand(peerLinkEnvironment.pairClient, quiet);
  const reaches = useAtomCommand(reachesEnvironment, quiet);
  const pair = useAtomCommand(connectPairing, quiet);
  const [state, setState] = useAtom(linkedEnvironmentConnectAtom(scopedThreadKey(threadRef)));
  const shown = useRef(false);
  // oxlint-disable-next-line aoki/no-unreasoned-state-sync -- tells a pairing still in flight whether the view it was asked from is still there
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const addWithCode = (prefill: AddEnvironmentPrefill) => {
    setPrefill(prefill);
    void navigate({ to: "/settings/connections" });
  };
  /** `unasked` leaves a pairing code to the notice's button instead of opening Settings. */
  const connect = async (options?: { readonly unasked?: boolean }) => {
    setState({ phase: "connecting" });
    const outcome = await connectLinkedEnvironment({
      label,
      requestPairing: async () => {
        // Without it the linking environment refuses; the user can still pair by hand.
        if (!mayPair) return null;
        const result = await requestPairing({
          environmentId: viaEnvironmentId,
          input: { environmentId },
        });
        return result._tag === "Success" ? result.value : null;
      },
      reaches: async (host) => {
        const result = await reaches({ host, environmentId });
        return result._tag === "Success" && result.value;
      },
      pair: async ({ host, pairingCode }) => {
        const result = await pair({
          host,
          pairingCode,
          expectedEnvironmentId: environmentId,
        });
        return result._tag === "Success";
      },
    });
    if (outcome.type === "unreachable") {
      setState({ phase: "unreachable", label: outcome.label });
      return outcome;
    }
    if (outcome.type === "connected") {
      setState({ phase: "idle" });
      return outcome;
    }
    const prefill = { environmentId, label: outcome.label, host: outcome.host };
    setState({ phase: "manual", prefill });
    // A user who has gone elsewhere since is not taken to Settings.
    if (shown.current && options?.unasked !== true) addWithCode(prefill);
    return outcome;
  };
  return { state, connect, addWithCode };
}

/** Where a linked thread's expanded rows read an item in full: through the linking environment. */
export const linkedThreadItemSource = (
  viaEnvironmentId: EnvironmentId,
  environmentId: EnvironmentId,
): TurnItemSource => ({
  detail: (input) =>
    peerLinkEnvironment.threadItem({
      environmentId: viaEnvironmentId,
      input: { environmentId, ...input },
    }),
});
