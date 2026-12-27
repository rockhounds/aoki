import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@aoki/client-runtime/environment";
import { thrownErrorMessage } from "@aoki/client-runtime/errors";
import { sideThreadKindOf } from "@aoki/client-runtime/side-thread";
import { formatSubagentDisplayTitle } from "@aoki/client-runtime/state/subagent-display";
import { selectLatestSubagentsByChildThread } from "@aoki/client-runtime/state/thread-relationships";
import {
  normalizeSubagentStatus,
  reconcileProjectedSubagentWithShell,
} from "@aoki/client-runtime/state/thread-subagents";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@aoki/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@aoki/contracts/auth";
import type { ScopedThreadRef } from "@aoki/contracts/environment";
import { isOrchestrationV2WorkActive } from "@aoki/contracts/orchestrationV2";
import { threadContextRecord } from "@aoki/shared/composerContextReferences";
import { deriveSubagentElapsedMs } from "@aoki/shared/orchestrationTiming";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { ArrowLeftIcon, ArrowUpRightIcon, SquareIcon, Trash2Icon, XIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import { useClosedViewStore } from "../../closedViewStore";
import { useComposerDraftStore } from "../../composerDraftStore";
import { ComposerHandleContext } from "../../composerHandleContext";
import { useDiffPanelStore } from "../../diffPanelStore";
import { useClientSettings } from "../../hooks/useSettings";
import { releaseComposerDraftUploads } from "../../lib/composerDraftUploads";
import type { SideChatParentPanel } from "../../lib/sideChatPane";
import { readLocalApi } from "../../localApi";
import {
  hostRightPanel,
  rightPanelHostRef,
  type ThreadSurface,
  threadSurfaceRef,
  useRightPanelStore,
} from "../../rightPanelStore";
import { useQuietThreadProjection, useQuietThreadShell } from "../../state/entities";
import { useEnvironmentConnected, useEnvironmentLabel } from "../../state/environments";
import { providersIgnoringCheckedAtAtom } from "../../state/server";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentScope } from "../../state/session";
import { useEnvironmentShellStatus } from "../../state/shell";
import { threadEnvironment, useEnvironmentThread } from "../../state/threads";
import {
  buildThreadRouteParams,
  isThreadRouteSnapshotAuthoritative,
  resolveThreadRouteRenderState,
} from "../../threadRoutes";
import { useOpenThreadFamily, useThreadLoadFailure } from "../ThreadRouteView";
import { useAtomCommand } from "../../state/use-atom-command";
import { useThreadPopout } from "../../threadPopoutStore";
import { textDirection } from "../../textDirection";
import ChatView from "../ChatView";
import { PoppedOutThreadState } from "../ThreadPopoutHost";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { AgentElapsed } from "./AgentElapsed";
import { BackgroundThreadContext } from "./backgroundThread";
import { LinkedThread } from "./LinkedThread";
import { ThreadRelationshipIcon, threadRelationshipStatusLabel } from "./ThreadRelationshipIcon";
import { closeThreadFindIn } from "./threadFindStore";
import {
  projectionToTimingSource,
  resolvePanelSubagentStopTarget,
  toSubagentElapsedInput,
} from "./threadSubagentsPanel.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

