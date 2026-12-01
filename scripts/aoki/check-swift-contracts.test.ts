// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vite-plus/test";
import { checkSwiftContracts, SWIFT_RPC_LEGACY_ALLOWLIST } from "./check-swift-contracts.ts";

describe("checkSwiftContracts", () => {
  const baseContracts = new Map([
    [
      "packages/contracts/src/rpc.ts",
      `export const WS_METHODS = {
        terminalOpen: "terminal.open",
        serverGetConfig: "server.getConfig",
      } as const;
      export const ORCHESTRATION_V2_WS_METHODS = {
        subscribeShell: "orchestration.v2.subscribeShell",
      } as const;`,
    ],
    [
      "packages/contracts/src/environment.ts",
      `export const ExecutionEnvironmentCapabilities = Schema.Struct({
        repositoryIdentity: Schema.Boolean,
        pullRequests: Schema.optional(Schema.Boolean),
      });`,
    ],
  ]);

  const validModels = `public struct EnvironmentDescriptor {
    public struct Capabilities {
      public let repositoryIdentity: Bool
      public let pullRequests: Bool?
    }
  }`;

  it("accepts matching RPC methods, legacy allowlist entries, and capability fields", () => {
    const swift = new Map([
      ["apps/swift-ios/Core/Models.swift", validModels],
      [
        "apps/swift-ios/Core/AokiClient.swift",
        `public enum RPCMethod: String {
          case terminalOpen = "terminal.open"
        }
        actor Client {
          func run() async {
            await rpc.request(RPCMethod.terminalOpen.rawValue)
            await rpc.subscribe("orchestration.v2.subscribeShell")
            await rpc.request("${SWIFT_RPC_LEGACY_ALLOWLIST[0]}")
          }
        }`,
      ],
    ]);
    expect(checkSwiftContracts(swift, baseContracts)).toEqual([]);
  });

  it("reports removed enum-backed RPC methods and unknown capability properties", () => {
    const swift = new Map([
      [
        "apps/swift-ios/Core/Models.swift",
        `public struct EnvironmentDescriptor {
          public struct Capabilities {
            public let repositoryIdentity: Bool
            public let removedCapability: Bool?
          }
        }`,
      ],
      [
        "apps/swift-ios/Core/AokiClient.swift",
        `public enum RPCMethod: String {
          case subscribeTerminalEvents
        }
        actor Client {
          func run() async {
            await rpc.subscribe(RPCMethod.subscribeTerminalEvents.rawValue)
          }
        }`,
      ],
    ]);
    expect(checkSwiftContracts(swift, baseContracts)).toEqual([
      "apps/swift-ios/Core/AokiClient.swift: SwiftUI RPC method subscribeTerminalEvents is missing from the contracts.",
      "apps/swift-ios/Core/Models.swift: removedCapability is missing from ExecutionEnvironmentCapabilities.",
    ]);
  });
});
