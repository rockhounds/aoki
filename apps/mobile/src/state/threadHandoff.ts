import { useAtomValue } from "@effect/atom-react";
import { offersLinkedEnvironments } from "@aoki/client-runtime/link-request";
import { createThreadHandoffEnvironmentAtoms } from "@aoki/client-runtime/state/peerLinks";
import type { EnvironmentId } from "@aoki/contracts/baseSchemas";

import { connectionAtomRuntime } from "../connection/runtime";
import { environmentServerConfigsAtom } from "./server";

export const threadHandoffEnvironment = createThreadHandoffEnvironmentAtoms(connectionAtomRuntime);

/** Whether `environmentId` offers links and this app may move its threads over one. */
export function useCanMoveThreads(environmentId: EnvironmentId | null): boolean {
  const permitted = useAtomValue(threadHandoffEnvironment.start.permissionAtom(environmentId));
  return useAtomValue(
    environmentServerConfigsAtom,
    (configs) =>
      permitted &&
      offersLinkedEnvironments(environmentId === null ? undefined : configs.get(environmentId)),
  );
}
