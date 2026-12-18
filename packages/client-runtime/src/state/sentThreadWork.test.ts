// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT

import { EnvironmentId, ThreadId } from "@aoki/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentPresentation } from "../connection/presentation.ts";
import { scopeThreadRef } from "../environment/index.ts";
import { threadKey } from "./entities.ts";
import type { EnvironmentThreadShell, EnvironmentThreadStructure } from "./models.ts";
import {
  createSentThreadReferencesAtom,
  createSentThreadWorkAtom,
  sentThreadReferenceStatusLabel,
  sentThreadWorkDetailText,
  sentThreadWorkSummaryTitle,
} from "./sentThreadWork.ts";

function makeShell(input: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  title: string;
  status?: "running" | "completed" | "idle";
  hasPendingApprovals?: boolean;
  hasPendingUserInput?: boolean;
  connectionPhase?: EnvironmentThreadShell["connectionPhase"];
  deletedAt?: string | null;
}): EnvironmentThreadShell {
  const status = input.status ?? "running";
  return {
    environmentId: input.environmentId,
    id: input.threadId,
    title: input.title,
    runtime:
      status === "completed"
        ? null
        : {
            status,
            activeRunId: status === "running" ? ("run-1" as never) : null,
            providerInstanceId: "prov" as never,
            providerName: null,
            lastError: null,
            updatedAt: "2026-12-18T00:00:00Z",
          },
    hasPendingApprovals: input.hasPendingApprovals ?? false,
    hasPendingUserInput: input.hasPendingUserInput ?? false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    blockedOnThreadWait: false,
    pendingBackgroundTasks: [],
    connectionPhase: input.connectionPhase,
    remoteWorking: false,
    deletedAt: input.deletedAt ?? null,
    source: { pendingRuntimeRequest: null },
  } as unknown as EnvironmentThreadShell;
}

function makeStructure(input: {
  environmentId: EnvironmentId;
  turnItems: ReadonlyArray<Record<string, unknown>>;
}): EnvironmentThreadStructure {
  return {
    environmentId: input.environmentId,
    projection: {
      runs: [],
      providerThreads: [],
      turnItems: input.turnItems,
    },
  } as unknown as EnvironmentThreadStructure;
}

