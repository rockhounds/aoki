// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vite-plus/test";
import {
  AOKI_APP_NAME,
  AOKI_BUNDLE_ID,
  AOKI_CLI_NAME,
  AOKI_GITHUB_REPO,
  AOKI_HOME_DIR_NAME,
  AOKI_HOME_ENV_VAR,
  AOKI_NPM_PACKAGE,
  AOKI_PROJECT_FILE,
  AOKI_URL_SCHEME,
} from "./aokiBrand.ts";

describe("aokiBrand", () => {
  it("exports canonical Aoki identity constants", () => {
    expect(AOKI_APP_NAME).toBe("Aoki");
    expect(AOKI_CLI_NAME).toBe("aoki");
    expect(AOKI_NPM_PACKAGE).toBe("@rockhounds/aoki");
    expect(AOKI_HOME_DIR_NAME).toBe(".aoki");
    expect(AOKI_HOME_ENV_VAR).toBe("AOKI_HOME");
    expect(AOKI_PROJECT_FILE).toBe("aoki.json");
    expect(AOKI_URL_SCHEME).toBe("aoki");
    expect(AOKI_BUNDLE_ID).toBe("io.github.rockhounds.aoki");
    expect(AOKI_GITHUB_REPO).toBe("rockhounds/aoki");
  });
});
