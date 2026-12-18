// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT

import {
  EnvironmentId,
  isOrchestrationV2WorkActive,
  type ScopedThreadRef,
  type ThreadId,
} from "@aoki/contracts";
import { deriveSentThreadWork } from "@aoki/shared/orchestrationV2PendingBackgroundWork";
import { Atom } from "effect/reactivity";
import { mSource, msg, part, plural, type M } from "gt-i18n";

import type { EnvironmentPresentation } from "../connection/presentation.ts";
import { scopeThreadRef } from "../environment/index.ts";
import { parseThreadKey, threadKey } from "./entities.ts";
import type { EnvironmentThreadShell, EnvironmentThreadStructure } from "./models.ts";
import { resolveThreadListStatus, type ThreadListStatus } from "./threadStatus.ts";

export type SentThreadWorkStatus =
  | "approval"
  | "input"
  | "action"
  | "preparing"
  | "working"
  | "waiting"
  | "connecting"
  | "reconnecting"
  | "offline";

export interface ActiveSentThreadWork {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly remote: boolean;
  readonly environmentLabel: string | null;
  readonly title: string;
  readonly status: SentThreadWorkStatus;
}

export interface SentThreadReference {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly remote: boolean;
  readonly environmentLabel: string | null;
  readonly title: string;
  readonly status: ThreadListStatus;
  readonly active: boolean;
  readonly updatedAt: string | null;
}

const ACTIVE_SENT_STATUSES: ReadonlySet<ThreadListStatus> = new Set<SentThreadWorkStatus>([
  "approval",
  "input",
  "action",
  "preparing",
  "working",
  "waiting",
  "connecting",
  "reconnecting",
  "offline",
]);

export const EMPTY_SENT_THREAD_WORK: ReadonlyArray<ActiveSentThreadWork> = Object.freeze([]);
export const EMPTY_SENT_THREAD_REFERENCES: ReadonlyArray<SentThreadReference> = Object.freeze([]);

function isActiveSentThreadStatus(status: ThreadListStatus): status is SentThreadWorkStatus {
  return ACTIVE_SENT_STATUSES.has(status);
}

function sentThreadWorkNeedsAttention(status: SentThreadWorkStatus): boolean {
  return status === "approval" || status === "input" || status === "action";
}

export function sentThreadWorkTitle(
  item: Pick<ActiveSentThreadWork, "title">,
  resolve: M = mSource,
): string {
  const trimmed = item.title.trim();
  return trimmed.length > 0
    ? trimmed
    : resolve(msg({ context: "fallback title of a linked thread" })`Thread`);
}

export function sentThreadWorkStatusLabel(
  status: SentThreadWorkStatus,
  resolve: M = mSource,
): string {
  switch (status) {
    case "approval":
      return resolve(msg({ context: "status of another thread" })`Needs approval`);
    case "input":
      return resolve(msg({ context: "status of another thread" })`Needs input`);
    case "action":
      return resolve(msg({ context: "status of another thread" })`Waiting on you`);
    case "preparing":
      return resolve(msg({ context: "status of another thread" })`Preparing`);
    case "working":
      return resolve(msg({ context: "status of another thread" })`Working`);
    case "waiting":
      return resolve(msg({ context: "status of another thread" })`Waiting`);
    case "connecting":
      return resolve(msg({ context: "status of another thread" })`Connecting`);
    case "reconnecting":
      return resolve(msg({ context: "status of another thread" })`Reconnecting`);
    case "offline":
      return resolve(msg({ context: "status of another thread" })`Offline`);
  }
}

export function sentThreadReferenceStatusLabel(
  status: ThreadListStatus,
  resolve: M = mSource,
): string {
  if (isActiveSentThreadStatus(status)) return sentThreadWorkStatusLabel(status, resolve);
  switch (status) {
    case "failed":
      return resolve(msg({ context: "status of another thread" })`Failed`);
    case "limited":
      return resolve(msg({ context: "status of another thread" })`Usage limit`);
    case "request":
      return resolve(msg({ context: "status of another thread" })`Needs reply`);
    case "ready":
      return resolve(msg({ context: "status of another thread" })`Done`);
  }
}

export function sentThreadWorkSummaryTitle(
  items: ReadonlyArray<ActiveSentThreadWork>,
  resolve: M = mSource,
): string {
  const [only] = items;
  if (items.length === 1 && only !== undefined) {
    return resolve(msg`Sent · ${{ title: sentThreadWorkTitle(only, resolve) }}`);
  }
  const count = items.length;
  return resolve(
    msg`${plural(
      { count },
      {
        one: part`Sent to ${{ count }} thread`,
        other: part`Sent to ${{ count }} threads`,
      },
    )}`,
  );
}

