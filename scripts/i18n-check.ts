#!/usr/bin/env node
// Fails when a committed GT catalog drifts from the source: `gt generate --check` would write a
// different en.json, or a locale catalog's keys differ from en.json. Also fails when two apps translate
// the same message differently and i18n-differences.json does not list it. Needs no GT credentials or
// network.
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const APPS = ["apps/web", "apps/mobile", "apps/desktop"] as const;
const DIFFERENCES = "scripts/i18n-differences.json";

const decodeCatalog = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);
const decodeDifferences = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Array(Schema.String))),
);

// Leaves out what a reader never sees: an element's tag (span on web, Text on mobile) and the order
// of plural branches.
const messageText = (message: unknown) =>
  JSON.stringify(message, (_name, value: unknown) =>
    Predicate.isObject(value) && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([name]) => name !== "t")
            .toSorted(([a], [b]) => (a < b ? -1 : 1)),
        )
      : value,
  );

// A key is a hash of the English message and its context, so equal keys are the same message.
const compareApps = Effect.fn("i18nCompareApps")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const known = yield* decodeDifferences(yield* fs.readFileString(path.join(root, DIFFERENCES)));
  const unused = new Set(
    Object.entries(known).flatMap(([key, languages]) => languages.map((lang) => `${key} ${lang}`)),
  );
  const directory = (app: string) => path.join(root, app, "src/i18n/translations");
  const read = (app: string, file: string) =>
    fs.readFileString(path.join(directory(app), file)).pipe(Effect.flatMap(decodeCatalog));

  const english = Object.assign(
    {},
    ...(yield* Effect.forEach(APPS, (app) => read(app, "en.json"))),
  ) as Record<string, unknown>;
  const problems: Array<string> = [];
  for (const file of yield* fs.readDirectory(directory(APPS[0]))) {
    if (file === "en.json") continue;
    const language = path.basename(file, ".json");
    const catalogs = yield* Effect.forEach(APPS, (app) =>
      read(app, file).pipe(Effect.map((catalog) => ({ app, catalog }))),
    );
    for (const key of Object.keys(english)) {
      const texts = catalogs.flatMap(({ app, catalog }) =>
        key in catalog ? [{ app, text: messageText(catalog[key]) }] : [],
      );
      if (new Set(texts.map(({ text }) => text)).size < 2) continue;
      if (unused.delete(`${key} ${language}`)) continue;
      problems.push(
        [
          `${key} ${language}: ${messageText(english[key])}`,
          ...texts.map(({ app, text }) => `  ${app}: ${text}`),
        ].join("\n"),
      );
    }
  }
  return { problems, unused: [...unused] };
});

export const checkCatalogs = Effect.fn("i18nCheck")(function* (apps: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const root = yield* path.fromFileUrl(new URL("..", import.meta.url));
  let failed = false;
  let drifted = false;

  const check = Effect.fnUntraced(function* (app: string) {
    const cwd = path.join(root, app);
    if (!(yield* fs.exists(path.join(cwd, "node_modules/gt/bin/main.js")))) {
      failed = true;
      yield* Console.error(
        `${app}: GT CLI is missing. Install this app's dependencies before checking catalogs.`,
      );
      return;
    }
    // The gt CLI runs through Node because the `.bin/gt` shim is a shell script Windows cannot spawn.
    const gt = yield* Effect.scoped(
      Effect.gen(function* () {
        const handle = yield* spawner.spawn(
          ChildProcess.make("node", ["node_modules/gt/bin/main.js", "generate", "--check"], {
            cwd,
          }),
        );
        const [output, exitCode] = yield* Effect.all(
          [Stream.mkString(Stream.decodeText(handle.all)), handle.exitCode],
          { concurrency: 2 },
        );
        return { output, exitCode };
      }),
    ).pipe(Effect.result);
    if (gt._tag === "Failure") {
      failed = true;
      yield* Console.error(`${app}: GT check did not complete: ${gt.failure.message}`);
    } else if (gt.success.exitCode !== 0) {
      failed = true;
      drifted = true;
      yield* Console.error(`${app}: catalog check failed\n${gt.success.output}`);
    }
  });
  yield* Effect.forEach(new Set(apps), check, { concurrency: "unbounded", discard: true });

  const { problems, unused } = yield* compareApps(root);
  if (problems.length > 0) {
    failed = true;
    yield* Console.error(
      `The apps translate the same message differently:\n${problems.join("\n")}\n` +
        `Use one translation. If the two places need different words, give the messages different contexts, or list the key and language in ${DIFFERENCES}.`,
    );
  }
  if (unused.length > 0) {
    failed = true;
    yield* Console.error(
      `${DIFFERENCES} lists translations that no longer differ. Remove them:\n${unused.join("\n")}`,
    );
  }

  if (failed) {
    if (drifted) {
      yield* Console.error(
        "\nIf catalogs drifted, run `vp run i18n:generate` in the app and translate any new keys.",
      );
    }
    yield* Effect.sync(() => (process.exitCode = 1));
  } else {
    yield* Console.log(
      `i18n catalogs match the source in ${apps.join(", ")}, and shared messages match across apps.`,
    );
  }
});

const command = Command.make(
  "i18n-check",
  {
    apps: Argument.Literals("app", APPS).pipe(
      Argument.withDescription("Apps to check. Defaults to all of them."),
      Argument.variadic(),
    ),
  },
  ({ apps }) => checkCatalogs(apps.length > 0 ? apps : APPS),
).pipe(
  Command.withDescription("Check that committed GT catalogs match the source and each other."),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
