import type { ScopedProjectRef } from "@aoki/contracts/environment";
import { DEFAULT_SERVER_SETTINGS } from "@aoki/contracts/settings";
import type { AokiProjectFile } from "@aoki/contracts/aokiProjectFile";
import { resolveProjectSettings } from "@aoki/shared/projectSettings";

import type { DraftSessionState } from "../composerDraftStore";
import { readProject } from "../state/entities";
import { readEnvironment } from "../state/environments";
import { resolveNewDraftStartFromOrigin } from "./chatThreadActions";
import { peekAokiProjectFile, readAokiProjectFile } from "./aokiProjectFileDefaults";

function readWorkspaceContext(projectRef: ScopedProjectRef) {
  const project = readProject(projectRef);
  const serverConfig = readEnvironment(projectRef.environmentId)?.serverConfig;
  return { project, settings: serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS };
}

async function newThreadWorkspace(projectRef: ScopedProjectRef, signal: AbortSignal) {
  let { project, settings } = readWorkspaceContext(projectRef);
  let projectFile: AokiProjectFile | null = null;
  const workspaceRoot = project?.workspaceRoot;
  if (
    workspaceRoot &&
    resolveProjectSettings(settings, projectRef.projectId, project).settings
      .defaultThreadEnvMode === null
  ) {
    const cached = peekAokiProjectFile(projectRef.environmentId, workspaceRoot);
    if (cached === undefined) {
      // A paired project can appear before its connection summary reports connected.
      projectFile = await readAokiProjectFile(projectRef.environmentId, workspaceRoot, signal);
      ({ project, settings } = readWorkspaceContext(projectRef));
    } else {
      projectFile = cached;
    }
  }
  const projectSettings = resolveProjectSettings(
    settings,
    projectRef.projectId,
    project,
    projectFile,
  );
  const envMode = projectSettings.settings.defaultThreadEnvMode;
  return {
    envMode,
    startFromOrigin: resolveNewDraftStartFromOrigin({
      envMode,
      newWorktreesStartFromOrigin: projectSettings.settings.newWorktreesStartFromOrigin,
    }),
  };
}

/**
 * The workspace for a draft moving to another project or machine: the default a new thread
 * there starts with, unless the user chose one, which carries over.
 */
export async function retargetDraftWorkspace(
  draft: Pick<DraftSessionState, "workspaceExplicit" | "worktreePath">,
  projectRef: ScopedProjectRef,
  signal: AbortSignal,
): Promise<{ envMode?: DraftSessionState["envMode"]; startFromOrigin?: boolean }> {
  return draft.workspaceExplicit || draft.worktreePath !== null
    ? {}
    : newThreadWorkspace(projectRef, signal);
}
