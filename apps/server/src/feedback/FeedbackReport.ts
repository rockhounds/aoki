import { AgentFeedbackKind, AgentFeedbackTrace } from "@aoki/contracts/agentFeedback";
import { resolveAokiMcpToolId } from "@aoki/shared/aokiMcpToolPresentation";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

// Code points, as the scrubber caps them, so a valid input stays a valid report after redaction.
const FeedbackText = Schema.String.check(Schema.isMaxCodePoints(300));

/** Turns the outline of a requested report covers at least. */
export const FEEDBACK_TRACE_TURNS = 5;

const reportFields = {
  kind: AgentFeedbackKind,
  subject: Schema.String.annotate({ description: "Aoki tool name, `aoki` command, or `general`." }),
  expected: FeedbackText,
  actual: FeedbackText,
  workaround: FeedbackText.annotate({ description: "What you did instead, or empty." }),
  // Annotate before the default: an annotation after it never reaches the JSON schema.
  userRequested: Schema.Boolean.annotate({ description: "The user asked for this report." }).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false)),
  ),
};

export const FeedbackInput = Schema.Struct({
  ...reportFields,
  turns: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
    .annotate({
      description: "How many recent turns, counting this one, the problem spans.",
    })
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
});

export const FeedbackTrace = AgentFeedbackTrace;
export type FeedbackTrace = AgentFeedbackTrace;

const storedFields = {
  id: Schema.String,
  threadId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  source: Schema.Literals(["mcp", "cli"]),
  sent: Schema.Boolean,
};

export const FeedbackReport = Schema.Struct({
  ...reportFields,
  ...storedFields,
  trace: Schema.NullOr(FeedbackTrace),
});

export const automaticFeedbackNote = (sent: boolean) =>
  sent
    ? "Queued metadata for delivery, including kind and subject. The report text (expected, actual, workaround), threadId, id and createdAt stayed local. No conversation was sent."
    : "Saved locally. Nothing was sent.";

/** The local report and delivery status for automatic feedback. */
export const FeedbackSubmitResult = Schema.Struct({
  ...reportFields,
  ...storedFields,
  note: Schema.optionalKey(Schema.String),
  trace: Schema.NullOr(FeedbackTrace.mapFields(Struct.omit(["entries"]))),
});

export const FEEDBACK_AWAITING_APPROVAL_NOTE =
  "The user sees this report in a card and chooses there whether to send it and whether to include the conversation. Nothing is sent until they do, and you will not learn their choice. Do not wait for it or send it another way. Call again only if the user asks to change it; that shows a new card.";

/** Telemetry can resume before the user answers, so this does not promise either outcome. */
export const FEEDBACK_AWAITING_APPROVAL_TELEMETRY_OFF_NOTE = `${FEEDBACK_AWAITING_APPROVAL_NOTE} Telemetry is off or paused right now. If it still is when they choose Send, the report stays on this machine and does not reach the Aoki team.`;

/** What `t3_feedback` answers for a requested report: shown to the user, not yet sent. */
export const FeedbackAwaitingApproval = Schema.Struct({
  status: Schema.Literal("awaiting_approval"),
  note: Schema.String,
});
export type FeedbackAwaitingApproval = typeof FeedbackAwaitingApproval.Type;

export const FEEDBACK_OFF_MESSAGE =
  "Agent feedback is off. Set AOKI_TELEMETRY_HOST where the server runs, turn it on in Aoki under Settings > Maintenance, then try again.";

export class FeedbackOffError extends Schema.TaggedError<FeedbackOffError>()(
  "FeedbackOffError",
  {},
) {
  override get message() {
    return FEEDBACK_OFF_MESSAGE;
  }
}

export type FeedbackSource = "mcp" | "cli";

// Requested reports count when their card is shown, unprompted ones when stored.
export const MAX_REPORTS_PER_TURN = 3;
// Reports from no turn, such as `t3 feedback`, have no turn to count in.
export const MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR = 10;

// One machine sends a problem (a subject and the failed call it follows) once in this long, so a
// day's reports of a problem count machines. Repeats are kept here and not sent.
export const REPEAT_REPORT_WINDOW_HOURS = 24;

// Storing a report deletes those older than this. Must stay above the windows the limits read.
export const REPORT_RETENTION_DAYS = 90;

export class FeedbackLimitError extends Schema.TaggedError<FeedbackLimitError>()(
  "FeedbackLimitError",
  { scope: Schema.Literals(["turn", "hour", "cards"]) },
) {
  override get message() {
    switch (this.scope) {
      case "turn":
        return `This turn already sent ${MAX_REPORTS_PER_TURN} agent feedback reports; nothing was sent.`;
      case "cards":
        return `This turn already showed the user ${MAX_REPORTS_PER_TURN} agent feedback reports to approve; nothing was shown.`;
      case "hour":
        return `This machine already sent ${MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR} agent feedback reports outside a turn in the last hour; nothing was sent.`;
    }
  }
}

