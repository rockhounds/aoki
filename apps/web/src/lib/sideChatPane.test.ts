import { scopeThreadRef } from "@aoki/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@aoki/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import {
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  threadSurfaceRef,
  useRightPanelStore,
} from "../rightPanelStore";
import { openSideThread, resolveThreadOpenRoute } from "./sideChatPane";

const environmentId = EnvironmentId.make("environment:test");
const mainRef = scopeThreadRef(environmentId, ThreadId.make("main"));
const sideChatRef = scopeThreadRef(environmentId, ThreadId.make("side-chat"));

it("routes a side chat to its parent with the side chat tab active", () => {
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  const route = resolveThreadOpenRoute(
    sideChatRef,
    { lineage: { sideChat: true, parentThreadId: mainRef.threadId } as never },
    false,
  );

  expect(route).toEqual(mainRef);
  expect(
    selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, mainRef)?.id,
  ).toBe("thread:side-chat");
  expect(
    resolveThreadOpenRoute(
      mainRef,
      { lineage: { sideChat: false, parentThreadId: null } as never },
      false,
    ),
  ).toBe(mainRef);
});

it("opens a side thread beside the thread the click was in, or in its place", () => {
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  const navigated: unknown[] = [];
  const open = (
    input: Pick<Parameters<typeof openSideThread>[0], "threadRef" | "panelRef" | "intent">,
  ) => openSideThread({ ...input, navigate: (ref) => void navigated.push(ref) });
  const surfaces = () =>
    selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, mainRef).surfaces;

  expect(open({ threadRef: sideChatRef, panelRef: mainRef, intent: "primary" })).toBe("panel");
  expect(surfaces().map((surface) => surface.id)).toEqual(["thread:side-chat"]);
  expect(navigated).toEqual([]);

  expect(open({ threadRef: sideChatRef, panelRef: mainRef, intent: "alternate" })).toBe("main");
  expect(navigated).toEqual([sideChatRef]);

  // No panel shows a thread beside itself, or where there is none.
  expect(open({ threadRef: mainRef, panelRef: mainRef, intent: "panel" })).toBe("main");
  expect(open({ threadRef: sideChatRef, panelRef: null, intent: "panel" })).toBe("main");
  expect(navigated).toEqual([sideChatRef, mainRef, sideChatRef]);
  expect(surfaces()).toHaveLength(1);

  // The same thread ids on another environment are other threads, with tabs of their own.
  const elsewhere = EnvironmentId.make("environment:other");
  for (const { threadId } of [sideChatRef, mainRef]) {
    const threadRef = scopeThreadRef(elsewhere, threadId);
    expect(open({ threadRef, panelRef: mainRef, intent: "primary" })).toBe("panel");
  }
  expect(
    surfaces().map(
      (surface) => surface.kind === "thread" && threadSurfaceRef(mainRef.environmentId, surface),
    ),
  ).toEqual([
    sideChatRef,
    scopeThreadRef(elsewhere, sideChatRef.threadId),
    scopeThreadRef(elsewhere, mainRef.threadId),
  ]);
});
