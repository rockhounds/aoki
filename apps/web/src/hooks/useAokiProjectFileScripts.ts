import type { EnvironmentId } from "@aoki/contracts/baseSchemas";
import {
  AOKI_PROJECT_FILE_NAME,
  type AokiProjectFile,
  type AokiProjectFileScript,
} from "@aoki/contracts/aokiProjectFile";
import { parseAokiProjectFile } from "@aoki/shared/aokiProjectFile";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";

const NO_SCRIPTS: ReadonlyArray<AokiProjectFileScript> = [];

export interface AokiProjectFileState {
  status: "loading" | "missing" | "invalid" | "valid";
  file: AokiProjectFile | null;
  scripts: ReadonlyArray<AokiProjectFileScript>;
  refresh: () => void;
}

export function useAokiProjectFileState(
  environmentId: EnvironmentId,
  cwd: string | null,
): AokiProjectFileState {
  const query = useProjectFileQuery(environmentId, cwd ?? "", AOKI_PROJECT_FILE_NAME, cwd !== null);
  const contents = query.data && !query.data.truncated ? query.data.contents : null;
  const isPending = query.isPending;
  const refresh = query.refresh;
  if (contents === null) {
    return {
      status: isPending ? "loading" : "missing",
      file: null,
      scripts: NO_SCRIPTS,
      refresh,
    } as const;
  }
  const file = parseAokiProjectFile(contents);
  if (file === null) {
    return { status: "invalid", file: null, scripts: NO_SCRIPTS, refresh } as const;
  }
  return { status: "valid", file, scripts: file.scripts ?? NO_SCRIPTS, refresh } as const;
}
