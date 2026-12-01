import type { PullRequestChangeBreakdown } from "@aoki/contracts/pullRequest";
import { summarizeChangedFiles } from "@aoki/shared/changedFileKind";
import type { ProviderFileStats } from "@aoki/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
