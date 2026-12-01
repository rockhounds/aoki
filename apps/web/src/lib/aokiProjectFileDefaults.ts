import {
  AOKI_PROJECT_FILE_NAME,
  type EnvironmentId,
  type ProjectReadFileResult,
  type AokiProjectFile,
} from "@aoki/contracts";
import { parseAokiProjectFile } from "@aoki/shared/aokiProjectFile";
import { executeAtomQuery } from "@aoki/client-runtime/state/runtime";
import { AsyncResult } from "effect/reactivity";

import {
  getProjectFileQueryAtom,
  resolveProjectFileQueryData,
} from "~/components/files/projectFilesQueryState";
import { appAtomRegistry } from "~/rpc/atomRegistry";

function toAokiProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  result: ProjectReadFileResult | null,
): AokiProjectFile | null {
  const data = resolveProjectFileQueryData(
    environmentId,
    workspaceRoot,
    AOKI_PROJECT_FILE_NAME,
    result,
  );
  if (data === null || data.exists === false || data.truncated) return null;
  return parseAokiProjectFile(data.contents);
}

export async function readAokiProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  signal?: AbortSignal,
): Promise<AokiProjectFile | null> {
  const result = await executeAtomQuery(
    appAtomRegistry,
    getProjectFileQueryAtom(environmentId, workspaceRoot, AOKI_PROJECT_FILE_NAME),
    { reportDefect: false, reportFailure: false, signal },
  );
  return toAokiProjectFile(
    environmentId,
    workspaceRoot,
    result._tag === "Success" ? result.value : null,
  );
}

/** The project's aoki.json from an earlier read, or `undefined` when none has loaded yet. */
export function peekAokiProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
): AokiProjectFile | null | undefined {
  const result = appAtomRegistry.get(
    getProjectFileQueryAtom(environmentId, workspaceRoot, AOKI_PROJECT_FILE_NAME),
  );
  return AsyncResult.isSuccess(result)
    ? toAokiProjectFile(environmentId, workspaceRoot, result.value)
    : undefined;
}
