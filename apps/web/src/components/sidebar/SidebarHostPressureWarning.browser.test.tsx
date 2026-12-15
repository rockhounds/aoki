import { CALM_HOST_PRESSURE, EnvironmentId, type HostPressure, ThreadId } from "@aoki/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { SidebarMenu, SidebarProvider } from "../ui/sidebar";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";

type Machine = { readonly environment: { readonly label: string }; hostPressure: HostPressure };
const state = vi.hoisted(() => ({
  configs: new Map<string, Machine>(),
  disconnected: new Set<string>(),
  presentationsAtom: Symbol("presentationsAtom"),
  hostPressureAtom: Symbol("hostPressureAtom"),
}));
vi.mock("../../state/presentation", () => ({
  environmentPresentations: { presentationsAtom: state.presentationsAtom },
  environmentHostPressureAtom: state.hostPressureAtom,
}));
vi.mock("@effect/atom-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@effect/atom-react")>();
  return {
    ...actual,
    useAtomValue: (atom: unknown, ...rest: ReadonlyArray<unknown>) => {
      if (atom === state.presentationsAtom) {
        return new Map(
          [...state.configs.keys()].map((id) => [
            id,
            { connection: { phase: state.disconnected.has(id) ? "offline" : "connected" } },
          ]),
        );
      }
      if (atom === state.hostPressureAtom) {
        return new Map([...state.configs].map(([id, config]) => [id, config.hostPressure]));
      }
      return (actual.useAtomValue as (...args: ReadonlyArray<unknown>) => unknown)(atom, ...rest);
    },
  };
});
vi.mock("../../state/entities", () => ({
  useServerConfigs: () => state.configs,
  useQuietThreadShell: () => null,
}));
vi.mock("../chat/useForceStopThread", () => ({
  useForceStopThread: () => ({
    canForceStop: false,
    stoppingThreadId: null,
    forceStopThread: async () => {},
  }),
}));

function setup(machines: Record<string, Partial<HostPressure>>, disconnected: string[] = []) {
  state.disconnected = new Set(disconnected);
  state.configs = new Map(
    Object.entries(machines).map(([label, pressure]) => [
      EnvironmentId.make(label),
      {
        environment: { label },
        hostPressure: {
          ...CALM_HOST_PRESSURE,
          heaviestAgents: [
            {
              threadId: ThreadId.make(`${label}-thread`),
              agent: "codex",
              memoryBytes: 6_000_000_000,
              cpuCores: 2,
            },
          ],
          ...pressure,
        },
      },
    ]),
  );
}

const warning = (
  <SidebarMenu>
    <SidebarHostPressureWarning />
  </SidebarMenu>
);

describe("SidebarHostPressureWarning", () => {
  it("names the strained machine on the icon and in the details", async () => {
    setup({ cups: { memory: "severe" }, nucbox: {} });
    await using screen = await render(<SidebarProvider>{warning}</SidebarProvider>);
    const trigger = screen.getByRole("button", { name: "cups is low on memory" });
    expect(trigger.element().textContent).toBe("");
    await trigger.click();
    await expect
      .element(page.getByRole("heading", { name: "cups is low on memory" }))
      .toBeVisible();
    await expect.element(page.getByRole("group", { name: "Dismiss notice" })).toBeVisible();
  });

  it("shows free space per machine with the least space first", async () => {
    setup({
      laptop: { disk: "severe", diskFreeBytes: 2 * 1024 ** 3, heaviestAgents: [] },
      desktop: { disk: "severe", diskFreeBytes: 512 * 1024 ** 2, heaviestAgents: [] },
      server: { disk: "severe", diskFreeBytes: null, heaviestAgents: [] },
    });
    await using screen = await render(<SidebarProvider>{warning}</SidebarProvider>);
    screen.container.querySelector<HTMLButtonElement>("[data-host-pressure]")!.click();
    await vi.waitFor(() => {
      expect(
        [...document.querySelectorAll("section")].map((section) => section.textContent),
      ).toEqual(["desktop512 MB left", "laptop2.00 GB left", "server"]);
    });
  });

  it("stays hidden until the problem clears, then shows its return", async () => {
    using _dismissals = { [Symbol.dispose]: () => localStorage.clear() };
    setup({ cups: { cpu: "severe", severeSince: { cpu: 1_000 } } });
    await using screen = await render(<SidebarProvider>{warning}</SidebarProvider>);
    const trigger = screen.getByRole("button", { name: "cups is overloaded" });
    await trigger.click();
    await page.getByRole("button", { name: "Until it clears" }).click();
    await expect.element(trigger).not.toBeInTheDocument();

    setup({ cups: { cpu: "severe", severeSince: { cpu: 90_000 } } });
    // The mocked configs are not reactive, so remount to read the new episode.
    await screen.rerender(<SidebarProvider key="returned">{warning}</SidebarProvider>);
    await expect.element(trigger).toBeVisible();
  });
});
