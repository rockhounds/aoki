#!/usr/bin/env node

// Android masks a 72dp safe area inside 108dp; full-bleed backgrounds and a separate mark avoid clipping.

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import { AOKI_MARK_PATH, AOKI_MARK_SIZE, AOKI_MARK_VIEW_BOX } from "@aoki/shared/aokiBrand";

import {
  ADAPTIVE_MARK_FRACTION,
  mark,
  PRODUCTION_MARK_COLOR,
  renderBackground,
  renderForeground,
  renderIcon,
} from "./lib/brand-icon-art.ts";

const ADAPTIVE_CANVAS = 432;
const APP_ICON_CANVAS = 1024;
const NOTIFICATION_CANVAS = 96;
const OUTPUT_DIRECTORY = "apps/mobile/assets";
const ANDROID_ACTIVITY_MARK =
  "apps/mobile/modules/aoki-agent-notifications/android/src/main/res/drawable/agent_activity_mark.xml";

const exportMobileIcons = Effect.fn("mobileIcons.export")(function* (androidOnly: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repositoryRoot = path.resolve(import.meta.dirname, "..");
  const adaptiveMark = yield* renderForeground(ADAPTIVE_CANVAS, ADAPTIVE_MARK_FRACTION);
  const outputs = [
    ["android-icon-foreground.png", adaptiveMark],
    [
      "android-icon-foreground-prod.png",
      yield* renderForeground(ADAPTIVE_CANVAS, ADAPTIVE_MARK_FRACTION, PRODUCTION_MARK_COLOR),
    ],
    ["android-icon-mark.png", adaptiveMark],
    ["android-notification-icon.png", yield* renderForeground(NOTIFICATION_CANVAS, 1)],
    [
      "android-icon-background-dev.png",
      yield* renderBackground(repositoryRoot, "dev", ADAPTIVE_CANVAS),
    ],
    [
      "android-icon-background-nightly.png",
      yield* renderBackground(repositoryRoot, "nightly", ADAPTIVE_CANVAS),
    ],
    ...(!androidOnly
      ? ([
          ["app-icon-dev.png", yield* renderIcon(repositoryRoot, "dev", APP_ICON_CANVAS, true)],
          [
            "app-icon-nightly.png",
            yield* renderIcon(repositoryRoot, "nightly", APP_ICON_CANVAS, true),
          ],
          ["app-icon-prod.png", yield* renderIcon(repositoryRoot, "prod", APP_ICON_CANVAS, true)],
          [
            "widget/AokiMark.svg",
            `<svg width="${AOKI_MARK_SIZE}" height="${AOKI_MARK_SIZE}" viewBox="${AOKI_MARK_VIEW_BOX}" xmlns="http://www.w3.org/2000/svg">\n${mark}\n</svg>\n`,
          ],
        ] as const)
      : []),
  ] as const;
  for (const [name, contents] of outputs) {
    yield* fs.writeFile(
      path.join(repositoryRoot, OUTPUT_DIRECTORY, name),
      typeof contents === "string" ? Buffer.from(contents) : contents,
    );
    yield* Console.log(`wrote ${OUTPUT_DIRECTORY}/${name}`);
  }
  yield* fs.writeFileString(
    path.join(repositoryRoot, ANDROID_ACTIVITY_MARK),
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp"
    android:viewportWidth="${AOKI_MARK_SIZE}" android:viewportHeight="${AOKI_MARK_SIZE}">
    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd"
        android:pathData="${AOKI_MARK_PATH}" />
</vector>
`,
  );
  yield* Console.log(`wrote ${ANDROID_ACTIVITY_MARK}`);
});

const command = Command.make(
  "export-mobile-icons",
  {
    androidOnly: Flag.Boolean("android-only").pipe(Flag.withDefault(false)),
  },
  ({ androidOnly }) => exportMobileIcons(androidOnly),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
