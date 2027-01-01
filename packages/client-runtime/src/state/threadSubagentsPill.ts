// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT

import type { ScopedThreadRef } from "@aoki/contracts/environment";
import { deriveWorkflowAgentCounts } from "@aoki/shared/orchestrationV2PendingBackgroundWork";
import * as Atom from "effect/reactivity/Atom";
import { mSource, msg, part, plural, type M } from "gt-i18n";

import { parseThreadKey, threadKey } from "./entities.ts";
import type { createThreadActiveAgentCountAtom } from "./threadFamilies.ts";
import { deriveThreadSubagentsOverview } from "./threadSubagents.ts";
import { resolveActiveThreadRun } from "./threadWorkflows.ts";

export interface SubagentPillSegment {
  readonly label: string;
  readonly accessibilityLabel: string;
}

/**
 * Finished agents of the current turn, or of the last turn while nothing newer has run. Workflows
 * count as their agents and never drop out, so the Agents pill keeps them reachable.
 */
export function countFinishedTurnAgents(
  input: Parameters<typeof deriveThreadSubagentsOverview>[0],
): number {
  const projection = input.projection;
  if (!projection || projection.subagents.length === 0) return 0;
  // Ordinal, not array position: a reordered queue can leave the projection's runs out of order.
  const latestRun = projection.runs.reduce<(typeof projection.runs)[number] | null>(
    (latest, run) =>
      run.startedAt !== null &&
      run.status !== "rolled_back" &&
      (latest === null || run.ordinal > latest.ordinal)
        ? run
        : latest,
    null,
  );
  const turnRunId = resolveActiveThreadRun(projection)?.id ?? latestRun?.id ?? null;
  const workflowAgents = deriveWorkflowAgentCounts(projection.subagents);
  let finished = 0;
  for (const { active, subagent } of deriveThreadSubagentsOverview(input).rows) {
    if (subagent === null) continue;
    const workflow = workflowAgents.get(subagent.id);
    if (workflow !== undefined) finished += workflow.total - (active ? workflow.live : 0);
    else if (!active && subagent.runId === turnRunId) finished += 1;
  }
  return finished;
}

/** A number, so an agent's progress does not render the thread screen again. */
export function createThreadFinishedAgentCountAtom(
  input: Parameters<typeof createThreadActiveAgentCountAtom>[0],
) {
  const family = Atom.family((key: string) => {
    const ref = parseThreadKey(key);
    return Atom.make((get) =>
      countFinishedTurnAgents({
        currentThreadId: ref.threadId,
        projection: get(input.subagentsSourceAtom(ref)),
        shells: get(input.descendantSubagentsAtom(ref)),
        excludedChildIds: get(input.excludedSubagentIdsAtom(ref)),
      }),
    ).pipe(Atom.withLabel(`environment-thread-finished-agents:${key}`));
  });
  const none = Atom.make(0);
  return (ref: ScopedThreadRef | null) => (ref === null ? none : family(threadKey(ref)));
}

/** `live` is the Agents sheet's own count, so the pill, the work row and the sheet agree. */
export function resolveSubagentPillSegment(
  live: number,
  finished: number,
  resolve: M = mSource,
): SubagentPillSegment | null {
  if (live > 0) {
    const total = live + finished;
    return {
      label: `${live}/${total}`,
      accessibilityLabel: resolve(
        msg`${plural(
          { total },
          {
            one: part`${{ live }} of ${{ total }} agent working`,
            other: part`${{ live }} of ${{ total }} agents working`,
          },
        )}`,
      ),
    };
  }
  if (finished === 0) return null;
  return {
    label: resolve(msg`${{ count: finished }} done`),
    accessibilityLabel: resolve(
      msg`${plural(
        { count: finished },
        {
          one: part`${{ count: finished }} agent done`,
          other: part`${{ count: finished }} agents done`,
        },
      )}`,
    ),
  };
}
