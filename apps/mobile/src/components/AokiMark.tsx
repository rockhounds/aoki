import { AOKI_APP_NAME, AOKI_MARK_PATH, AOKI_MARK_VIEW_BOX } from "@aoki/shared/aokiBrand";
import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function AokiMark(props: {
  readonly size: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg
      accessibilityLabel={AOKI_APP_NAME}
      height={props.size}
      width={props.size}
      viewBox={AOKI_MARK_VIEW_BOX}
    >
      <ThemedPath
        d={AOKI_MARK_PATH}
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillRule="evenodd"
      />
    </Svg>
  );
}
