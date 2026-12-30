// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- Offline sync check run from the verify workspace.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

type Catalog = Record<string, unknown>;

const SURFACES = ["web", "mobile", "desktop"] as const;
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

// Services Aoki keeps under their own names come first, so `T3` alone never matches inside them.
const PRODUCT_NAME =
  /T3[ -](?:Connect|Chat|Tools|Code)|\bT3\b|\bT3CODE|\bt3code\b|\bt3\b|\bAoki\b|\bAOKI|\baoki\b/g;

// JSX text splits where its lines wrap, so a shorter name moves the breaks between strings.
function sentence(message: unknown): string {
  const parts: unknown[] = [];
  for (const part of Array.isArray(message) ? message : [message]) {
    const previous = parts.at(-1);
    if (typeof part === "string" && typeof previous === "string") parts[parts.length - 1] += part;
    else parts.push(part);
  }
  return JSON.stringify(parts);
}
const anonymous = (message: unknown) =>
  sentence(message)
    .replaceAll(PRODUCT_NAME, "\0")
    .toLowerCase()
    // `a T3 Code` becomes `an Aoki`.
    .replaceAll("an \0", "a \0");

/**
 * Upstream's translation of a message Aoki renamed, in the names Aoki's English uses. Undefined
 * when the two sentences differ in more than names, or one name became two.
 */
export function renameTranslation(
  upstreamEnglish: unknown,
  english: unknown,
  translated: unknown,
): unknown {
  if (anonymous(upstreamEnglish) !== anonymous(english)) return undefined;
  const oldNames = sentence(upstreamEnglish).match(PRODUCT_NAME) ?? [];
  const newNames = sentence(english).match(PRODUCT_NAME) ?? [];
  const renames = new Map<string, string>();
  for (const [index, name] of oldNames.entries()) {
    const renamed = newNames[index]!;
    if ((renames.get(name) ?? renamed) !== renamed) return undefined;
    renames.set(name, renamed);
  }
  return JSON.parse(
    JSON.stringify(translated).replaceAll(PRODUCT_NAME, (name) => {
      // German and others hyphenate the product name: `T3-Code-Server`.
      const spaced = name.replace("-", " ");
      const renamed = renames.get(name) ?? renames.get(spaced);
      return renamed === undefined || renamed === spaced ? name : renamed;
    }),
  );
}

export interface TranslationSource {
  readonly english: Catalog;
  readonly translated: Catalog;
}

/**
 * Translations for the keys a catalog leaves in English, from the same key in any source or, for a
 * message Aoki renamed, from the source's same sentence under the old name. A key that a source has
 * in English stays: another message with the same words, such as the verb "Build", differs in meaning.
 */
export function droppedTranslations(
  english: Catalog,
  catalog: Catalog,
  sources: readonly TranslationSource[],
): Catalog {
  const found: Catalog = {};
  const missing = Object.keys(english).filter((key) => same(catalog[key], english[key]));
  for (const source of sources) {
    const bySentence = new Map<string, string[]>();
    for (const [key, value] of Object.entries(source.english)) {
      const name = anonymous(value);
      bySentence.set(name, [...(bySentence.get(name) ?? []), key]);
    }
    for (const key of missing) {
      if (found[key] !== undefined) continue;
      const candidates =
        key in source.english ? [key] : (bySentence.get(anonymous(english[key])) ?? []);
      for (const candidate of candidates) {
        const translated = source.translated[candidate];
        if (translated === undefined || same(translated, source.english[candidate])) continue;
        const renamed = renameTranslation(source.english[candidate], english[key], translated);
        if (renamed === undefined || same(renamed, english[key])) continue;
        found[key] = renamed;
        break;
      }
    }
  }
  return found;
}

/**
 * The one translation of a message that apps translate differently: what Aoki showed before, else
 * that of the first app, and English only if no app translates it. `texts` are in the order of
 * `SURFACES`. Undefined for a message with elements, whose tags belong to an app.
 */
export function sharedTranslation(
  english: unknown,
  texts: readonly unknown[],
  before: readonly unknown[],
): unknown {
  if (texts.some((text) => JSON.stringify(text).includes('"t":'))) return undefined;
  const translated = texts.filter((text) => !same(text, english));
  return translated.find((text) => before.some((old) => same(old, text))) ?? translated[0];
}

