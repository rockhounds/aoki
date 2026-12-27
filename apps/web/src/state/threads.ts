import {
  createCaptainRequestAtoms,
  createRunningCaptainAtom,
} from "@aoki/client-runtime/state/captain";
import { linkedThreadState } from "@aoki/client-runtime/linked-thread";
import { createChildThreadApprovalsAtom } from "@aoki/client-runtime/state/thread-requests";
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@aoki/client-runtime/environment";
import {
  type EnvironmentCatalogState,
  enabledEnvironmentIds,
} from "@aoki/client-runtime/state/connections";
import { arrayElementsEqual, parseThreadKey, threadKey } from "@aoki/client-runtime/state/entities";
import {
  createEnvironmentThreadDetailAtoms,
  createEnvironmentThreadShellAtoms,
  createEnvironmentThreadStateAtoms,
  startIdleThreadPageSaver,
  EMPTY_ENVIRONMENT_THREAD_STATE,
  type EnvironmentThreadState,
  createOlderSettledThreadAtoms,
  createThreadEnvironmentAtoms,
  createThreadFamilyAtoms,
} from "@aoki/client-runtime/state/threads";
import { isBranchPullRequestLinkedElsewhere } from "@aoki/client-runtime/thread-pull-requests";
import { type AtomCommand, runAtomCommand } from "@aoki/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@aoki/client-runtime/state/shell";
import type { EnvironmentId, ThreadId } from "@aoki/contracts/baseSchemas";
import type { ScopedThreadRef } from "@aoki/contracts/environment";
import type { OrchestrationV2ThreadShell } from "@aoki/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Stream from "effect/Stream";

import { environmentCatalog } from "../connection/catalog";
import type { ThreadSurface } from "../rightPanelStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { isDesktopLocalConnectionTarget } from "../connection/desktopLocal";
import { connectionAtomRuntime } from "../connection/runtime";
import { peerLinkEnvironment } from "./peerLinks";
import { serverEnvironment } from "./server";
import { environmentShell } from "./shell";
import { environmentPresentations } from "./presentation";

export const threadFamilies = createThreadFamilyAtoms(
  connectionAtomRuntime,
  environmentShell.stateAtom,
);
export const olderSettledThreads = createOlderSettledThreadAtoms(
  connectionAtomRuntime,
  environmentShell.stateAtom,
  {
    catalogValueAtom: environmentCatalog.catalogValueAtom,
    hiddenThreadTagsAtom: serverEnvironment.hiddenThreadTagsAtom,
  },
);
const threadCommands = createThreadEnvironmentAtoms(
  connectionAtomRuntime,
  threadFamilies.snapshotAtom,
  environmentShell.commandHistoryAtom,
);
type Triage = "settle" | "unsettle" | "snooze" | "unsnooze" | "pin";
/** The last one sent in each thread, until its reply. */
const pendingTriages = new Map<string, { readonly action: Triage }>();
/** False once another press came in between: settle, un-settle or pin, settle must all be sent. */
export const isLatestPendingTriage = (thread: ScopedThreadRef, action: Triage) =>
  pendingTriages.get(scopedThreadKey(thread))?.action === action;
const triage = <Input extends { readonly threadId: ThreadId }, A, E>(
  action: Triage,
  command: AtomCommand<{ readonly environmentId: EnvironmentId; readonly input: Input }, A, E>,
): typeof command => ({
  ...command,
  run: (registry, target) => {
    const key = scopedThreadKey({ ...target, threadId: target.input.threadId });
    const press = { action };
    pendingTriages.set(key, press);
    const clear = Effect.sync(() => {
      if (pendingTriages.get(key) === press) pendingTriages.delete(key);
    });
    return command.run(registry, target).pipe(Effect.ensuring(clear));
  },
});
export const threadEnvironment = {
  ...threadCommands,
  settle: triage("settle", threadCommands.settle),
  unsettle: triage("unsettle", threadCommands.unsettle),
  snooze: triage("snooze", threadCommands.snooze),
  unsnooze: triage("unsnooze", threadCommands.unsnooze),
  // Pinning un-settles and wakes the thread.
  pin: triage("pin", threadCommands.pin),
};
const environmentThreads = createEnvironmentThreadStateAtoms(connectionAtomRuntime);

