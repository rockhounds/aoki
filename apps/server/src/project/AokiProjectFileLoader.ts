import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { AOKI_PROJECT_FILE_NAMES, type AokiProjectFile } from "@aoki/contracts";
import { AokiProjectFileFromJson } from "@aoki/shared/aokiProjectFile";

const decodeAokiProjectFileJson = Schema.decodeEffect(AokiProjectFileFromJson);

export class AokiProjectFileLoadError extends Schema.TaggedError<AokiProjectFileLoadError>()(
  "AokiProjectFileLoadError",
  {
    operation: Schema.Literals(["read", "decode"]),
    workspaceRoot: Schema.String,
    filePath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to ${this.operation} project file at ${this.filePath}.`;
  }
}

export class AokiProjectFileLoader extends Context.Service<
  AokiProjectFileLoader,
  {
    /** Never fails; missing/unreadable/invalid files return none, with warnings for invalid files. */
    readonly load: (workspaceRoot: string) => Effect.Effect<Option.Option<AokiProjectFile>>;
  }
>()("aoki/project/AokiProjectFileLoader") {}

const logAokiProjectFileLoadError = (error: AokiProjectFileLoadError) =>
  Effect.logWarning(error).pipe(
    Effect.annotateLogs({
      operation: error.operation,
      workspaceRoot: error.workspaceRoot,
      filePath: error.filePath,
      errorTag: error._tag,
    }),
  );

/** @public */
export const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const load: AokiProjectFileLoader["Service"]["load"] = Effect.fn("AokiProjectFileLoader.load")(
    function* (workspaceRoot) {
      const read = (filePath: string) =>
        fileSystem.readFileString(filePath).pipe(
          Effect.asSome,
          Effect.catchTags({
            PlatformError: (error) =>
              error.reason._tag === "NotFound"
                ? Effect.succeed(Option.none<string>())
                : logAokiProjectFileLoadError(
                    new AokiProjectFileLoadError({
                      operation: "read",
                      workspaceRoot,
                      filePath,
                      cause: error,
                    }),
                  ).pipe(Effect.as(Option.none<string>())),
          }),
        );
      let filePath = path.join(workspaceRoot, AOKI_PROJECT_FILE_NAMES[0]);
      let raw = Option.none<string>();
      for (const name of AOKI_PROJECT_FILE_NAMES) {
        filePath = path.join(workspaceRoot, name);
        raw = yield* read(filePath);
        if (Option.isSome(raw)) break;
      }
      if (Option.isNone(raw)) {
        return Option.none<AokiProjectFile>();
      }
      return yield* decodeAokiProjectFileJson(raw.value).pipe(
        Effect.asSome,
        Effect.catchTags({
          SchemaError: (error) =>
            logAokiProjectFileLoadError(
              new AokiProjectFileLoadError({
                operation: "decode",
                workspaceRoot,
                filePath,
                cause: error,
              }),
            ).pipe(Effect.as(Option.none<AokiProjectFile>())),
        }),
      );
    },
  );

  return AokiProjectFileLoader.of({ load });
});

export const layer = Layer.effect(AokiProjectFileLoader, make);
