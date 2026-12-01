import {
  AOKI_MCP_TOOL_NAMES,
  resolveAokiMcpToolDefinition,
} from "@aoki/shared/aokiMcpToolPresentation";
import { describe, expect, it } from "vite-plus/test";

import { aokiToolSentence } from "./aokiToolSentences.ts";

describe("aokiToolSentence", () => {
  it("finds the translated sentence for every label that names Aoki", () => {
    const labels = [...AOKI_MCP_TOOL_NAMES]
      .map((tool) => resolveAokiMcpToolDefinition(tool)?.labels ?? [])
      .filter((label) => label.join(" ").includes("Aoki"));
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.filter((label) => aokiToolSentence(label) === undefined)).toEqual([]);
  });
});
