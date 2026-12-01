import {
  threadRuntimeCanArchive,
  type ThreadRuntimeSummary,
} from "@aoki/client-runtime/state/models";

export function threadCanArchive(runtime: ThreadRuntimeSummary | null | undefined): boolean {
  return threadRuntimeCanArchive(runtime);
}