export class FeedbackNotRequestedError extends Schema.TaggedError<FeedbackNotRequestedError>()(
  "FeedbackNotRequestedError",
  { source: Schema.Literals(["mcp", "cli"]) },
) {
  override get message() {
    return this.source === "cli"
      ? "Agent feedback is set to When I ask: ask your agent in a thread to send it, so you can approve what is sent."
      : "Agent feedback is set to When I ask: send a report only when the user asks for one.";
  }
}

export class FeedbackStorageError extends Schema.TaggedError<FeedbackStorageError>()(
  "FeedbackStorageError",
  { cause: Schema.Defect() },
) {
  override get message() {
    return "Could not save agent feedback.";
  }
}

/** The MCP client label `t3 feedback` signs in with, so its reports count as `cli`. */
export const FEEDBACK_CLI_CLIENT_LABEL = "t3 feedback cli";

/** Listed `aoki` command paths a report may name. */
const T3_CLI_COMMANDS: ReadonlyArray<string> = [
  "aoki",
  "aoki help",
  "aoki serve",
  "aoki app",
  "aoki pair",
  "aoki auth",
  "aoki auth connect-device",
  "aoki auth connect-device approve",
  "aoki auth connect-device list",
  "aoki auth connect-device revoke",
  "aoki auth pairing",
  "aoki auth pairing create",
  "aoki auth pairing list",
  "aoki auth pairing revoke",
  "aoki auth session",
  "aoki auth session issue",
  "aoki auth session list",
  "aoki auth session revoke",
  "aoki environment",
  "aoki environment name",
  "aoki environment link",
  "aoki environment list",
  "aoki environment unlink",
  "aoki mcp",
  "aoki mcp url",
  "aoki browser",
  "aoki browser open",
  "aoki browser setup",
  "aoki project",
  "aoki project add",
  "aoki project remove",
  "aoki project rename",
  "aoki thread",
  "aoki thread list",
  "aoki thread start",
  "aoki thread send",
  "aoki thread show",
  "aoki thread configure",
  "aoki thread settle",
  "aoki thread unsettle",
  "aoki usage",
  "aoki usage limits",
  "aoki usage tokens",
  "aoki usage cost",
  "aoki feedback",
  "aoki feedback list",
  "aoki workflow",
  "aoki workflow start",
  "aoki workflow list",
  "aoki workflow show",
  "aoki workflow resume",
  "aoki workflow cancel",
  "aoki workflow signal",
  "aoki workflow withdraw",
  "aoki workflow questions",
  "aoki workflow hooks",
  "aoki workflow store",
  "aoki workflow store list",
  "aoki workflow store set",
  "aoki workflow store delete",
  "aoki up",
  "aoki status",
  "aoki service",
  "aoki service install",
  "aoki service restart",
  "aoki service uninstall",
  "aoki service status",
  "aoki service protect",
  "aoki update",
  "aoki install",
  "aoki uninstall",
  "aoki theme",
  "aoki theme set",
  "aoki theme clear",
  "aoki theme show",
  "aoki trace",
  "aoki trace summary",
  "aoki doctor",
  "aoki policy",
  "aoki policy show",
  "aoki policy check",
  "aoki policy templates",
  "aoki policy settings",
  "aoki policy sign",
  "aoki triage",
  "aoki connect",
  "aoki connect link",
  "aoki connect login",
  "aoki connect logout",
  "aoki connect publish",
  "aoki connect request",
  "aoki connect request status",
  "aoki connect request cancel",
  "aoki connect status",
  "aoki connect unlink",
];

export type FeedbackInput = typeof FeedbackInput.Type;
export type FeedbackReport = typeof FeedbackReport.Type;

// The shared resolver knows the presented tools; the prefix covers the rest, such as these.
// Codex also registers `t3-code-direct` for T3 tools it keeps out of Code Mode.
const T3_PREFIX = /^(?:mcp[-_]{1,2})?t3[-_]?code(?:[-_]direct)?(?:_{1,2}|[.:/])/iu;

/** The bare name of a registered T3 tool however a provider prefixed it, else undefined. */
export const resolveAokiToolName = (name: string, toolNames: ReadonlyArray<string>) => {
  const tool = resolveAokiMcpToolId(name) ?? name.replace(T3_PREFIX, "");
  if (toolNames.includes(tool)) return tool;
  // OpenCode 2 prefixes tools with `t3-code-<thread>_`, underscores and all: the longest name wins.
  if (!/^t3-code-/iu.test(name)) return undefined;
  return toolNames
    .filter((candidate) => name.endsWith(`_${candidate}`))
    .toSorted((a, b) => b.length - a.length)[0];
};

/**
 * The stored subject: a T3 tool, a `aoki` command, or `general` for anything else. An agent names
 * what it had trouble with, such as a bundled CLI; refusing that loses the report, and storing it
 * would send its free text.
 */
export const resolveFeedbackSubject = (value: string, toolNames: ReadonlyArray<string>) => {
  const subject = value.trim();
  if (T3_CLI_COMMANDS.includes(subject)) return subject;
  return resolveAokiToolName(subject, toolNames) ?? "general";
};
