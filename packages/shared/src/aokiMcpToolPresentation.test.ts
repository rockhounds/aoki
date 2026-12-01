import { describe, expect, it } from "vite-plus/test";

import {
  AOKI_MCP_TOOL_NAMES,
  resolveAokiMcpSummaryAction,
  resolveAokiMcpToolDefinition,
  resolveAokiMcpToolPresentation,
} from "./aokiMcpToolPresentation.ts";

describe("resolveAokiMcpToolPresentation", () => {
  it("recognizes every Aoki tool across provider prefixes and completion suffixes", () => {
    for (const tool of AOKI_MCP_TOOL_NAMES) {
      const presentation = resolveAokiMcpToolPresentation(tool);
      for (const prefix of [
        "mcp__t3-code__",
        "mcp__t3_code__",
        "mcp__t3code__",
        "T3-code.",
        "t3code.",
        "t3-code-direct.",
        "mcp__t3_code_direct__",
        "t3_code/",
        "t3code:",
        "mcp_t3-code_",
        "T3 Code ",
        "t3-code · ",
        "mcp__aoki__",
        "mcp__aoki-code__",
        "aoki-code-direct.",
        "mcp__aoki_code_direct__",
        "aoki.",
        "Aoki Code ",
      ]) {
        expect(resolveAokiMcpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(
          presentation,
        );
      }
      expect(resolveAokiMcpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();
    }
  });

  it("matches OpenCode 2's per-thread server names, whose thread ids hold underscores", () => {
    expect(
      resolveAokiMcpToolPresentation("t3-code-thread_opencode2-adapter_delegate_task")?.displayName,
    ).toBe("Delegate a child task");
    expect(
      resolveAokiMcpToolPresentation("t3-code-thread_opencode2-adapter_not_a_tool"),
    ).toBeNull();
  });
});

describe("resolveAokiMcpToolDefinition", () => {
  it("labels an action tool call as the action it ran", () => {
    expect(
      resolveAokiMcpToolDefinition("mcp__t3-code__preview_act", { action: "type" })?.labels,
    ).toEqual(resolveAokiMcpToolDefinition("preview_type")?.labels);
    expect(
      resolveAokiMcpToolDefinition("t3_thread_transfer", { action: "fork" })?.displayName,
    ).toBe(resolveAokiMcpToolDefinition("t3_thread_fork")?.displayName);
    expect(resolveAokiMcpToolDefinition("preview_act", { action: "unknown" })?.labels[2]).toBe(
      "Used",
    );
  });
});

describe("resolveAokiMcpSummaryAction", () => {
  it("summarizes an action tool by the action each call ran", () => {
    expect(resolveAokiMcpSummaryAction("mcp__t3-code__t3_queue", { action: "list" })).toBe(
      "queue-list",
    );
    expect(resolveAokiMcpSummaryAction("t3_queue", { action: "edit" })).toBe("queue-edit");
    expect(resolveAokiMcpSummaryAction("t3_thread_transfer", { action: "status" })).toBe(
      "thread-transfers",
    );
    expect(resolveAokiMcpSummaryAction("t3_thread_configure", {})).toBe("thread-configuration");
    expect(resolveAokiMcpSummaryAction("schedule_task", { scheduledTaskId: "task-1" })).toBe(
      "schedule-update",
    );
    expect(resolveAokiMcpSummaryAction("delegate_task", { task: "x" })).toBe("delegate");
  });
});
