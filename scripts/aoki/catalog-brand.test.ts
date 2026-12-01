// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT
// oxlint-disable effecttsgo/node-builtin-import -- Reads the committed catalogs directly.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import { describe, expect, it } from "vite-plus/test";

type Catalog = Record<string, unknown>;
const upstreamProduct = /T3[ -]Code/;

// A translation names T3 Code only where its English does; locales upstream adds after the
// rebrand arrive with T3 Code throughout and are mapped by hand.
function brandMismatches(english: Catalog, translated: Catalog) {
  return Object.entries(translated).flatMap(([key, value]) => {
    const source = JSON.stringify(english[key] ?? "");
    return upstreamProduct.test(JSON.stringify(value)) &&
      !upstreamProduct.test(source) &&
      source.includes("Aoki")
      ? [key]
      : [];
  });
}

const root = NodeURL.fileURLToPath(new URL("../..", import.meta.url));
const read = (path: string): Catalog =>
  JSON.parse(NodeFS.readFileSync(NodePath.join(root, path), "utf8"));

describe("translated product names", () => {
  it("flags a translation that keeps T3 Code where the English names Aoki", () => {
    expect(
      brandMismatches(
        { renamed: "Start Aoki", kept: "Based on T3 Code", relay: "Aoki uses T3 Connect" },
        {
          renamed: "Uruchom T3 Code",
          kept: "Oparte na T3 Code",
          relay: "Aoki używa T3 Connect",
        },
      ),
    ).toEqual(["renamed"]);
  });

  it.each(["desktop", "mobile", "web"])(
    "%s translations follow the English product name",
    (surface) => {
      const directory = `apps/${surface}/src/i18n/translations`;
      const english = read(`${directory}/en.json`);
      const mismatches = NodeFS.readdirSync(NodePath.join(root, directory))
        .filter((file) => file.endsWith(".json") && file !== "en.json")
        .flatMap((file) =>
          brandMismatches(english, read(`${directory}/${file}`)).map((key) => `${file}: ${key}`),
        );
      expect(mismatches).toEqual([]);
    },
  );
});
