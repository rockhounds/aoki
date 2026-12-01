import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const branding = vi.hoisted(() => ({ APP_VERSION: "0.0.34" }));
vi.mock("./branding", () => branding);
import {
  manualServerUpdateCommand,
  resolveServerUpdateTarget,
  resolveVersionMismatch,
} from "./versionSkew";

const MISMATCH_HINT =
  "Version mismatch. Try syncing the client and server to the same Aoki version.";

describe("versionSkew", () => {
  it("updates only the proven install and safely quotes its paths", () => {
    expect(manualServerUpdateCommand("0.0.45", { kind: "npm-global", prefix: "/opt/node" })).toBe(
      "npm install --global --prefix '/opt/node' @rockhounds/aoki@0.0.45",
    );
    expect(
      manualServerUpdateCommand("0.0.45", { kind: "npm-global", prefix: "/opt/maria's node" }),
    ).toBe("npm install --global --prefix '/opt/maria'\\''s node' @rockhounds/aoki@0.0.45");
    expect(
      manualServerUpdateCommand("0.0.45", {
        kind: "t3-launcher",
        launcher: "t3",
        baseDir: "/home/u/.aoki",
      }),
    ).toBe("'t3' update --base-dir '/home/u/.aoki' 0.0.45");
    expect(
      manualServerUpdateCommand("0.0.45", {
        kind: "t3-launcher",
        launcher: "/opt/maria's bin/t3",
        baseDir: "/data/aoki home",
      }),
    ).toBe("'/opt/maria'\\''s bin/t3' update --base-dir '/data/aoki home' 0.0.45");
  });
  beforeEach(() => {
    branding.APP_VERSION = "0.0.34";
  });

  it("returns a mismatch when the server is behind the client", () => {
    expect(resolveVersionMismatch("0.0.33")).toEqual({
      clientVersion: "0.0.34",
      serverVersion: "0.0.33",
      hint: MISMATCH_HINT,
    });
  });

  it("does not warn when the server is ahead of the client", () => {
    expect(resolveVersionMismatch("0.0.35")).toBeNull();
    expect(resolveVersionMismatch("9.9.9")).toBeNull();
  });

  it.each(["0.0.34-nightly.20260823.1124"])(
    "warns when nightly server %s is behind a nightly client on the same release",
    (serverVersion) => {
      branding.APP_VERSION = "0.0.34-nightly.20260824.1125";

      expect(resolveVersionMismatch(serverVersion)).toEqual({
        clientVersion: "0.0.34-nightly.20260824.1125",
        serverVersion,
        hint: MISMATCH_HINT,
      });
    },
  );

  it("targets only the published release on a server's own channel", () => {
    const feed = { stable: "0.0.50", nightly: "0.0.51-nightly.20261002.1" };

    expect(resolveServerUpdateTarget(feed, "0.0.40")).toBe("0.0.50");
    expect(resolveServerUpdateTarget(feed, "0.0.49-nightly.20261001.3")).toBe(
      "0.0.51-nightly.20261002.1",
    );
    // No published release for the server's channel means no update exists to offer.
    expect(resolveServerUpdateTarget({ stable: "0.0.50" }, "0.0.49-nightly.20261001.3")).toBe(
      undefined,
    );
    expect(resolveServerUpdateTarget({}, "0.0.40")).toBe(undefined);
    // A release only counts when it is newer than the server.
    expect(resolveServerUpdateTarget(feed, "0.0.50")).toBe(undefined);
    expect(resolveServerUpdateTarget(feed, "0.0.60")).toBe(undefined);
    // Preview builds and missing versions have no channel to follow.
    expect(resolveServerUpdateTarget(feed, "0.0.50-preview.20261002.7")).toBe(undefined);
    expect(resolveServerUpdateTarget(feed, undefined)).toBe(undefined);
  });
});