export function sentThreadWorkDetailText(
  item: Pick<ActiveSentThreadWork, "remote" | "environmentLabel" | "status">,
  resolve: M = mSource,
): string {
  const status = sentThreadWorkStatusLabel(item.status, resolve);
  if (item.remote && item.environmentLabel !== null && item.environmentLabel.length > 0) {
    return resolve(msg`on ${{ label: item.environmentLabel }} · ${{ status }}`);
  }
  return status;
}

function sameSentThreadWork(
  previous: ReadonlyArray<ActiveSentThreadWork>,
  next: ReadonlyArray<ActiveSentThreadWork>,
): boolean {
  if (previous.length !== next.length) return false;
  for (let index = 0; index < previous.length; index += 1) {
    const a = previous[index]!;
    const b = next[index]!;
    if (
      a.environmentId !== b.environmentId ||
      a.threadId !== b.threadId ||
      a.remote !== b.remote ||
      a.environmentLabel !== b.environmentLabel ||
      a.title !== b.title ||
      a.status !== b.status
    ) {
      return false;
    }
  }
  return true;
}

function sameSentThreadReferences(
  previous: ReadonlyArray<SentThreadReference>,
  next: ReadonlyArray<SentThreadReference>,
): boolean {
  if (previous.length !== next.length) return false;
  for (let index = 0; index < previous.length; index += 1) {
    const a = previous[index]!;
    const b = next[index]!;
    if (
      a.environmentId !== b.environmentId ||
      a.threadId !== b.threadId ||
      a.remote !== b.remote ||
      a.environmentLabel !== b.environmentLabel ||
      a.title !== b.title ||
      a.status !== b.status ||
      a.active !== b.active ||
      a.updatedAt !== b.updatedAt
    ) {
      return false;
    }
  }
  return true;
}

function ownedSubagentKeys(
  environmentId: EnvironmentId,
  projection: EnvironmentThreadStructure["projection"],
  activeOnly: boolean,
): ReadonlySet<string> {
  const rolledBack = new Set(
    projection.runs.filter((run) => run.status === "rolled_back").map((run) => String(run.id)),
  );
  const keys = new Set<string>();
  for (const item of projection.turnItems) {
    if (item.type !== "subagent") continue;
    if (activeOnly && !isOrchestrationV2WorkActive(item.status)) continue;
    if (item.runId !== null && rolledBack.has(String(item.runId))) continue;
    if (item.childThreadId !== null) keys.add(`${environmentId}:${item.childThreadId}`);
    if (item.remoteChild !== undefined) {
      keys.add(`${item.remoteChild.environmentId}:${item.remoteChild.threadId}`);
    }
  }
  if (!activeOnly) {
    for (const subagent of projection.subagents ?? []) {
      if (subagent.childThreadId !== null) keys.add(`${environmentId}:${subagent.childThreadId}`);
      if (subagent.remoteChild !== undefined) {
        keys.add(`${subagent.remoteChild.environmentId}:${subagent.remoteChild.threadId}`);
      }
    }
  }
  for (const providerThread of projection.providerThreads) {
    for (const task of providerThread.pendingBackgroundTasks ?? []) {
      if (task.kind === "subagent" && task.childThreadId !== undefined) {
        keys.add(`${environmentId}:${task.childThreadId}`);
      }
    }
  }
  return keys;
}

function environmentLabelOf(presentation: EnvironmentPresentation | null): string | null {
  const label =
    presentation?.serverConfig?.environment.label?.trim() ||
    presentation?.entry.target.label.trim() ||
    "";
  return label.length > 0 ? label : null;
}

/**
 * Active threads this thread sent work to via `t3_thread_send`, excluding threads already tracked
 * as active subagents here. Subscribes only to the targets this thread actually messaged.
 */
