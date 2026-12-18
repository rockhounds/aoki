import { scopeThreadRef } from "@aoki/client-runtime/environment";
import type { ThreadStructure } from "@aoki/client-runtime/state/shell";
import type { CommandOutputView } from "@aoki/client-runtime/state/command-output";
import { commandDisplayText } from "@aoki/client-runtime/work-log/command-label";
import {
  sentThreadWorkStatusLabel,
  sentThreadWorkTitle,
  type ActiveSentThreadWork,
} from "@aoki/client-runtime/state/sent-thread-work";
import { formatSubagentDisplayTitle } from "@aoki/client-runtime/state/subagent-display";
import type { EnvironmentId, ThreadId, TurnItemId } from "@aoki/contracts/baseSchemas";
import type { OrchestrationV2PendingBackgroundTask } from "@aoki/contracts/orchestrationV2";
import {
  backgroundWorkHoldsCompletion,
  isPullRequestWatchTask,
} from "@aoki/shared/orchestrationV2PendingBackgroundWork";
import * as DateTime from "effect/DateTime";
import { T, Var, useGT, useMessages } from "gt-react";
import { use, useId, useState, type ComponentProps } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { SideThreadsOpenContext, useSideThreadTrigger } from "../../hooks/useSideThreadTrigger";
import { useChildThreadInputs, useQuietThreadShell } from "../../state/entities";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { InlineButton } from "../ui/button";
import { BackgroundWorkStatus } from "./AgentElapsed";
import { CommandOutputPanel, useCommandOutputStreaming } from "./CommandOutputPanel";
import { ShellCommandBlock } from "./ShellCommandBlock";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { useThreadNowDisclosure } from "./ThreadNow";
import { threadRelationshipStatusLabel } from "./ThreadRelationshipIcon";
import { SubagentTurnItemLink } from "./V2LifecycleRow";
import { WatchedPullRequests } from "./WatchedPullRequests";

interface BackgroundWorkCommonProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask>;
  readonly turnItems: ThreadStructure["turnItems"];
  /** The single task's text as the line shows it; without it, Details is always offered. */
  readonly lineLabel: string | undefined;
}

export interface BackgroundWorkDetailsProps extends BackgroundWorkCommonProps {
  readonly onOpenThread: ComponentProps<typeof SubagentTurnItemLink>["onOpenThread"];
}

/**
 * The turn item behind a background task. The line and the panel resolve it the same way so both
 * describe the same work; a task from a provider names its item, a derived one names its source.
 */
export function backgroundWorkTurnItem(
  task: OrchestrationV2PendingBackgroundTask,
  turnItems: ThreadStructure["turnItems"],
) {
  const itemKey = task.nativeItemId ?? task.taskId;
  return turnItems.findLast((candidate) =>
    task.itemId === undefined
      ? candidate.id === itemKey ||
        candidate.nativeItemRef?.nativeId === itemKey ||
        (task.kind === "subagent" &&
          candidate.type === "subagent" &&
          candidate.subagentId === task.taskId)
      : candidate.id === task.itemId,
  );
}

function buildBackgroundSections(
  tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask>,
  turnItems: ThreadStructure["turnItems"],
  streamsOutput: boolean,
  lineLabel: string | undefined,
  gt: ReturnType<typeof useGT>,
) {
  const kindLabel = (kind: string) => {
    switch (kind) {
      case "subagent":
        return gt({ context: "kind of background work" })`subagent`;
      case "command":
        return gt({ context: "kind of background work" })`command`;
      case "monitor":
        return gt({ context: "kind of background work" })`monitor`;
      case "background_task":
        return gt({ context: "kind of background work" })`background task`;
      default:
        return kind.replaceAll("_", " ");
    }
  };
  return tasks
    .filter((task) => !isPullRequestWatchTask(task))
    .map((task) => {
      const item = backgroundWorkTurnItem(task, turnItems);
      const command = task.command ?? (item?.type === "command_execution" ? item.input : undefined);
      const description = task.description?.trim();
      const describedApart = !!description && description !== command?.trim();
      const title = describedApart
        ? description
        : command
          ? gt({ context: "title of a background shell command" })`Command`
          : kindLabel(task.kind);
      const outputItemId =
        streamsOutput && item?.type === "command_execution" && item.status === "running"
          ? item.id
          : undefined;
      const agent = task.kind === "subagent" && item?.type === "subagent" ? item : undefined;
      const childThreadId =
        task.kind === "subagent" ? (task.childThreadId ?? agent?.childThreadId) : undefined;
      const addsToLine =
        (describedApart && description !== lineLabel) ||
        (!!command && command.trim() !== lineLabel) ||
        !!childThreadId ||
        !!agent;
      return {
        task,
        item,
        command,
        commandAsTitle: !!command && !describedApart,
        title,
        outputItemId,
        childThreadId,
        agent,
        addsToLine,
      };
    });
}

