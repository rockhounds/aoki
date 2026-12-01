// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT
// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - Offline sync check run from the verify workspace.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

type Catalog = Record<string, unknown>;

const SURFACES = ["web", "mobile", "desktop"] as const;
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/**
 * Keys upstream translates whose English Aoki shares, but which Aoki's catalog leaves in English.
 * A catalog merge or regeneration that drops upstream's translations shows up here.
 */
export function droppedTranslations(
  english: Catalog,
  catalog: Catalog,
  upstreamEnglish: Catalog,
  upstream: Catalog,
): string[] {
  return Object.keys(catalog).filter(
    (key) =>
      same(catalog[key], english[key]) &&
      upstream[key] !== undefined &&
      same(upstreamEnglish[key], english[key]) &&
      !same(upstream[key], upstreamEnglish[key]),
  );
}

function main([root, gitDir, upstreamRev]: string[]) {
  if (!root || !gitDir || !upstreamRev) {
    throw new Error("usage: check-catalog-translations.ts <checkout> <git-dir> <upstream-rev>");
  }
  const atUpstream = (path: string): Catalog | undefined => {
    try {
      return JSON.parse(
        NodeChildProcess.execFileSync(
          "git",
          ["--git-dir", gitDir, "show", `${upstreamRev}:${path}`],
          {
            encoding: "utf8",
            maxBuffer: 64 * 1024 * 1024,
            stdio: ["ignore", "pipe", "ignore"],
          },
        ),
      );
    } catch {
      return undefined;
    }
  };
  let dropped = 0;
  for (const surface of SURFACES) {
    const directory = `apps/${surface}/src/i18n/translations`;
    const englishPath = NodePath.join(root, directory, "en.json");
    const upstreamEnglish = atUpstream(`${directory}/en.json`);
    if (!NodeFS.existsSync(englishPath) || !upstreamEnglish) continue;
    const english: Catalog = JSON.parse(NodeFS.readFileSync(englishPath, "utf8"));
    for (const file of NodeFS.readdirSync(NodePath.join(root, directory))) {
      if (file === "en.json" || !file.endsWith(".json")) continue;
      const upstream = atUpstream(`${directory}/${file}`);
      if (!upstream) continue;
      const catalog: Catalog = JSON.parse(
        NodeFS.readFileSync(NodePath.join(root, directory, file), "utf8"),
      );
      const keys = droppedTranslations(english, catalog, upstreamEnglish, upstream);
      if (keys.length === 0) continue;
      dropped += keys.length;
      console.error(
        `${directory}/${file}: ${keys.length} strings upstream translates are in English`,
      );
    }
  }
  if (dropped > 0) {
    console.error(
      "Take upstream's translation for each of these keys, then regenerate the catalog.",
    );
    process.exit(1);
  }
}

if (import.meta.main) {
  main(process.argv.slice(2));
}
