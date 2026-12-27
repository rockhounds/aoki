import type { EnvironmentId } from "@aoki/contracts/baseSchemas";
import type { ScopedThreadRef } from "@aoki/contracts/environment";
import { useNavigate } from "@tanstack/react-router";

import { buildLinkedThreadRouteParams, buildThreadRouteParams } from "../threadRoutes";

/** Opens a thread on the main screen, read through `viaEnvironmentId` when one is given. */
export function useOpenThreadPage() {
  const navigate = useNavigate();
  return (threadRef: ScopedThreadRef, viaEnvironmentId?: EnvironmentId) =>
    void (viaEnvironmentId === undefined
      ? navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(threadRef) })
      : navigate({
          to: "/linked/$viaEnvironmentId/$linkedEnvironmentId/$linkedThreadId",
          params: buildLinkedThreadRouteParams(viaEnvironmentId, threadRef),
        }));
}