/** The environment a thread is read through while a view shows it without connecting to its own. */
const readThroughFamily = Atom.family((key: string) =>
  Atom.make<EnvironmentId | null>(null).pipe(
    Atom.setIdleTTL(0),
    Atom.withLabel(`web-thread-read-through:${key}`),
  ),
);

export const threadReadThroughAtom = (ref: ScopedThreadRef) => readThroughFamily(threadKey(ref));

const threadStateAtom = Atom.family((key: string) => {
  const { environmentId, threadId } = parseThreadKey(key);
  const own = environmentThreads.stateAtom(environmentId, threadId);
  return Atom.readable(
    (get) => {
      const via = get(readThroughFamily(key));
      if (via === null) return get(own);
      const target = { environmentId: via, input: { environmentId, threadId } };
      return AsyncResult.success(
        linkedThreadState(get(peerLinkEnvironment.lastThreadView(target))),
      );
    },
    (refresh) => refresh(own),
  ).pipe(Atom.setIdleTTL(0), Atom.withLabel(`web-environment-thread:${key}`));
});
export const environmentThreadStateAtom = (environmentId: EnvironmentId, threadId: ThreadId) =>
  threadStateAtom(threadKey({ environmentId, threadId }));
export const environmentThreadDetails = createEnvironmentThreadDetailAtoms(
  environmentThreadStateAtom,
);

// The host can finish a message's run before its dispatch reply arrives. An ended run proves the
// host took the message, so the send settles instead of holding the composer and the thread's queue.
export const startComposerTurn: typeof threadEnvironment.startTurn = {
  label: threadEnvironment.startTurn.label,
  run: (registry, target) => {
    const dispatch = threadEnvironment.startTurn.run(registry, target);
    const { environmentId, input } = target;
    if (input.bootstrap) return dispatch;
    const runEnded = AtomRegistry.toStream(
      registry,
      environmentThreadDetails.stateAtom({ environmentId, threadId: input.threadId }),
    ).pipe(
      Stream.filter((state) =>
        Option.exists(state.data, (thread) =>
          thread.runs.some(
            (run) => run.userMessageId === input.message.messageId && run.completedAt !== null,
          ),
        ),
      ),
      Stream.runHead,
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.never,
          onSome: ({ sequence }) => Effect.succeed({ sequence }),
        }),
      ),
    );
    return Effect.raceFirst(dispatch, runEnded);
  },
};

export const environmentThreadShells = createEnvironmentThreadShellAtoms({
  catalogValueAtom: environmentCatalog.catalogValueAtom,
  connectionPhaseAtom: environmentPresentations.connectionPhaseAtom,
  snapshotAtom: threadEnvironment.snapshotAtom,
  shellStateAtom: environmentShell.stateValueAtom,
  threadFamilyAtom: threadFamilies.familyAtom,
  subagentsSourceAtom: environmentThreadDetails.subagentsSourceAtom,
  hiddenThreadTagsAtom: serverEnvironment.hiddenThreadTagsAtom,
  threadGroupsEnabledAtom: serverEnvironment.threadGroupsEnabledAtom,
});
export const childThreadApprovalsAtom = createChildThreadApprovalsAtom({
  childThreadInputsAtom: environmentThreadShells.childThreadInputsAtom,
  pendingRequestsAtom: environmentThreadDetails.pendingRequestsAtom,
});

export const { captainRequestThreadsAtom, captainRequestsAtom, shownCaptainRequestAtom } =
  createCaptainRequestAtoms({
    captainThreadInputsAtom: environmentThreadShells.captainThreadInputsAtom,
    threadShellAtom: environmentThreadShells.threadShellAtom,
    pendingRequestsAtom: environmentThreadDetails.pendingRequestsAtom,
    quietThreadAtom: environmentThreadDetails.quietThreadAtom,
    assistantMessageTextAtom: environmentThreadDetails.assistantMessageTextAtom,
  });
