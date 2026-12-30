// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vite-plus/test";
import {
  droppedTranslations,
  renameTranslation,
  sharedTranslation,
} from "./check-catalog-translations.ts";

describe("renameTranslation", () => {
  it("puts upstream's translation in the names Aoki's English uses", () => {
    expect(
      renameTranslation(
        ["Update T3 Code on ", ["host"], " or run `t3 update`."],
        ["Update Aoki on ", ["host"], " or run `aoki update`."],
        ["Aktualisiere T3-Code auf ", ["host"], " oder führe `t3 update` aus."],
      ),
    ).toEqual(["Aktualisiere Aoki auf ", ["host"], " oder führe `aoki update` aus."]);
  });

  it("keeps the services Aoki keeps", () => {
    expect(
      renameTranslation(
        "T3 Code uses T3 Connect",
        "Aoki uses T3 Connect",
        "T3 Connect wird von T3 Code genutzt",
      ),
    ).toBe("T3 Connect wird von Aoki genutzt");
  });

  it("keeps a service the translation hyphenates when the short name changes", () => {
    expect(
      renameTranslation(
        "Start T3 to finish the T3 Connect link",
        "Start Aoki to finish the T3 Connect link",
        "Starte T3, um die T3-Connect-Verknüpfung abzuschließen",
      ),
    ).toBe("Starte Aoki, um die T3-Connect-Verknüpfung abzuschließen");
  });

  it("matches a sentence whose line breaks moved with the name", () => {
    expect(
      renameTranslation(
        ["Turn it off in T3 Code", " ", { i: 1 }, " to stop."],
        ["Turn it off in Aoki ", { i: 1 }, " to stop."],
        ["Schalte es in T3 Code ", { i: 1 }, " aus."],
      ),
    ).toEqual(["Schalte es in Aoki ", { i: 1 }, " aus."]);
  });

  it("matches a sentence whose article follows the name", () => {
    expect(
      renameTranslation(
        "A t3.json exists in this checkout",
        "An aoki.json exists in this checkout",
        "Hier gibt es eine t3.json",
      ),
    ).toBe("Hier gibt es eine aoki.json");
  });

  it("refuses a sentence that changed in more than names", () => {
    expect(renameTranslation("Open T3 Code", "Open Aoki now", "T3 Code öffnen")).toBeUndefined();
  });
});

describe("droppedTranslations", () => {
  const english = { renamed: "Open Aoki", kept: "Close", own: "Aoki only", done: "Save" };
  const catalog = { renamed: "Open Aoki", kept: "Close", own: "Aoki only", done: "Sichern" };

  it("finds renamed and same-key translations, and leaves what nobody translates", () => {
    expect(
      droppedTranslations(english, catalog, [
        {
          english: { other: "Open T3 Code", kept: "Close", done: "Save" },
          translated: { other: "T3 Code öffnen", kept: "Schließen", done: "Speichern" },
        },
      ]),
    ).toEqual({ renamed: "Aoki öffnen", kept: "Schließen" });
  });

  it("leaves a word a source has in English, whatever another message makes of it", () => {
    expect(
      droppedTranslations({ noun: "Build" }, { noun: "Build" }, [
        {
          english: { noun: "Build", verb: "build" },
          translated: { noun: "Build", verb: "kompilieren" },
        },
      ]),
    ).toEqual({});
  });

  it("prefers the earlier source", () => {
    expect(
      droppedTranslations({ kept: "Close" }, { kept: "Close" }, [
        { english: { kept: "Close" }, translated: { kept: "Zumachen" } },
        { english: { kept: "Close" }, translated: { kept: "Schließen" } },
      ]),
    ).toEqual({ kept: "Zumachen" });
  });
});

describe("sharedTranslation", () => {
  it("keeps what Aoki showed, else takes the first app that translates the message", () => {
    expect(sharedTranslation("Linked", ["Połączono", "Powiązano"], ["Powiązano"])).toBe(
      "Powiązano",
    );
    expect(sharedTranslation("Linked", ["Połączono", "Powiązano"], [])).toBe("Połączono");
    expect(sharedTranslation("Linked", ["Linked", "Powiązano"], ["Linked"])).toBe("Powiązano");
  });

  it("leaves elements to a person, since each app has its own tags", () => {
    const element = (t: string) => [{ t, i: 1, c: "Neu" }];
    expect(sharedTranslation("New", [element("span"), element("Text")], [])).toBeUndefined();
  });
});