/** Gives every message one translation in all apps, except those listed as different. */
function alignSurfaces(root: string, before: (path: string) => Catalog | undefined) {
  const read = (path: string): Catalog => JSON.parse(NodeFS.readFileSync(path, "utf8"));
  const known = read(NodePath.join(root, "scripts/i18n-differences.json"));
  const directories = SURFACES.map((surface) => `apps/${surface}/src/i18n/translations`);
  const english = directories.map((directory) => read(NodePath.join(root, directory, "en.json")));
  const keys = new Set(english.flatMap((catalog) => Object.keys(catalog)));
  for (const file of NodeFS.readdirSync(NodePath.join(root, directories[0]!))) {
    if (file === "en.json" || !file.endsWith(".json")) continue;
    const language = NodePath.basename(file, ".json");
    const catalogs = directories.map((directory) => read(NodePath.join(root, directory, file)));
    const old = directories.map((directory) => before(`${directory}/${file}`) ?? {});
    const changed = new Set<Catalog>();
    for (const key of keys) {
      const having = catalogs.filter((catalog) => key in catalog);
      const texts = having.map((catalog) => catalog[key]);
      if (texts.every((text) => same(text, texts[0]))) continue;
      if ((known[key] as readonly string[] | undefined)?.includes(language)) continue;
      const source = english.find((catalog) => key in catalog)![key];
      const shared = sharedTranslation(
        source,
        texts,
        old.flatMap((catalog) => (key in catalog ? [catalog[key]] : [])),
      );
      if (shared === undefined) continue;
      for (const catalog of having) {
        if (same(catalog[key], shared)) continue;
        catalog[key] = shared;
        changed.add(catalog);
      }
      console.log(`${key} ${language}: ${JSON.stringify(shared)} in all apps`);
    }
    catalogs.forEach((catalog, index) => {
      if (!changed.has(catalog)) return;
      const path = NodePath.join(root, directories[index]!, file);
      NodeFS.writeFileSync(path, `${JSON.stringify(catalog, null, 2)}\n`);
    });
  }
}

function main(args: string[]) {
  const fill = args.includes("--fill");
  const [root, gitDir, ...revisions] = args.filter((arg) => arg !== "--fill");
  if (!root || !gitDir || revisions.length === 0) {
    throw new Error(
      "usage: check-catalog-translations.ts <checkout> <git-dir> <rev>... [--fill]  (earlier revisions win)",
    );
  }
  const readAt = (rev: string, path: string): Catalog | undefined => {
    try {
      return JSON.parse(
        NodeChildProcess.execFileSync("git", ["--git-dir", gitDir, "show", `${rev}:${path}`], {
          encoding: "utf8",
          maxBuffer: 64 * 1024 * 1024,
          stdio: ["ignore", "pipe", "ignore"],
        }),
      );
    } catch {
      return undefined;
    }
  };
  let dropped = 0;
  for (const surface of SURFACES) {
    const directory = `apps/${surface}/src/i18n/translations`;
    const englishPath = NodePath.join(root, directory, "en.json");
    if (!NodeFS.existsSync(englishPath)) continue;
    const english: Catalog = JSON.parse(NodeFS.readFileSync(englishPath, "utf8"));
    for (const file of NodeFS.readdirSync(NodePath.join(root, directory))) {
      if (file === "en.json" || !file.endsWith(".json")) continue;
      const path = NodePath.join(root, directory, file);
      const catalog: Catalog = JSON.parse(NodeFS.readFileSync(path, "utf8"));
      const sources = revisions.flatMap((rev) => {
        const source = readAt(rev, `${directory}/en.json`);
        const translated = readAt(rev, `${directory}/${file}`);
        return source && translated ? [{ english: source, translated }] : [];
      });
      const translations = droppedTranslations(english, catalog, sources);
      const count = Object.keys(translations).length;
      if (count === 0) continue;
      if (fill) {
        NodeFS.writeFileSync(path, `${JSON.stringify({ ...catalog, ...translations }, null, 2)}\n`);
        console.log(`${directory}/${file}: filled ${count} translations`);
        continue;
      }
      dropped += count;
      console.error(`${directory}/${file}: ${count} strings with a translation are in English`);
    }
  }
  if (fill) alignSurfaces(root, (path) => readAt(revisions[0]!, path));
  if (dropped > 0) {
    console.error("Run this again with --fill, then format the catalogs.");
    process.exit(1);
  }
}

if (import.meta.main) {
  main(process.argv.slice(2));
}
