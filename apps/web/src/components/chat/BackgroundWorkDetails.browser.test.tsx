import "~/index.css";
import { EnvironmentId, NodeId, ThreadId, TurnItemId } from "@aoki/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@aoki/contracts/providerInstance";
import type { CommandOutputView } from "@aoki/client-runtime/state/command-output";
import type { EnvironmentThreadShell } from "@aoki/client-runtime/state/shell";
import { EMPTY_TERMINAL_OUTPUT } from "@aoki/shared/terminalOutput";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
vi.mock(import("./CommandOutputPanel"), () => ({
  useCommandOutputStreaming: () => true,
  CommandOutputPanel: () => <div>Command output stream</div>,
}));
const commandOutput = (text: string) =>
  Atom.make(
    AsyncResult.success<CommandOutputView, never>({
      output: { ...EMPTY_TERMINAL_OUTPUT, text },
      running: true,
    }),
  );
let commandOutputAtom = commandOutput("");
vi.mock(import("../../state/orchestration"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    orchestrationEnvironment: {
      ...actual.orchestrationEnvironment,
      v2: { ...actual.orchestrationEnvironment.v2, commandOutput: () => commandOutputAtom },
    },
  };
});

const childInputs = vi.hoisted(() => ({ value: [] as EnvironmentThreadShell[] }));
vi.mock(import("../../state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  useChildThreadInputs: (() => childInputs.value) as never,
}));

import { render } from "../../../test/render";
import { SideThreadsOpenContext } from "../../hooks/useSideThreadTrigger";
import { backgroundWorkNowItems, sentThreadWorkNowItem } from "./ThreadActivityBanners";
import { ThreadNow } from "./ThreadNow";

it("opens a subagent running in a linked environment from the line", async () => {
  const remoteItemId = TurnItemId.make("subagent-item-1");
  const opened: Array<[ThreadId, EnvironmentId | undefined]> = [];
  await using screen = await render(
    <ThreadNow
      attention={null}
      goal={null}
      work={
        backgroundWorkNowItems({
          environmentId: EnvironmentId.make("mac"),
          threadId: ThreadId.make("parent"),
          locale: undefined,
          tasks: [
            {
              taskId: "remote-task",
              itemId: remoteItemId,
              kind: "subagent",
              description: "Implement Anzen",
            },
          ],
          turnItems: [
            {
              id: remoteItemId,
              threadId: ThreadId.make("parent"),
              runId: null,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: 1,
              status: "running",
              title: "Implement Anzen",
              // The line shows the age, and a long one cuts the title off.
              startedAt: DateTime.nowUnsafe(),
              completedAt: null,
              updatedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
              type: "subagent",
              subagentId: NodeId.make("subagent-1"),
              origin: "app_owned",
              driver: ProviderDriverKind.make("remote"),
              providerInstanceId: ProviderInstanceId.make("remote"),
              childThreadId: null,
              remoteChild: {
                environmentId: EnvironmentId.make("boat"),
                threadId: ThreadId.make("remote-child"),
                label: "Boat",
              },
              prompt: "",
              result: null,
            },
          ],
          stopDisabled: false,
          stopping: false,
          onStop: async () => undefined,
          onOpenThread: (threadId, environmentId) => {
            opened.push([threadId, environmentId]);
          },
        }).background
      }
    />,
  );
  // The line carries the click, so Details waits for a line that cuts its title off.
  await expect
    .element(page.getByRole("button", { name: "Details", exact: true }))
    .not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Open thread", exact: true }).click();
  expect(opened).toEqual([[ThreadId.make("remote-child"), EnvironmentId.make("boat")]]);
});