function BackgroundWorkBranchRow({
  isLast,
  children,
}: {
  readonly isLast: boolean;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="relative ps-6">
      {/* One opacity group so the spine and rounded branch never double-darken where they meet. */}
      <span
        aria-hidden
        className="pointer-events-none absolute start-2.5 -top-px bottom-0 w-3 text-muted-foreground opacity-45"
      >
        {isLast ? null : <span className="absolute inset-y-0 start-0 border-s border-current" />}
        <span className="absolute start-0 top-0 h-[calc(50%+1px)] w-full rounded-es-md border-s border-b border-current" />
      </span>
      {children}
    </div>
  );
}

function PendingSubagentRow({
  environmentId,
  childThreadId,
  title,
  action,
  onOpenThread,
}: {
  environmentId: EnvironmentId;
  childThreadId: ThreadId | null | undefined;
  title: string;
  action: React.ReactNode;
  onOpenThread: ComponentProps<typeof SubagentTurnItemLink>["onOpenThread"];
}) {
  const m = useMessages();
  const trigger = useSideThreadTrigger();
  const child = useQuietThreadShell(
    childThreadId ? scopeThreadRef(environmentId, childThreadId) : null,
  )?.source;
  const status = child?.activityRunStatus ?? child?.status ?? null;
  const displayTitle = formatSubagentDisplayTitle(title);
  return (
    <ThreadDetailsControl
      part="backgroundAgent"
      {...(childThreadId
        ? trigger((intent) => {
            onOpenThread(childThreadId, undefined, intent);
          })
        : { render: <div /> })}
    >
      <span
        dir={textDirection(displayTitle)}
        className="min-w-0 flex-1 truncate text-left text-xs font-normal text-muted-foreground transition-colors group-hover/subagent:text-foreground"
      >
        {displayTitle}
      </span>
      {action ?? (
        <span className="shrink-0 text-xs font-normal text-muted-foreground/70">
          {threadRelationshipStatusLabel(status, m)}
        </span>
      )}
    </ThreadDetailsControl>
  );
}

/**
 * Opens a background subagent's thread from the line itself, so the thread is one click away
 * instead of behind Details, and a child waiting on the user says which kind of answer it wants.
 */
export function BackgroundWorkOpenThreadAction(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly target: { readonly threadId: ThreadId; readonly environmentId?: EnvironmentId };
  readonly onOpenThread: ComponentProps<typeof SubagentTurnItemLink>["onOpenThread"];
}) {
  const canOpen = use(SideThreadsOpenContext);
  const trigger = useSideThreadTrigger();
  const requests = useChildThreadInputs(scopeThreadRef(props.environmentId, props.threadId));
  if (!canOpen) return null;
  const { target } = props;
  const request = requests.find(
    (child) =>
      child.environmentId === (target.environmentId ?? props.environmentId) &&
      child.id === target.threadId,
  );
  return (
    <InlineButton
      {...trigger((intent) => {
        props.onOpenThread(target.threadId, target.environmentId, intent);
      })}
    >
      {request ? (
        request.hasPendingApprovals ? (
          <T>Open approval</T>
        ) : (
          <T>Open question</T>
        )
      ) : (
        <T>Open thread</T>
      )}
    </InlineButton>
  );
}