describe("createSentThreadWorkAtom", () => {
  const localEnv = EnvironmentId.make("linux");
  const macEnv = EnvironmentId.make("mac");
  const parentThreadId = ThreadId.make("parent");
  const parentRef = scopeThreadRef(localEnv, parentThreadId);

  it("tracks active sent threads across environments, skips settled ones and own subagents, and updates reactively", () => {
    const registry = AtomRegistry.make();
    const details = new Map<string, Atom.Writable<EnvironmentThreadStructure | null>>();
    const shells = new Map<string, Atom.Writable<EnvironmentThreadShell | null>>();
    const presentations = new Map<EnvironmentId, Atom.Writable<EnvironmentPresentation | null>>();

    const macInstallId = ThreadId.make("mac-install");
    const ownedChildId = ThreadId.make("owned-child");
    const localHelperId = ThreadId.make("local-helper");

    const macInstallAtom = Atom.make<EnvironmentThreadShell | null>(
      makeShell({
        environmentId: macEnv,
        threadId: macInstallId,
        title: "Install latest Aoki on Mac + iPhone",
        status: "running",
      }),
    );
    const ownedChildAtom = Atom.make<EnvironmentThreadShell | null>(
      makeShell({
        environmentId: localEnv,
        threadId: ownedChildId,
        title: "Owned child",
        status: "running",
      }),
    );
    const localHelperAtom = Atom.make<EnvironmentThreadShell | null>(
      makeShell({
        environmentId: localEnv,
        threadId: localHelperId,
        title: "Verify build",
        status: "running",
        hasPendingApprovals: true,
      }),
    );
    shells.set(threadKey(scopeThreadRef(macEnv, macInstallId)), macInstallAtom);
    shells.set(threadKey(scopeThreadRef(localEnv, ownedChildId)), ownedChildAtom);
    shells.set(threadKey(scopeThreadRef(localEnv, localHelperId)), localHelperAtom);

    presentations.set(
      macEnv,
      Atom.make<EnvironmentPresentation | null>({
        entry: { target: { label: "m16v's MacBook Pro" } },
        serverConfig: null,
      } as unknown as EnvironmentPresentation),
    );

    details.set(
      threadKey(parentRef),
      Atom.make<EnvironmentThreadStructure | null>(
        makeStructure({
          environmentId: localEnv,
          turnItems: [
            {
              id: "send-1",
              type: "dynamic_tool",
              status: "completed",
              runId: null,
              title: null,
              toolName: "mcp__t3-code__t3_thread_send",
              input: { environmentId: macEnv, threadId: macInstallId, message: "build" },
            },
            {
              id: "send-2",
              type: "dynamic_tool",
              status: "completed",
              runId: null,
              title: null,
              toolName: "t3_thread_send",
              input: { threadId: ownedChildId, message: "follow up" },
            },
            {
              id: "sub-owned",
              type: "subagent",
              status: "completed",
              runId: null,
              title: "Owned child",
              childThreadId: ownedChildId,
            },
            {
              id: "send-3",
              type: "dynamic_tool",
              status: "completed",
              runId: null,
              title: null,
              toolName: "t3_thread_send",
              input: { threadId: localHelperId, message: "check" },
            },
          ],
        }),
      ),
    );

    const sentWorkAtom = createSentThreadWorkAtom({
      quietThreadAtom: (ref) => details.get(threadKey(ref)) ?? Atom.make(null),
      quietThreadShellAtom: (ref) => shells.get(threadKey(ref)) ?? Atom.make(null),
      presentationAtom: (envId) => presentations.get(envId) ?? Atom.make(null),
      labelPrefix: "test-sent-work",
    });

    const atom = sentWorkAtom(parentRef);
    const initial = registry.get(atom);
    // Attention-needing item sorts first; the own subagent is excluded.
    expect(initial).toEqual([
      {
        environmentId: localEnv,
        threadId: localHelperId,
        remote: false,
        environmentLabel: null,
        title: "Verify build",
        status: "approval",
      },
      {
        environmentId: macEnv,
        threadId: macInstallId,
        remote: true,
        environmentLabel: "m16v's MacBook Pro",
        title: "Install latest Aoki on Mac + iPhone",
        status: "working",
      },
    ]);
    expect(sentThreadWorkSummaryTitle(initial)).toBe("Sent to 2 threads");
    expect(sentThreadWorkDetailText(initial[1]!)).toBe("on m16v's MacBook Pro · Working");

    // Once the local helper finishes, only the Mac thread remains.
    registry.set(
      localHelperAtom,
      makeShell({
        environmentId: localEnv,
        threadId: localHelperId,
        title: "Verify build",
        status: "completed",
      }),
    );
    const remaining = registry.get(atom);
    expect(remaining).toEqual([
      {
        environmentId: macEnv,
        threadId: macInstallId,
        remote: true,
        environmentLabel: "m16v's MacBook Pro",
        title: "Install latest Aoki on Mac + iPhone",
        status: "working",
      },
    ]);
    expect(sentThreadWorkSummaryTitle(remaining)).toBe(
      "Sent · Install latest Aoki on Mac + iPhone",
    );

    // Once the Mac thread finishes too, nothing remains in active work, while references keep it.
    const sentRefsAtom = createSentThreadReferencesAtom({
      quietThreadAtom: (ref) => details.get(threadKey(ref)) ?? Atom.make(null),
      quietThreadShellAtom: (ref) => shells.get(threadKey(ref)) ?? Atom.make(null),
      presentationAtom: (envId) => presentations.get(envId) ?? Atom.make(null),
      labelPrefix: "test-sent-refs",
    });
    registry.set(
      macInstallAtom,
      makeShell({
        environmentId: macEnv,
        threadId: macInstallId,
        title: "Install latest Aoki on Mac + iPhone",
        status: "completed",
      }),
    );
    expect(registry.get(atom)).toEqual([]);
    const refs = registry.get(sentRefsAtom(parentRef));
    expect(refs).toEqual([
      {
        environmentId: localEnv,
        threadId: localHelperId,
        remote: false,
        environmentLabel: null,
        title: "Verify build",
        status: "ready",
        active: false,
        updatedAt: null,
      },
      {
        environmentId: macEnv,
        threadId: macInstallId,
        remote: true,
        environmentLabel: "m16v's MacBook Pro",
        title: "Install latest Aoki on Mac + iPhone",
        status: "ready",
        active: false,
        updatedAt: null,
      },
    ]);
    expect(sentThreadReferenceStatusLabel("ready")).toBe("Done");
  });
});