export function createSentThreadWorkAtom(deps: {
  readonly quietThreadAtom: (ref: ScopedThreadRef) => Atom.Atom<EnvironmentThreadStructure | null>;
  readonly quietThreadShellAtom: (ref: ScopedThreadRef) => Atom.Atom<EnvironmentThreadShell | null>;
  readonly presentationAtom: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<EnvironmentPresentation | null>;
  readonly labelPrefix: string;
}) {
  const family = Atom.family((key: string) => {
    const ref = parseThreadKey(key);
    let previous: ReadonlyArray<ActiveSentThreadWork> = EMPTY_SENT_THREAD_WORK;
    return Atom.make((get) => {
      const projection = get(deps.quietThreadAtom(ref))?.projection;
      if (projection === undefined) {
        previous = EMPTY_SENT_THREAD_WORK;
        return EMPTY_SENT_THREAD_WORK;
      }
      const targets = deriveSentThreadWork(projection.turnItems, {
        runs: projection.runs,
        self: ref,
      });
      if (targets.length === 0) {
        previous = EMPTY_SENT_THREAD_WORK;
        return EMPTY_SENT_THREAD_WORK;
      }
      const owned = ownedSubagentKeys(ref.environmentId, projection, true);
      const active: Array<ActiveSentThreadWork> = [];
      for (const target of targets) {
        const environmentId =
          target.environmentId === null
            ? ref.environmentId
            : EnvironmentId.make(target.environmentId);
        if (owned.has(`${environmentId}:${target.threadId}`)) continue;
        const shell = get(
          deps.quietThreadShellAtom(scopeThreadRef(environmentId, target.threadId)),
        );
        if (shell === null || shell.deletedAt !== null) continue;
        const status = resolveThreadListStatus(shell);
        if (!isActiveSentThreadStatus(status)) continue;
        const remote = environmentId !== ref.environmentId;
        active.push({
          environmentId,
          threadId: target.threadId,
          remote,
          environmentLabel: remote
            ? environmentLabelOf(get(deps.presentationAtom(environmentId)))
            : null,
          title: shell.title.trim(),
          status,
        });
      }
      active.sort(
        (left, right) =>
          Number(sentThreadWorkNeedsAttention(right.status)) -
          Number(sentThreadWorkNeedsAttention(left.status)),
      );
      const next = active.length === 0 ? EMPTY_SENT_THREAD_WORK : active;
      if (sameSentThreadWork(previous, next)) return previous;
      previous = next;
      return next;
    }).pipe(Atom.withLabel(`${deps.labelPrefix}:${key}`));
  });
  return (ref: ScopedThreadRef) => family(threadKey(ref));
}

/**
 * All threads this thread sent work to via `t3_thread_send` (active or finished), excluding any
 * thread already represented as a subagent of this thread, for the Agents / Subagents list.
 */
export function createSentThreadReferencesAtom(deps: {
  readonly quietThreadAtom: (ref: ScopedThreadRef) => Atom.Atom<EnvironmentThreadStructure | null>;
  readonly quietThreadShellAtom: (ref: ScopedThreadRef) => Atom.Atom<EnvironmentThreadShell | null>;
  readonly presentationAtom: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<EnvironmentPresentation | null>;
  readonly labelPrefix: string;
}) {
  const family = Atom.family((key: string) => {
    const ref = parseThreadKey(key);
    let previous: ReadonlyArray<SentThreadReference> = EMPTY_SENT_THREAD_REFERENCES;
    return Atom.make((get) => {
      const projection = get(deps.quietThreadAtom(ref))?.projection;
      if (projection === undefined) {
        previous = EMPTY_SENT_THREAD_REFERENCES;
        return EMPTY_SENT_THREAD_REFERENCES;
      }
      const targets = deriveSentThreadWork(projection.turnItems, {
        runs: projection.runs,
        self: ref,
      });
      if (targets.length === 0) {
        previous = EMPTY_SENT_THREAD_REFERENCES;
        return EMPTY_SENT_THREAD_REFERENCES;
      }
      const owned = ownedSubagentKeys(ref.environmentId, projection, false);
      const refs: Array<SentThreadReference> = [];
      for (const target of targets) {
        const environmentId =
          target.environmentId === null
            ? ref.environmentId
            : EnvironmentId.make(target.environmentId);
        if (owned.has(`${environmentId}:${target.threadId}`)) continue;
        const shell = get(
          deps.quietThreadShellAtom(scopeThreadRef(environmentId, target.threadId)),
        );
        if (shell === null || shell.deletedAt !== null) continue;
        const status = resolveThreadListStatus(shell);
        const remote = environmentId !== ref.environmentId;
        refs.push({
          environmentId,
          threadId: target.threadId,
          remote,
          environmentLabel: remote
            ? environmentLabelOf(get(deps.presentationAtom(environmentId)))
            : null,
          title: shell.title.trim(),
          status,
          active: isActiveSentThreadStatus(status),
          updatedAt: shell.updatedAt ?? null,
        });
      }
      refs.sort((left, right) => Number(right.active) - Number(left.active));
      const next = refs.length === 0 ? EMPTY_SENT_THREAD_REFERENCES : refs;
      if (sameSentThreadReferences(previous, next)) return previous;
      previous = next;
      return next;
    }).pipe(Atom.withLabel(`${deps.labelPrefix}:${key}`));
  });
  return (ref: ScopedThreadRef) => family(threadKey(ref));
}