it("offers Details for a task the line already shows only when the line is cut off", async () => {
  const view = (width: number) => (
    <div style={{ width }}>
      <ThreadNow
        attention={null}
        goal={null}
        work={
          backgroundWorkNowItems({
            environmentId: EnvironmentId.make("test"),
            threadId: ThreadId.make("thread"),
            locale: undefined,
            tasks: [
              {
                taskId: "shell-task",
                itemId: TurnItemId.make("shell-item"),
                kind: "command",
                description: "sleep 600 && echo done",
                command: "sleep 600 && echo done",
                awaited: true,
              },
            ],
            // A running command whose output can stream, as OpenCode reports a background shell.
            turnItems: [
              {
                id: TurnItemId.make("shell-item"),
                threadId: ThreadId.make("thread"),
                runId: null,
                nodeId: null,
                providerThreadId: null,
                providerTurnId: null,
                nativeItemRef: null,
                parentItemId: null,
                ordinal: 1,
                status: "running",
                title: null,
                startedAt: null,
                completedAt: null,
                updatedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
                type: "command_execution",
                input: "sleep 600 && echo done",
              },
            ],
            stopDisabled: false,
            stopping: false,
            onStop: async () => undefined,
            onOpenThread: () => undefined,
          }).background
        }
      />
    </div>
  );
  await using screen = await render(view(600));
  await expect.element(page.getByText("Waiting · sleep 600 && echo done")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Details", exact: true }))
    .not.toBeInTheDocument();

  await screen.rerender(view(160));
  await screen.getByRole("button", { name: "Details", exact: true }).click();
  const details = page.getByRole("region", { name: "Background work" });
  await expect.element(details.getByText("sleep 600 && echo done")).toBeVisible();
  await screen.getByRole("button", { name: "Hide", exact: true }).click();

  // Once the command prints, Details shows its output even when the line fits.
  commandOutputAtom = commandOutput("ready\n");
  await screen.rerender(view(600));
  commandOutputAtom = commandOutput("");
  await screen.rerender(view(601));
  await screen.getByRole("button", { name: "Details", exact: true }).click();
  await expect.element(details.getByText("Waiting")).toBeVisible();
  await expect.element(details.getByText("Command output stream")).toBeVisible();
});

it("keeps the ticking timer out of the alert that says a task waits on you", async () => {
  await using _screen = await render(
    <ThreadNow
      work={null}
      goal={null}
      attention={
        backgroundWorkNowItems({
          environmentId: EnvironmentId.make("test"),
          threadId: ThreadId.make("thread"),
          locale: "en",
          tasks: [
            {
              taskId: "sign-in",
              itemId: TurnItemId.make("sign-in-item"),
              kind: "command",
              description: "Wait for sign-in",
              awaited: true,
              needsUserAction: true,
            },
          ],
          turnItems: [
            {
              id: TurnItemId.make("sign-in-item"),
              threadId: ThreadId.make("thread"),
              runId: null,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: {
                driver: ProviderDriverKind.make("claudeAgent"),
                nativeId: "sign-in",
                strength: "strong",
              },
              parentItemId: null,
              ordinal: 1,
              status: "running",
              title: null,
              startedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
              completedAt: null,
              updatedAt: DateTime.makeUnsafe("2026-11-09T00:00:00Z"),
              type: "command_execution",
              input: "wait-for-sign-in",
            },
          ],
          stopDisabled: false,
          stopping: false,
          onStop: async () => undefined,
          onOpenThread: () => undefined,
        }).userAction
      }
    />,
  );
  await expect
    .element(page.getByRole("alert").getByText("Waiting on you", { exact: false }))
    .toBeVisible();
  const timer = page.getByText(/^\d.*[dhms]$/);
  await expect.element(timer).toBeVisible();
  // Every tick inside an alert is announced again.
  expect(timer.element().closest("[aria-live], [role]")?.getAttribute("role")).not.toBe("alert");
});

it("opens the child thread a waiting subagent wants an answer from", async () => {
  const childThreadId = ThreadId.make("child-thread");
  childInputs.value = [
    {
      id: childThreadId,
      environmentId: EnvironmentId.make("test"),
      title: "Child",
      hasPendingApprovals: false,
      lineage: { sideChat: false },
    } as EnvironmentThreadShell,
  ];
  using _inputs = {
    [Symbol.dispose]: () => {
      childInputs.value = [];
    },
  };
  const opened: Array<[ThreadId, EnvironmentId | undefined]> = [];
  await using screen = await render(
    <ThreadNow
      attention={null}
      goal={null}
      work={
        backgroundWorkNowItems({
          environmentId: EnvironmentId.make("test"),
          locale: undefined,
          threadId: ThreadId.make("thread"),
          tasks: [
            {
              taskId: "local-task",
              kind: "subagent",
              description: "Install latest Aoki on Mac + iPhone",
              childThreadId,
            },
          ],
          turnItems: [],
          stopDisabled: false,
          stopping: false,
          onStop: async () => undefined,
          onOpenThread: (threadId, environmentId) => {
            opened.push([threadId, environmentId]);
          },
        }).background
      }
    />,
  );
  // The child wants an answer in this environment, so the line says which kind.
  await screen.getByRole("button", { name: "Open question", exact: true }).click();
  expect(opened).toEqual([[childThreadId, undefined]]);
});

it("keeps Details for a subagent line that cuts its title off", async () => {
  await using screen = await render(
    <div style={{ width: 200 }}>
      <ThreadNow
        attention={null}
        goal={null}
        work={
          backgroundWorkNowItems({
            environmentId: EnvironmentId.make("test"),
            locale: undefined,
            threadId: ThreadId.make("thread"),
            tasks: [
              {
                taskId: "local-task",
                kind: "subagent",
                description: "Install the latest Aoki build on every Mac and iPhone we have",
                childThreadId: ThreadId.make("child-thread"),
              },
            ],
            turnItems: [],
            stopDisabled: false,
            stopping: false,
            onStop: async () => undefined,
            onOpenThread: () => undefined,
          }).background
        }
      />
    </div>,
  );
  await expect
    .element(page.getByRole("button", { name: "Open thread", exact: true }))
    .toBeVisible();
  await screen.getByRole("button", { name: "Details", exact: true }).click();
  await expect.element(page.getByRole("region", { name: "Background work" })).toBeVisible();
});

it("keeps Details where the line has no click to offer", async () => {
  await using screen = await render(
    <SideThreadsOpenContext value={false}>
      <ThreadNow
        attention={null}
        goal={null}
        work={
          backgroundWorkNowItems({
            environmentId: EnvironmentId.make("test"),
            locale: undefined,
            threadId: ThreadId.make("thread"),
            tasks: [
              {
                taskId: "local-task",
                kind: "subagent",
                description: "Review the diff",
                childThreadId: ThreadId.make("child-thread"),
              },
            ],
            turnItems: [],
            stopDisabled: false,
            stopping: false,
            onStop: async () => undefined,
            onOpenThread: () => undefined,
          }).background
        }
      />
    </SideThreadsOpenContext>,
  );
  // Nothing here can open the child thread, so Details stays the way into the work.
  await expect.element(page.getByRole("button", { name: "Details", exact: true })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Open thread", exact: true }))
    .not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Details", exact: true }).click();
  await expect.element(page.getByRole("region", { name: "Background work" })).toBeVisible();
});

it("opens a remote thread this thread sent work to without offering Stop", async () => {
  const opened: Array<[ThreadId, EnvironmentId | undefined]> = [];
  await using screen = await render(
    <div style={{ width: 600 }}>
      <ThreadNow
        attention={null}
        work={null}
        sent={sentThreadWorkNowItem({
          threadId: ThreadId.make("parent"),
          items: [
            {
              environmentId: EnvironmentId.make("mac"),
              threadId: ThreadId.make("mac-install"),
              remote: true,
              environmentLabel: "MacBook Pro",
              title: "Install latest Aoki on Mac + iPhone",
              status: "working",
            },
          ],
          onOpenThread: (threadId, environmentId) => {
            opened.push([threadId, environmentId]);
          },
        })}
        goal={null}
      />
    </div>,
  );
  await expect.element(page.getByText(/Sent · Install latest Aoki on Mac \+ iPhone/)).toBeVisible();
  await expect.element(page.getByText("on MacBook Pro · Working")).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Stop", exact: true }))
    .not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Details", exact: true }))
    .not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Open thread", exact: true }).click();
  expect(opened).toEqual([[ThreadId.make("mac-install"), EnvironmentId.make("mac")]]);
});

it("lists multiple active sent threads in Details and opens the clicked one", async () => {
  const opened: Array<[ThreadId, EnvironmentId | undefined]> = [];
  await using screen = await render(
    <ThreadNow
      attention={null}
      work={null}
      sent={sentThreadWorkNowItem({
        threadId: ThreadId.make("parent"),
        items: [
          {
            environmentId: EnvironmentId.make("linux"),
            threadId: ThreadId.make("verify"),
            remote: false,
            environmentLabel: null,
            title: "Verify build",
            status: "approval",
          },
          {
            environmentId: EnvironmentId.make("mac"),
            threadId: ThreadId.make("mac-install"),
            remote: true,
            environmentLabel: "MacBook Pro",
            title: "Install latest Aoki",
            status: "working",
          },
        ],
        onOpenThread: (threadId, environmentId) => {
          opened.push([threadId, environmentId]);
        },
      })}
      goal={null}
    />,
  );
  await expect.element(page.getByText(/Sent to 2 threads/)).toBeVisible();
  await screen.getByRole("button", { name: "Details", exact: true }).click();
  const region = page.getByRole("region", { name: "Sent work" });
  await expect.element(region).toBeVisible();
  await expect.element(region.getByText("Open approval")).toBeVisible();
  await region.getByRole("button", { name: /Install latest Aoki/ }).click();
  expect(opened).toEqual([[ThreadId.make("mac-install"), EnvironmentId.make("mac")]]);
});
