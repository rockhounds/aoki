import { resolveFilesystemReadAccess } from "@aoki/client-runtime/state/filesystem";
import { isScratchProject } from "@aoki/client-runtime/state/projects";
import type { EnvironmentProject } from "@aoki/client-runtime/state/shell";
import type { ProjectReadFileResult } from "@aoki/contracts/project";
import { DEFAULT_SERVER_SETTINGS } from "@aoki/contracts/settings";
import { AOKI_PROJECT_FILE_NAME } from "@aoki/contracts/aokiProjectFile";
import { resolveNewThreadEnvMode, resolveProjectSettings } from "@aoki/shared/projectSettings";
import { parseAokiProjectFile } from "@aoki/shared/aokiProjectFile";

import { useMessages } from "gt-react-native";

import { useEnvironmentServerConfig } from "../../state/entities";
import { useEnvironmentConnection } from "../../state/presentation";
import { useProjectHasThreads } from "../../state/project-has-threads";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { environmentSession } from "../../state/session";

/**
 * A project's new-task defaults: server settings merged with its aoki.json, from shared atoms. The
 * new-task flow and the home pending-drafts list both read the default workspace mode here, so a
 * draft that never picked one shows what it sends. Without `load`, nothing is requested yet.
 */
export function useNewTaskProjectDefaults(project: EnvironmentProject | null, load = true) {
  const m = useMessages();
  const serverConfig = useEnvironmentServerConfig(project?.environmentId ?? null);
  const isScratch =
    project !== null && isScratchProject(project, serverConfig?.scratchWorkspaceRoot);
  const hasWorkspace = project !== null && project.workspaceRoot !== "";
  const fileAccessSession = useEnvironmentQuery(
    hasWorkspace && load ? environmentSession.sessionStateAtom(project.environmentId) : null,
  );
  const fileEnvironment = useEnvironmentConnection(project?.environmentId ?? null);
  const fileAccess = resolveFilesystemReadAccess(
    {
      isCatalogReady: fileEnvironment.isReady,
      connection: fileEnvironment.connection,
      session: fileAccessSession.data,
      sessionError: fileAccessSession.error,
    },
    m,
  );
  const fileAccessPending = hasWorkspace && fileAccess.isPending;
  const aokiProjectFileQuery = useEnvironmentQuery(
    fileAccess.canReadFiles && hasWorkspace
      ? projectEnvironment.readFile({
          environmentId: project.environmentId,
          input: {
            cwd: project.workspaceRoot,
            relativePath: AOKI_PROJECT_FILE_NAME,
            allowMissing: true,
          },
        })
      : null,
  );
  const aokiProjectFileData = aokiProjectFileQuery.data as ProjectReadFileResult | null;
  const aokiProjectFile =
    aokiProjectFileData === null ||
    aokiProjectFileData.exists === false ||
    aokiProjectFileData.truncated
      ? null
      : parseAokiProjectFile(aokiProjectFileData.contents);
  const projectSettings = resolveProjectSettings(
    serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS,
    project?.id ?? null,
    project,
    aokiProjectFile,
  );
  const projectHasThreads = useProjectHasThreads(project);
  const defaultWorkspaceMode = isScratch
    ? "local"
    : resolveNewThreadEnvMode({
        projectId: project?.id ?? null,
        projectSettings,
        workspaceRoot: project?.workspaceRoot ?? null,
        newProjectsRoot: serverConfig?.newProjectsRoot,
        projectHasThreads,
      });
  // While aoki.json loads, the environment default is provisional; aoki.json may replace it.
  const defaultWorkspaceModeSettled =
    projectSettings.sources.defaultThreadEnvMode !== "environment" ||
    (!aokiProjectFileQuery.isPending && !fileAccessPending);
  const retryFailedProjectFile = () => {
    if (aokiProjectFileQuery.error !== null && !aokiProjectFileQuery.isPending) {
      aokiProjectFileQuery.refresh();
    }
  };
  return {
    serverConfig,
    isScratch,
    projectSettings,
    defaultWorkspaceMode,
    defaultWorkspaceModeSettled,
    retryFailedProjectFile,
  };
}