export const runningCaptainAtom = createRunningCaptainAtom({
  threadShellAtom: environmentThreadShells.quietThreadShellAtom,
});

/**
 * Title and lineage for a side thread's tab, without loading the thread: its shell, or for one
 * read through `via` what that read last showed.
 */
const sideThreadSummaryFamily = Atom.family((key: string) => {
  const [input, via] = JSON.parse(key) as [ScopedThreadRef, EnvironmentId | null];
  const shell = environmentThreadShells.quietThreadShellAtom(input);
  return Atom.make((get): Pick<EnvironmentThreadShell, "title" | "lineage"> | null => {
    const listed = get(shell);
    if (listed !== null || via === null) return listed;
    const view = get(peerLinkEnvironment.lastThreadView({ environmentId: via, input }));
    return view?.thread.projection?.thread ?? null;
  }).pipe(Atom.setIdleTTL(0), Atom.withLabel(`web-side-thread-summary:${key}`));
});
export const sideThreadSummaryAtom = (
  panelEnvironmentId: EnvironmentId,
  { threadId, environmentId = panelEnvironmentId, linkedLabel }: ThreadSurface,
) =>
  sideThreadSummaryFamily(
    JSON.stringify([
      { environmentId, threadId },
      linkedLabel === undefined ? null : panelEnvironmentId,
    ]),
  );

const EMPTY_THREAD_STATE_ATOM = Atom.make(AsyncResult.success(EMPTY_ENVIRONMENT_THREAD_STATE)).pipe(
  Atom.withLabel("web-environment-thread:empty"),
);

export function useEnvironmentThread(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
): EnvironmentThreadState {
  const result = useAtomValue(
    environmentId !== null && threadId !== null
      ? environmentThreadStateAtom(environmentId, threadId)
      : EMPTY_THREAD_STATE_ATOM,
  );
  const state = AsyncResult.getOrElse(result, () => EMPTY_ENVIRONMENT_THREAD_STATE);
  return state;
}

/** Whether another thread on this thread's shared checkout linked the branch pull request. */
export function useBranchPullRequestLinkedElsewhere(
  environmentId: EnvironmentId,
  thread: Pick<EnvironmentThreadShell, "projectId" | "worktreePath" | "pullRequests"> | null,
  pr: { readonly url: string; readonly number: number } | null | undefined,
): boolean {
  return useAtomValue(
    threadEnvironment.snapshotAtom(environmentId),
    (snapshot) =>
      snapshot !== null &&
      thread !== null &&
      pr != null &&
      isBranchPullRequestLinkedElsewhere(snapshot.threads, thread, pr),
  );
}

const isRunning = (status: string) =>
  status === "preparing" || status === "queued" || status === "starting" || status === "running";

type KeptThreads = ReadonlyMap<EnvironmentId, ReadonlySet<ThreadId>>;

function isDetailDone<E>(result: AsyncResult.AsyncResult<EnvironmentThreadState, E>): boolean {
  if (!AsyncResult.isSuccess(result)) return true;
  const { status, data, error } = result.value;
  if (status === "deleted" || Option.isSome(error)) return true;
  return (
    status === "live" &&
    !Option.exists(data, (thread) => thread.runs.some((run) => isRunning(run.status)))
  );
}

/**
 * Keep-alive only targets desktop-managed local backends (primary and local WSL):
 * local loopback streams preserve instant thread switches without burning wire
 * bandwidth on remote, relay, or SSH-tunnel environments.
 */