export function BackgroundWorkDetailsTrigger(
  props: BackgroundWorkCommonProps & {
    /** Set where the line carries the click itself, so Details is only for a title it cuts off. */
    readonly onlyWhenCutOff?: boolean;
  },
) {
  const gt = useGT();
  const { open, setOpen, panelId } = useThreadNowDisclosure();
  const canOpenSideThreads = use(SideThreadsOpenContext);
  const streamsOutput = useCommandOutputStreaming(props.environmentId);
  const sections = buildBackgroundSections(
    props.tasks,
    props.turnItems,
    streamsOutput,
    props.lineLabel,
    gt,
  );
  const [only] = props.tasks.length === 1 ? sections : [];
  const [outputSeenFor, setOutputSeenFor] = useState<TurnItemId | null>(null);
  // Only the output says whether a running command has printed anything, so watch it until the
  // first text arrives, then stop. A silent command sends nothing after the first frame.
  const probedItemId =
    !open && only && !only.addsToLine && only.outputItemId !== outputSeenFor
      ? only.outputItemId
      : undefined;
  const probe = useEnvironmentQuery<CommandOutputView, unknown>(
    only && probedItemId
      ? orchestrationEnvironment.v2.commandOutput({
          environmentId: props.environmentId,
          input: {
            threadId: only.task.sourceThreadId ?? only.item?.threadId ?? props.threadId,
            itemId: probedItemId,
          },
        })
      : null,
  );
  if (probedItemId && probe.data && probe.data.output.text.length > 0) {
    setOutputSeenFor(probedItemId);
  }
  // Where side threads cannot be opened, the line carries no click, so Details stays the way in.
  const repeatsLine =
    (props.onlyWhenCutOff === true && canOpenSideThreads) ||
    (!!only && !only.addsToLine && (!only.outputItemId || only.outputItemId !== outputSeenFor));
  return (
    <InlineButton
      aria-expanded={open}
      aria-controls={panelId}
      // Expanding details that only repeat the line is noise, unless the line is cut off or already open.
      className={!open && repeatsLine ? "hidden in-data-text-cut-off:inline-flex" : undefined}
      onClick={() => setOpen(!open)}
    >
      {open ? <T>Hide</T> : <T>Details</T>}
    </InlineButton>
  );
}

