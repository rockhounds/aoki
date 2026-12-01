import { AOKI_MARK_PATH, AOKI_MARK_VIEW_BOX } from "@aoki/shared/aokiBrand";
import type { SVGProps } from "react";

export function AokiWordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox={AOKI_MARK_VIEW_BOX} xmlns="http://www.w3.org/2000/svg">
      <path d={AOKI_MARK_PATH} fillRule="evenodd" fill="currentColor" />
    </svg>
  );
}