function SubagentPaneHeader(props: {
  readonly title: string;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
  readonly onBackToSubagents?: (() => void) | undefined;
  readonly onOpenInMainView?: (() => void) | undefined;
  readonly onClose?: (() => void) | undefined;
}) {
  const gt = useGT();
  return (
    <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border/60 pr-1.5 pl-2">
      {props.onBackToSubagents ? (
        <SharedTooltipTrigger
          render={
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label={gt`Back to subagents`}
              onClick={props.onBackToSubagents}
            >
              <ArrowLeftIcon />
            </Button>
          }
          label={gt`Back to subagents`}
          side="bottom"
        />
      ) : null}
      {props.leading}
      <h2
        className="min-w-0 flex-1 truncate text-xs font-medium text-foreground"
        dir={textDirection(props.title)}
      >
        {props.title}
      </h2>
      {props.trailing}
      {props.onOpenInMainView ? (
        <SharedTooltipTrigger
          render={
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label={gt`Open in main view`}
              onClick={props.onOpenInMainView}
            >
              <ArrowUpRightIcon />
            </Button>
          }
          label={gt`Open in main view`}
          side="bottom"
        />
      ) : null}
      {props.onClose ? (
        <Button variant="ghost-muted" size="icon-xs" aria-label={gt`Close`} onClick={props.onClose}>
          <XIcon />
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Leaves focus in the pane when its chat goes away under the user. Focus dropped to the page would
 * move to the main composer, along with the rest of the sentence.
 */
function keepFocusInPane(chat: HTMLDivElement) {
  const pane = chat.closest<HTMLElement>("[data-side-chat-pane]");
  return () => {
    if (!chat.contains(chat.ownerDocument.activeElement)) return;
    // After the commit, when the pane can take focus. A closed pane is detached and takes none.
    queueMicrotask(() => pane?.focus({ preventScroll: true }));
  };
}

/**
 * A side chat or a subagent as a tab: the thread's own chat, which decides its bottom, the
 * composer or the read-only bar, as it does on the main screen.
 */
export default function SideThreadPane(props: {
  /** The thread whose panel shows the tab. */
  readonly parentRef: ScopedThreadRef;
  readonly surface: ThreadSurface;
  readonly parentPanel: SideChatParentPanel;
  readonly onClose: () => void;
  readonly onBackToSubagents?: (() => void) | undefined;
  readonly onOpenInMainView?: (() => void) | undefined;
}) {
  const { parentRef, surface } = props;
  const { threadId } = surface;
  const gt = useGT();
  const navigate = useNavigate();
  const m = useMessages();
  const threadRef = threadSurfaceRef(parentRef.environmentId, surface);
  const { environmentId } = threadRef;
  const onParentEnvironment = environmentId === parentRef.environmentId;
  const { linkedLabel } = surface;
  const environmentLabel = useEnvironmentLabel(environmentId) ?? linkedLabel ?? null;
  // Once connected, the pane stays the thread's own chat through a dropped connection.
  const connected = useEnvironmentConnected(environmentId);
  const [ownChat, setOwnChat] = useState(linkedLabel === undefined || connected);
  if (connected && !ownChat) setOwnChat(true);
  const poppedOut = useThreadPopout(threadRef) !== undefined;
  const showInMainView = useEffectEvent(
    () =>
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(threadRef),
      }),
  );
  // oxlint-disable-next-line aoki/no-unreasoned-state-sync -- registers the parent panel as host in the panel store, and closes this side chat's find with its pane
  useEffect(() => {
    // A popped-out thread is not shown here, so its panel actions stay its own.
    if (poppedOut) return;
    const ref = scopeThreadRef(environmentId, threadId);
    const key = scopedThreadKey(ref);
    // The parent's panel reads files, diffs and browser tabs from the parent's environment, so what
    // a thread of another one opens goes to its own panel, which only the main view shows. A link
    // still being looked up marks an action, and an agent opens tabs; neither opened one here.
    const unhost = onParentEnvironment
      ? hostRightPanel(ref, parentRef)
      : useRightPanelStore.subscribe((state, previous) => {
          if (
            state.byThreadKey[key] !== previous.byThreadKey[key] &&
            state.userActionRevisionByThreadKey[key] !== previous.userActionRevisionByThreadKey[key]
          )
            showInMainView();
        });
    return () => {
      unhost();
      // Crossing the sheet breakpoint remounts the pane in the same commit, which re-hosts it.
      queueMicrotask(() => {
        if (rightPanelHostRef(ref) === ref) closeThreadFindIn(key);
      });
    };
  }, [environmentId, onParentEnvironment, parentRef, poppedOut, threadId]);
  const shell = useQuietThreadShell(threadRef);
  const bootstrapComplete = isThreadRouteSnapshotAuthoritative(
    useEnvironmentShellStatus(environmentId),
  );
  // The shell can leave an idle subagent out, so its own detail says whether it still exists.
  const unlistedDetail = useEnvironmentThread(
    shell === null ? environmentId : null,
    shell === null ? threadId : null,
  );
  useOpenThreadFamily(threadRef, bootstrapComplete && shell === null);
  const renderState = resolveThreadRouteRenderState({
    bootstrapComplete,
    serverThreadExists: shell !== null,
    serverThreadDeleted: shell?.deletedAt != null,
    unlistedThreadDetail: unlistedDetail,
    draftThreadExists: false,
  });
  const loadFailure = useThreadLoadFailure(
    shell === null ? threadRef : null,
    renderState,
    unlistedDetail.error,
  );
  const projection = useQuietThreadProjection(threadRef)?.projection;
  const providers = useAtomValue(providersIgnoringCheckedAtAtom(environmentId));
  const thread = shell ?? projection?.thread ?? null;
  // `EnvironmentThreadShell` omits `creationSource`; read the underlying wire shell or projection thread.
  const threadMeta = shell?.source ?? projection?.thread ?? null;
  const ownerParentId = thread?.lineage.parentThreadId ?? null;
  const ownerParentRef =
    ownerParentId !== null && ownerParentId !== threadId
      ? scopeThreadRef(environmentId, ownerParentId)
      : parentRef;
  const ownerParentProjection = useQuietThreadProjection(ownerParentRef)?.projection;
  // A tab opens for side chats and subagents only, so an unloaded one is still one of them.
  const liveKind = sideThreadKindOf(threadMeta);
  // A deleted thread takes its data with it, so the tab remembers what it showed.
  const [shownKind, setShownKind] = useState(liveKind);
  if (liveKind !== null && liveKind !== shownKind) setShownKind(liveKind);
  const kind = liveKind ?? shownKind ?? "subagent";
  const isSideChat = kind === "side-chat";
  // A focused pane stays focusable when its chat comes back, or focus would drop to the page then.
  const [paneFocused, setPaneFocused] = useState(false);
  const canOperate = useEnvironmentScope(
    ownChat ? environmentId : null,
    AuthOrchestrationOperateScope,
  );
  const canOperateWorkflow = useAtomValue(
    orchestrationEnvironment.stopWorkflow.permissionAtom(environmentId),
  );
  const deleteThread = useAtomCommand(threadEnvironment.delete, { reportFailure: false });
  const interruptTurn = useAtomCommand(threadEnvironment.interruptTurn, { reportFailure: false });
  const stopWorkflowCommand = useAtomCommand(orchestrationEnvironment.stopWorkflow, {
    reportFailure: false,
  });
  const confirmThreadDelete = useClientSettings((settings) => settings.confirmThreadDelete);
  const [deleting, setDeleting] = useState(false);
  const [stopping, setStopping] = useState(false);
  // Closing an unused side chat deletes it, which would leave the link unreadable.
  const canAddToChat = shell !== null && shell.latestUserMessageAt !== null;
  const addToChat = () => {
    if (!canAddToChat) return;
    useComposerDraftStore
      .getState()
      .addThreadContexts(parentRef, [threadContextRecord(threadRef, shell.title)], {
        insertAtCaret: false,
      });
  };

  const deleteSideChat = async () => {
    if (!canOperate || shell === null || deleting) return;
    if (confirmThreadDelete) {
      const api = readLocalApi();
      if (!api) return;
      const confirmed = await settlePromise(() =>
        api.dialogs.confirm(
          [
            gt`Delete side chat "${{ title: shell.title }}"?`,
            gt`This permanently clears its conversation history.`,
          ].join("\n"),
          { variant: "destructive" },
        ),
      );
      if (confirmed._tag === "Failure" || !confirmed.value) return;
    }
    setDeleting(true);
    const result = await deleteThread({
      environmentId,
      input: { threadId },
    });
    setDeleting(false);
    if (result._tag === "Success") {
      releaseComposerDraftUploads(threadRef);
      useComposerDraftStore.getState().clearDraftThread(threadRef);
      useRightPanelStore.getState().closeSurface(parentRef, surface.id);
      useClosedViewStore.getState().forget({ kind: "panel-tab", threadRef: parentRef, surface });
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Could not delete the side chat`,
        description: thrownErrorMessage(error, m),
      });
    }
  };

  const matchedSubagent = isSideChat
    ? undefined
    : selectLatestSubagentsByChildThread(ownerParentProjection?.subagents ?? []).get(threadId);
  const timingSource = shell?.source ?? projectionToTimingSource(projection);
  const reconciledSubagent =
    matchedSubagent === undefined
      ? null
      : reconcileProjectedSubagentWithShell(matchedSubagent, timingSource);
  const subagentStatus = isSideChat
    ? null
    : reconciledSubagent !== null
      ? normalizeSubagentStatus(reconciledSubagent.status)
      : timingSource !== null
        ? normalizeSubagentStatus(
            timingSource.activityRunStatus ??
              (timingSource.status === "queued" ? "pending" : timingSource.status),
          )
        : null;
  const subagentRunning = subagentStatus !== null && isOrchestrationV2WorkActive(subagentStatus);
  const subagentProviderInstanceId =
    thread?.modelSelection.instanceId ?? matchedSubagent?.providerInstanceId;
  const subagentProvider = providers?.find(
    (entry) => entry.instanceId === subagentProviderInstanceId,
  );
  const subagentDriver = subagentProvider?.driver ?? matchedSubagent?.driver;
  const stopTarget = isSideChat
    ? null
    : resolvePanelSubagentStopTarget({
        subagent: matchedSubagent,
        childThreadId: threadId,
        childThread: threadMeta,
        active: subagentRunning,
        canOperate,
        canOperateWorkflow: ownChat && canOperateWorkflow,
      });

  const stopSubagent = async () => {
    if (stopTarget === null || stopping) return;
    setStopping(true);
    const result =
      stopTarget.kind === "workflow"
        ? await stopWorkflowCommand({
            environmentId,
            input: stopTarget.input,
          })
        : await interruptTurn({ environmentId, input: stopTarget.input });
    setStopping(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title:
          stopTarget.kind === "workflow"
            ? gt`Could not stop workflow`
            : gt`Could not stop subagent`,
      });
    }
  };

  const subagentTiming =
    subagentStatus === null
      ? null
      : toSubagentElapsedInput({
          status: subagentStatus,
          startedAt:
            reconciledSubagent !== null
              ? reconciledSubagent.startedAt
              : (timingSource?.activityRunStartedAt ?? timingSource?.latestRunStartedAt ?? null),
          completedAt: subagentRunning
            ? null
            : reconciledSubagent !== null
              ? reconciledSubagent.completedAt
              : (timingSource?.latestRunCompletedAt ?? null),
        });
  const showSubagentElapsed =
    subagentTiming !== null && deriveSubagentElapsedMs(subagentTiming, 0) !== null;

  const parentPanel: SideChatParentPanel = onParentEnvironment
    ? props.parentPanel
    : {
        ...props.parentPanel,
        openToolDiff: (target) => {
          useDiffPanelStore.getState().selectToolCall(threadRef, target);
          useRightPanelStore.getState().open(threadRef, "diff");
        },
      };

  const title =
    thread === null
      ? isSideChat
        ? gt`Side chat`
        : gt`Subagent`
      : isSideChat
        ? thread.title
        : formatSubagentDisplayTitle(thread.title);

  return (
    <div
      data-side-chat-pane={threadId}
      data-testid="side-thread-pane"
      tabIndex={paneFocused || thread === null || renderState === "missing" ? -1 : undefined}
      onFocus={(event) => {
        if (event.target === event.currentTarget) setPaneFocused(true);
      }}
      onBlur={(event) => {
        // Switching windows blurs the pane too, but it stays the active element.
        if (event.currentTarget.ownerDocument.activeElement !== event.currentTarget)
          setPaneFocused(false);
      }}
      className="flex h-full min-h-0 flex-col outline-none"
    >
      {isSideChat ? (
        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border pr-1 pl-3">
          <h2 className="min-w-0 flex-1 truncate text-xs font-medium" dir={textDirection(title)}>
            {title}
          </h2>
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost"
                size="xs"
                aria-disabled={!canAddToChat || undefined}
                onClick={addToChat}
              >
                <T>Add to chat</T>
              </Button>
            }
            label={
              canAddToChat
                ? gt`Adds this side chat to the main thread's next message.`
                : gt`Available after the first message.`
            }
            side="bottom"
          />
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={gt`Delete side chat`}
            disabled={!canOperate || shell === null || deleting}
            onClick={() => void deleteSideChat()}
          >
            <Trash2Icon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={gt`Close side chat`}
            onClick={props.onClose}
          >
            <XIcon />
          </Button>
        </div>
      ) : (
        <SubagentPaneHeader
          title={title}
          onBackToSubagents={props.onBackToSubagents}
          onOpenInMainView={thread !== null || !ownChat ? props.onOpenInMainView : undefined}
          onClose={props.onClose}
          leading={
            <ThreadRelationshipIcon
              driver={subagentDriver}
              provider={subagentProvider}
              status={subagentStatus}
            />
          }
          trailing={
            <>
              {onParentEnvironment || environmentLabel === null ? null : (
                <span className="shrink-0 text-2xs text-muted-foreground">
                  <T>
                    on <Var>{environmentLabel}</Var>
                  </T>
                </span>
              )}
              {subagentStatus !== null ? (
                <span className="flex shrink-0 items-center gap-1 text-2xs tabular-nums text-muted-foreground">
                  <span
                    className={
                      subagentRunning
                        ? "text-info"
                        : subagentStatus === "failed"
                          ? "text-destructive"
                          : undefined
                    }
                  >
                    {threadRelationshipStatusLabel(subagentStatus, m)}
                  </span>
                  {showSubagentElapsed && subagentTiming !== null ? (
                    <>
                      <span aria-hidden>·</span>
                      <AgentElapsed
                        environmentId={parentRef.environmentId}
                        agent={subagentTiming}
                        compact
                      />
                    </>
                  ) : null}
                </span>
              ) : null}
              {stopTarget !== null ? (
                <SharedTooltipTrigger
                  render={
                    <Button
                      variant="ghost-muted"
                      size="icon-xs"
                      aria-label={
                        stopTarget.kind === "workflow"
                          ? gt`Stop entire workflow`
                          : gt`Stop subagent`
                      }
                      disabled={stopping}
                      onClick={() => void stopSubagent()}
                    >
                      {stopping ? (
                        <Spinner size="xs" />
                      ) : (
                        <SquareIcon className="size-3 fill-current text-destructive" />
                      )}
                    </Button>
                  }
                  label={
                    stopTarget.kind === "workflow" ? (
                      <T>Stop entire workflow</T>
                    ) : (
                      <T>Stop subagent</T>
                    )
                  }
                  side="bottom"
                />
              ) : null}
            </>
          }
        />
      )}
      {!ownChat && environmentLabel !== null ? (
        <LinkedThread
          viaEnvironmentId={parentRef.environmentId}
          threadRef={threadRef}
          label={environmentLabel}
          parentPanel={parentPanel}
        />
      ) : renderState === "missing" ? (
        <p className="p-3 text-xs text-muted-foreground">
          {isSideChat ? (
            <T>This side chat was deleted.</T>
          ) : (
            <T>This thread is no longer available.</T>
          )}
        </p>
      ) : loadFailure !== null && thread === null ? (
        <p className="p-3 text-xs text-muted-foreground">
          <T>Could not load this thread</T>
        </p>
      ) : (renderState === "loading" || renderState === "failed") &&
        thread === null ? null : poppedOut ? (
        <PoppedOutThreadState threadRef={threadRef} />
      ) : (
        <BackgroundThreadContext value>
          <ComposerHandleContext value={null}>
            <div ref={keepFocusInPane} className="contents">
              <ChatView
                environmentId={environmentId}
                threadId={threadId}
                routeKind="server"
                embedded={parentPanel}
              />
            </div>
          </ComposerHandleContext>
        </BackgroundThreadContext>
      )}
    </div>
  );
}