export function localKeepAliveEnvironmentIds(
  catalog: EnvironmentCatalogState,
): ReadonlyArray<EnvironmentId> {
  const environmentIds: Array<EnvironmentId> = [];
  for (const environmentId of enabledEnvironmentIds(catalog)) {
    const entry = catalog.entries.get(environmentId);
    if (
      entry !== undefined &&
      (entry.target._tag === "PrimaryConnectionTarget" ||
        isDesktopLocalConnectionTarget(entry.target))
    ) {
      environmentIds.push(environmentId);
    }
  }
  return environmentIds;
}

export function createLocalKeepAliveEnvironmentIdsAtom(
  catalogValueAtom: Atom.Atom<EnvironmentCatalogState>,
) {
  let previous: ReadonlyArray<EnvironmentId> = [];
  return Atom.make((get): ReadonlyArray<EnvironmentId> => {
    const next = localKeepAliveEnvironmentIds(get(catalogValueAtom));
    if (arrayElementsEqual(previous, next)) return previous;
    previous = next;
    return next;
  }).pipe(Atom.withLabel("web-local-keep-alive-environment-ids"));
}

/** Keeps stopped threads mounted until their independent detail stream is live and also reports stopped. */
export function createRunningThreadKeepAliveAtom<E>(input: {
  readonly environmentIdsAtom: Atom.Atom<ReadonlyArray<EnvironmentId>>;
  readonly threadsAtom: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<ReadonlyArray<Pick<OrchestrationV2ThreadShell, "id" | "status">>>;
  readonly stateAtom: (
    environmentId: EnvironmentId,
    threadId: ThreadId,
  ) => Atom.Atom<AsyncResult.AsyncResult<EnvironmentThreadState, E>>;
}) {
  const runningThreadIdsAtom = Atom.family((environmentId: EnvironmentId) => {
    let previous: ReadonlyArray<ThreadId> = [];
    return Atom.make((get) => {
      const running = get(input.threadsAtom(environmentId)).flatMap((thread) =>
        isRunning(thread.status) ? [thread.id] : [],
      );
      if (arrayElementsEqual(previous, running)) return previous;
      previous = running;
      return running;
    }).pipe(Atom.withLabel(`web-running-thread-ids:${environmentId}`));
  });

  return Atom.make((get): KeptThreads => {
    const previous = Option.getOrUndefined(get.self<KeptThreads>());
    const kept = new Map<EnvironmentId, ReadonlySet<ThreadId>>();
    for (const environmentId of get(input.environmentIdsAtom)) {
      const threadIds = new Set(get(runningThreadIdsAtom(environmentId)));
      for (const threadId of previous?.get(environmentId) ?? []) {
        if (threadIds.has(threadId)) continue;
        const stateAtom = input.stateAtom(environmentId, threadId);
        // A get dependency would hold stopped streams open until another change rebuilds this atom.
        if (isDetailDone(get.once(stateAtom))) continue;
        threadIds.add(threadId);
        get.subscribe(stateAtom, (state) => {
          if (isDetailDone(state)) get.refreshSelf();
        });
      }
      for (const threadId of threadIds) get.mount(input.stateAtom(environmentId, threadId));
      kept.set(environmentId, threadIds);
    }
    return kept;
  }).pipe(Atom.withLabel("web-running-thread-keep-alive"));
}

export const runningThreadKeepAliveAtom = createRunningThreadKeepAliveAtom({
  environmentIdsAtom: createLocalKeepAliveEnvironmentIdsAtom(environmentCatalog.catalogValueAtom),
  threadsAtom: environmentThreadShells.environmentThreadsAtom,
  stateAtom: environmentThreads.backgroundStateAtom,
});

/** Saves each listed thread's latest page as it stops working, whatever screen shows. */
export const installIdleThreadPages = () =>
  startIdleThreadPageSaver({
    registry: appAtomRegistry,
    threadsAtom: environmentThreadShells.liveNavigationThreadShellsAtom,
    save: ({ environmentId, threadId }) =>
      void runAtomCommand(
        appAtomRegistry,
        threadEnvironment.saveLatestPage,
        { environmentId, input: { threadId } },
        { reportFailure: false },
      ),
  });
