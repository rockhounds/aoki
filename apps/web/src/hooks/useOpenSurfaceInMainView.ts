import type { ScopedThreadRef } from "@aoki/contracts/environment";

import { type ThreadSurface, threadSurfaceRef, useRightPanelStore } from "../rightPanelStore";
import { useOpenThreadPage } from "./useOpenThreadPage";

/**
 * Moves a side thread's tab from `panelRef`'s panel to the main screen. The tab closes, without
 * the cleanup Close does, so the way back does not show the thread beside itself.
 */
export function useOpenSurfaceInMainView(panelRef: ScopedThreadRef | null) {
  const openThreadPage = useOpenThreadPage();
  return (surface: ThreadSurface) => {
    if (panelRef === null) return;
    const { environmentId } = panelRef;
    useRightPanelStore.getState().closeSurface(panelRef, surface.id);
    openThreadPage(
      threadSurfaceRef(environmentId, surface),
      surface.linkedLabel === undefined ? undefined : environmentId,
    );
  };
}
