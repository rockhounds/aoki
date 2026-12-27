import { linkedThreadFailure } from "@aoki/client-runtime/linked-thread";
import type { EnvironmentId } from "@aoki/contracts/baseSchemas";
import type { ScopedThreadRef } from "@aoki/contracts/environment";
import { T, useGT, useMessages, Var } from "gt-react";
import { EyeIcon, PlugIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import { ComposerHandleContext } from "../../composerHandleContext";
import { SideThreadsOpenContext } from "../../hooks/useSideThreadTrigger";
import { useStableCallback } from "../../hooks/useStableCallback";
import type { SideChatParentPanel } from "../../lib/sideChatPane";
import { useEnvironmentLabel } from "../../state/environments";
import {
  linkedThreadItemSource,
  useConnectLinkedEnvironment,
  useThreadReadThrough,
} from "../../state/linkedThreadView";
import ChatView from "../ChatView";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { BackgroundThreadContext } from "./backgroundThread";
import { ComposerBannerStack, type ComposerBannerStackItem } from "./ComposerBannerStack";
import { ComposerSurface } from "./ComposerSurface";
import {
  ReadOnlyComposerBar,
  ReadOnlyComposerLead,
  ReadOnlyComposerStatus,
} from "./ReadOnlyComposerBar";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { READ_ONLY_TIMELINE } from "./ReadOnlyThreadTimeline";

/** Environments an unasked connect was tried for; a failed one waits for the button after that. */
const autoConnectTried = new Set<string>();

const ignore = () => {};

/**
 * A linked environment's thread in its own chat, loaded through the environment this client is
 * connected to. The client never connects to the linked one, so the chat only reads: what would
 * need that connection is absent, and "Connect to interact" stands where its composer would.
 */
export function LinkedThread(props: {
  /** The environment this client is connected to, which links to the thread's. */
  readonly viaEnvironmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  /** What to call the thread's environment. */
  readonly label: string;
  /** The panel that shows the thread as a tab; absent where it stands alone. */
  readonly parentPanel?: SideChatParentPanel;
  /** What sits above the chat on the main screen; a tab already names the thread. */
  readonly renderHeader?: (title: string) => ReactNode;
  /** Connect once without being asked; what it cannot do alone is left to the button. */
  readonly autoConnect?: boolean;
}) {
  const { viaEnvironmentId, threadRef, label } = props;
  const { environmentId, threadId } = threadRef;
  const gt = useGT();
  const m = useMessages();
  const via = useEnvironmentLabel(viaEnvironmentId) ?? gt`this environment`;
  const thread = useThreadReadThrough(viaEnvironmentId, threadRef);
  const [turnItemSource] = useState(() => linkedThreadItemSource(viaEnvironmentId, environmentId));
  const connection = useConnectLinkedEnvironment(viaEnvironmentId, threadRef, label);
  const connectState = connection.state;
  const connecting = connectState.phase === "connecting";
  const autoConnect = useEffectEvent(() => {
    if (props.autoConnect !== true || autoConnectTried.has(environmentId)) return;
    autoConnectTried.add(environmentId);
    void connection.connect({ unasked: true });
  });
  // oxlint-disable-next-line aoki/no-unreasoned-state-sync -- pairing starts a network exchange with another machine, once when a moved thread opens
  useEffect(() => autoConnect(), []);
  const connect = async () => {
    const outcome = await connection.connect();
    if (outcome.type === "connected") {
      toastManager.add({
        type: "success",
        title: gt`Connected to ${{ label }}`,
        description: gt`This device is paired with it and can use its threads.`,
      });
    }
  };
  const connectNotice: ComposerBannerStackItem | null =
    connectState.phase === "connecting"
      ? {
          id: "connecting",
          variant: "info",
          icon: <Spinner size="sm" />,
          title: gt`Connecting to ${{ label }}…`,
        }
      : connectState.phase === "unreachable"
        ? {
            id: "unreachable",
            variant: "warning",
            icon: <PlugIcon />,
            title: gt`${{ label: connectState.label }} is not reachable from this device`,
            description: gt`Join a network it is on, such as its Tailscale network, and try again. You can keep reading here.`,
          }
        : connectState.phase === "manual"
          ? {
              id: "manual",
              variant: "info",
              icon: <PlugIcon />,
              title: gt`${{ label: connectState.prefill.label }} needs a pairing code`,
              description: gt`Create one on it, then add it to this device as an environment.`,
              actions: (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => connection.addWithCode(connectState.prefill)}
                >
                  <T>Enter code</T>
                </Button>
              ),
            }
          : null;
  const bar = (
    <ReadOnlyComposerBar
      actions={
        <Button size="sm" variant="outline" disabled={connecting} onClick={() => void connect()}>
          <PlugIcon aria-hidden />
          <span className="@max-[320px]/composer-surface:sr-only">
            <T>Connect to interact</T>
          </span>
        </Button>
      }
    >
      <ReadOnlyComposerLead>
        <EyeIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate font-medium text-foreground">
          <T>Read-only</T>
        </span>
      </ReadOnlyComposerLead>
      <ReadOnlyComposerStatus role="status">
        {thread.working
          ? gt`On ${{ label }} via ${{ via }} · Working`
          : gt`On ${{ label }} via ${{ via }}`}
      </ReadOnlyComposerStatus>
    </ReadOnlyComposerBar>
  );
  const failure =
    thread.error === null ? null : linkedThreadFailure(thread.error, { via, label }, m);
  const failureAlert =
    failure === null ? null : (
      <Alert variant={thread.ready ? "warning" : "error"}>
        <AlertTitle>{failure.title}</AlertTitle>
        <AlertDescription>
          {failure.detail} {thread.ready ? <T>Showing what was read before.</T> : null}
        </AlertDescription>
        {failure.retryable ? (
          <AlertAction>
            <Button size="sm" variant="outline" onClick={thread.retry}>
              <T>Try again</T>
            </Button>
          </AlertAction>
        ) : null}
      </Alert>
    );
  const connectBanner = connectNotice ? (
    <ComposerBannerStack items={[connectNotice]} detached />
  ) : null;
  // A file or visual lives on the linked environment, which this client has no way to ask.
  const renderHtmlRender = useStableCallback(() => (
    <p className="chat-content-lane text-xs text-muted-foreground">
      {gt`Open this thread on ${{ label }} to see this visual.`}
    </p>
  ));
  // No ":" so the timeline finds no environment thread behind the key.
  const timelineKey = `linked-${encodeURIComponent(environmentId)}-${encodeURIComponent(threadId)}`;
  return (
    // The attribute is how the embedded chat knows the keyboard is meant for it.
    <div data-side-chat-pane className="flex h-full min-h-0 flex-col">
      {props.renderHeader?.(thread.title || gt`Thread on ${{ label }}`)}
      {thread.ready ? (
        <SideThreadsOpenContext value={false}>
          <BackgroundThreadContext value>
            <ComposerHandleContext value={null}>
              <ChatView
                environmentId={environmentId}
                threadId={threadId}
                routeKind="server"
                embedded={
                  props.parentPanel ?? {
                    hostRef: threadRef,
                    openToolDiff: ignore,
                    runShellCommand: ignore,
                    focusComposer: ignore,
                  }
                }
                readThrough={{
                  notice: (
                    <>
                      {failureAlert}
                      {connectBanner}
                    </>
                  ),
                  bar,
                  timeline: {
                    ...READ_ONLY_TIMELINE,
                    syncing: thread.syncing,
                    stale: failure !== null,
                    ...(failure === null ? {} : { isWorking: false }),
                    routeThreadKey: timelineKey,
                    displayThreadKey: timelineKey,
                    turnItemSource,
                    renderHtmlRender,
                    onImageExpand: ignore,
                    onFileOpen: ignore,
                    onFileDownload: ignore,
                    historyControls: thread.hasEarlier
                      ? {
                          hasMoreHistory: true,
                          loading: thread.history?.loading === true,
                          error: thread.history?.failed
                            ? gt`Could not load earlier turns. Try again.`
                            : null,
                          onLoadEarlier: () => thread.loadEarlier?.(),
                        }
                      : undefined,
                  },
                }}
              />
            </ComposerHandleContext>
          </BackgroundThreadContext>
        </SideThreadsOpenContext>
      ) : (
        // `data-chat-canvas` gives this the side gutters a thread's own chat has.
        <div
          data-chat-canvas
          className="flex min-h-0 flex-1 flex-col [--chat-lane-inset-end:0px] [--chat-lane-inset-start:0px] [--chat-timeline-gutter:0px]"
        >
          <div className="chat-composer-lane min-h-0 flex-1 overflow-y-auto py-3">
            <div className="chat-content-lane">
              {failureAlert ?? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Spinner size="sm" />
                  <T>
                    Reading from <Var>{label}</Var>…
                  </T>
                </div>
              )}
            </div>
          </div>
          <div className="chat-composer-lane flex shrink-0 flex-col gap-1 pt-1.5 pb-4 sm:pt-2 sm:pb-5">
            {connectBanner}
            <ComposerSurface.Shell>
              <ComposerSurface.Host>
                <div className="relative z-10">{bar}</div>
              </ComposerSurface.Host>
            </ComposerSurface.Shell>
          </div>
        </div>
      )}
    </div>
  );
}
