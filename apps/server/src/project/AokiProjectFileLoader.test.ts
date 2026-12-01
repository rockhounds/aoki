import * as NodeServices from "@effect/platform-node/NodeServices";
import { it, describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as AokiProjectFileLoader from "./AokiProjectFileLoader.ts";

const layerTest = Layer.empty.pipe(
  Layer.provideMerge(AokiProjectFileLoader.layer),
  Layer.provideMerge(NodeServices.layer),
);

const makeTempDir = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  return yield* fileSystem.makeTempDirectoryScoped({
    prefix: "aoki-project-file-",
  });
});

const writeProjectFile = Effect.fn("writeProjectFile")(function* (
  cwd: string,
  contents: string,
  name = "aoki.json",
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fileSystem.writeFileString(path.join(cwd, name), contents).pipe(Effect.orDie);
});

it.layer(layerTest)("AokiProjectFileLoader", (it) => {
  describe("load", () => {
    it.effect("returns none for malformed JSON without failing", () =>
      Effect.gen(function* () {
        const loader = yield* AokiProjectFileLoader.AokiProjectFileLoader;
        const cwd = yield* makeTempDir;
        yield* writeProjectFile(cwd, "{ not json");

        const loaded = yield* loader.load(cwd);

        expect(Option.isNone(loaded)).toBe(true);
      }),
    );

    it.effect("falls back to a legacy t3.json and prefers aoki.json", () =>
      Effect.gen(function* () {
        const loader = yield* AokiProjectFileLoader.AokiProjectFileLoader;
        const cwd = yield* makeTempDir;
        yield* writeProjectFile(cwd, '{ "iconPath": "legacy.svg" }', "t3.json");

        expect(Option.getOrNull(yield* loader.load(cwd))?.iconPath).toBe("legacy.svg");

        yield* writeProjectFile(cwd, '{ "iconPath": "current.svg" }');

        expect(Option.getOrNull(yield* loader.load(cwd))?.iconPath).toBe("current.svg");
      }),
    );
  });
});
