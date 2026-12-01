import * as Workspace from "@aoki/client-runtime/state/workspace";

import { mSource } from "gt-react-native";
import type { WorkspaceState } from "../../state/workspaceModel";

export type { WorkspaceConnectionStatusPresentation } from "@aoki/client-runtime/state/workspace";

export function workspaceConnectionStatusPresentation(
  state: WorkspaceState,
  resolve = mSource,
  syncingRows = false,
  quietSync = false,
) {
  return Workspace.workspaceConnectionStatusPresentation(state, resolve, syncingRows, quietSync);
}