function BackgroundWorkDetailsContent(
  props: BackgroundWorkDetailsProps & { readonly panelId: string },
) {
  const gt = useGT();
  const subagentsId = useId();
  const streamsOutput = useCommandOutputStreaming(props.environmentId);
  const parentRef = scopeThreadRef(props.environmentId, props.threadId);
  const requests = useChildThreadInputs(parentRef);
  const watches = props.tasks.filter(isPullRequestWatchTask);
  const sections = buildBackgroundSections(
    props.tasks,
    props.turnItems,
    streamsOutput,
    props.lineLabel,
    gt,
  );
  const agents = sections
    .filter((row) => row.task.kind === "subagent")
    .map((row) => {
      const remote = row.agent?.remoteChild;
      const request = requests.find(
        (child) =>
          child.environmentId === (remote?.environmentId ?? props.environmentId) &&
          child.id === (remote?.threadId ?? row.childThreadId),
      );
      const action = request ? (
        <span className="text-info-foreground group-hover/subagent:underline underline-offset-2">
          {request.hasPendingApprovals ? <T>Open approval</T> : <T>Open question</T>}
        </span>
      ) : null;
      return { ...row, action };
    })
    .sort((a, b) => Number(!!b.action) - Number(!!a.action));
  const other = sections.filter((row) => row.task.kind !== "subagent");
  const showSubagentsHeading = other.length > 0 || watches.length > 0;
  return (
    <div
      id={props.panelId}
      role="region"
      aria-label={gt`Background work`}
      className="grid grid-rows-[1fr] opacity-100 transition-[grid-template-rows,opacity] duration-200 ease-out starting:grid-rows-[0fr] starting:opacity-0 motion-reduce:transition-none"
    >
      <div className="min-h-0 overflow-hidden">
        <div
          aria-keyshortcuts="Space Shift+Space"
          className="relative mb-1.5 max-h-96 overflow-y-auto pe-0.5 [&>section:not(:first-child)]:pt-1"
        >
          {agents.length > 0 ? (
            <section aria-labelledby={subagentsId}>
              <h3
                id={subagentsId}
                className={cn(
                  "flex min-h-5 items-center ps-6 text-xs font-medium text-muted-foreground/75",
                  !showSubagentsHeading && "sr-only",
                )}
              >
                {gt`Subagents`}
              </h3>
              {agents.map(({ task, agent, title, childThreadId, action }, index) => {
                const isLast =
                  index === agents.length - 1 && other.length === 0 && watches.length === 0;
                const row = !agent ? (
                  <PendingSubagentRow
                    environmentId={props.environmentId}
                    childThreadId={childThreadId}
                    title={title}
                    action={action}
                    onOpenThread={props.onOpenThread}
                  />
                ) : (
                  <SubagentTurnItemLink
                    parentRef={parentRef}
                    item={agent}
                    onOpenThread={props.onOpenThread}
                    background={{
                      action,
                      fallbackTitle: title,
                      childThreadId,
                    }}
                  />
                );
                return (
                  <BackgroundWorkBranchRow key={task.taskId} isLast={isLast}>
                    {row}
                  </BackgroundWorkBranchRow>
                );
              })}
            </section>
          ) : null}
          {other.length > 0 ? (
            <section
              aria-label={
                other.every((row) => row.task.kind === "command") ? gt`Commands` : gt`Tasks`
              }
            >
              {other.map(({ task, title, command, commandAsTitle, outputItemId, item }, index) => {
                const isLast = index === other.length - 1 && watches.length === 0;
                const waiting = item?.status === "waiting" || backgroundWorkHoldsCompletion([task]);
                const status = (
                  <BackgroundWorkStatus
                    environmentId={props.environmentId}
                    label={
                      waiting
                        ? gt({ context: "status of background work" })`Waiting`
                        : gt({ context: "status of background work" })`Running`
                    }
                    timing={
                      item?.startedAt
                        ? {
                            status: waiting && item.status === "running" ? "waiting" : item.status,
                            startedAt: DateTime.formatIso(item.startedAt),
                            completedAt: null,
                          }
                        : null
                    }
                  />
                );
                return (
                  <BackgroundWorkBranchRow key={task.taskId} isLast={isLast}>
                    <div className="space-y-1 px-1.5 py-0.5 text-xs">
                      {!commandAsTitle ? (
                        <div className="flex items-baseline gap-2">
                          <span className="font-medium text-muted-foreground wrap-anywhere">
                            {title}
                          </span>
                          {status}
                        </div>
                      ) : null}
                      {command || outputItemId ? (
                        <ShellCommandBlock
                          command={command && commandDisplayText(command)}
                          status={commandAsTitle ? status : null}
                        >
                          {outputItemId ? (
                            <CommandOutputPanel
                              environmentId={props.environmentId}
                              threadId={task.sourceThreadId ?? item?.threadId ?? props.threadId}
                              itemId={outputItemId}
                              resizable={props.tasks.length > 1 ? "compact" : "full"}
                            />
                          ) : null}
                        </ShellCommandBlock>
                      ) : null}
                    </div>
                  </BackgroundWorkBranchRow>
                );
              })}
            </section>
          ) : null}
          {watches.length > 0 ? (
            <div className="ps-6">
              <WatchedPullRequests threadRef={parentRef} tasks={watches} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function BackgroundWorkDetailsPanel(props: BackgroundWorkDetailsProps) {
  const { open, panelId } = useThreadNowDisclosure();
  if (!open) return null;
  return <BackgroundWorkDetailsContent {...props} panelId={panelId} />;
}

export function SentThreadWorkOpenAction(props: {
  readonly item: ActiveSentThreadWork;
  readonly onOpenThread: ComponentProps<typeof SubagentTurnItemLink>["onOpenThread"];
}) {
  const canOpen = use(SideThreadsOpenContext);
  const trigger = useSideThreadTrigger();
  if (!canOpen) return null;
  const { item } = props;
  return (
    <InlineButton
      {...trigger((intent) => {
        props.onOpenThread(item.threadId, item.environmentId, intent);
      })}
    >
      {item.status === "approval" ? (
        <T>Open approval</T>
      ) : item.status === "input" ? (
        <T>Open question</T>
      ) : (
        <T>Open thread</T>
      )}
    </InlineButton>
  );
}

export function SentThreadWorkDetailsTrigger(props: { readonly onlyWhenCutOff?: boolean }) {
  const { open, setOpen, panelId } = useThreadNowDisclosure();
  const canOpenSideThreads = use(SideThreadsOpenContext);
  const hideUntilCutOff = props.onlyWhenCutOff === true && canOpenSideThreads;
  return (
    <InlineButton
      aria-expanded={open}
      aria-controls={panelId}
      className={!open && hideUntilCutOff ? "hidden in-data-text-cut-off:inline-flex" : undefined}
      onClick={() => setOpen(!open)}
    >
      {open ? <T>Hide</T> : <T>Details</T>}
    </InlineButton>
  );
}

export function SentThreadWorkDetailsPanel(props: {
  readonly items: ReadonlyArray<ActiveSentThreadWork>;
  readonly onOpenThread: ComponentProps<typeof SubagentTurnItemLink>["onOpenThread"];
}) {
  const { open, panelId } = useThreadNowDisclosure();
  const gt = useGT();
  const m = useMessages();
  const canOpen = use(SideThreadsOpenContext);
  const trigger = useSideThreadTrigger();
  if (!open) return null;
  return (
    <div
      id={panelId}
      role="region"
      aria-label={gt`Sent work`}
      className="grid grid-rows-[1fr] opacity-100 transition-[grid-template-rows,opacity] duration-200 ease-out starting:grid-rows-[0fr] starting:opacity-0 motion-reduce:transition-none"
    >
      <div className="min-h-0 overflow-hidden">
        <div className="mb-1.5 max-h-96 overflow-y-auto pe-0.5">
          {props.items.map((item, index) => {
            const title = sentThreadWorkTitle(item, m);
            const action =
              item.status === "approval" ? (
                <span className="shrink-0 text-info-foreground group-hover/subagent:underline underline-offset-2">
                  <T>Open approval</T>
                </span>
              ) : item.status === "input" ? (
                <span className="shrink-0 text-info-foreground group-hover/subagent:underline underline-offset-2">
                  <T>Open question</T>
                </span>
              ) : (
                <span className="shrink-0 text-xs font-normal text-muted-foreground/70">
                  {sentThreadWorkStatusLabel(item.status, m)}
                </span>
              );
            return (
              <BackgroundWorkBranchRow
                key={`${item.environmentId}:${item.threadId}`}
                isLast={index === props.items.length - 1}
              >
                <ThreadDetailsControl
                  part="backgroundAgent"
                  {...(canOpen
                    ? trigger((intent) => {
                        props.onOpenThread(item.threadId, item.environmentId, intent);
                      })
                    : { render: <div /> })}
                >
                  <span className="min-w-0 flex-1 truncate text-xs font-normal text-muted-foreground transition-colors group-hover/subagent:text-foreground">
                    {title}
                    {item.remote && item.environmentLabel ? (
                      <span className="ms-1 text-muted-foreground/70">
                        <T>
                          on <Var>{item.environmentLabel}</Var>
                        </T>
                      </span>
                    ) : null}
                  </span>
                  {action}
                </ThreadDetailsControl>
              </BackgroundWorkBranchRow>
            );
          })}
        </div>
      </div>
    </div>
  );
}
