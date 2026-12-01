// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- Sync also runs this before dependencies are installed.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

type Sources = ReadonlyMap<string, string>;

// SwiftUI falls back to this unary request on hosts without the scheduled-task stream.
export const SWIFT_RPC_LEGACY_ALLOWLIST = ["scheduledTasks.list"] as const;

const SWIFT_ROOT = "apps/swift-ios";
const CONTRACT_ROOT = "packages/contracts/src";
const RPC_METHOD_TABLES = new Set(["WS_METHODS", "ORCHESTRATION_V2_WS_METHODS"]);
const RPC_CALLS = new Set([
  "request",
  "subscribe",
  "subscribeBatches",
  "subscribeOnCurrentConnection",
  "subscribeBatchesOnCurrentConnection",
]);

function tokens(source: string): string[] {
  const pattern =
    /\/\/[^\n]*|\/\*|#+"""[\s\S]*?"""#+|"""[\s\S]*?"""|#+"[^"\n]*"#+|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[A-Za-z_$][\w$]*|[^\s]/g;
  const result: string[] = [];
  for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
    const value = match[0];
    if (value.startsWith("//")) continue;
    if (value === "/*") {
      const delimiters = /\/\*|\*\//g;
      delimiters.lastIndex = pattern.lastIndex;
      let depth = 1;
      for (
        let delimiter = delimiters.exec(source);
        delimiter;
        delimiter = delimiters.exec(source)
      ) {
        depth += delimiter[0] === "/*" ? 1 : -1;
        if (depth === 0) break;
      }
      pattern.lastIndex = depth === 0 ? delimiters.lastIndex : source.length;
      continue;
    }
    result.push(value);
  }
  return result;
}

const wireName = /^[A-Za-z_$][\w$]*(?:[.-][\w$-]+)*$/;

function literal(token: string | undefined) {
  if (!token || !(token.startsWith('"') || token.startsWith("'"))) return undefined;
  const value = token.slice(1, -1);
  return wireName.test(value) ? value : undefined;
}

const closingTokens: Readonly<Record<string, string>> = { "{": "}", "(": ")", "[": "]" };

function blockEnd(source: readonly string[], opening: number) {
  const stack: string[] = [];
  for (let index = opening; index < source.length; index += 1) {
    const token = source[index]!;
    if (Object.hasOwn(closingTokens, token)) {
      stack.push(closingTokens[token]!);
    } else if (token === stack.at(-1)) {
      stack.pop();
      if (stack.length === 0) return index;
    }
  }
  return source.length;
}

function namedBlock(source: readonly string[], kind: string, name: string) {
  const declaration = source.findIndex(
    (token, index) => token === kind && source[index + 1] === name,
  );
  if (declaration < 0) return [];
  const opening = source.indexOf("{", declaration + 2);
  return opening < 0 ? [] : source.slice(opening + 1, blockEnd(source, opening));
}

function* memberIndices(source: readonly string[]) {
  for (let index = 0; index < source.length; index += 1) {
    yield index;
    if (Object.hasOwn(closingTokens, source[index]!)) index = blockEnd(source, index);
  }
}

function enumValues(body: readonly string[]) {
  const values = new Map<string, string>();
  for (const index of memberIndices(body)) {
    if (body[index] !== "case") continue;
    let cursor = index + 1;
    do {
      const name = body[cursor++];
      if (!name) break;
      if (body[cursor] === "=") {
        const value = literal(body[cursor + 1]);
        if (value) values.set(name, value);
        cursor += 2;
      } else {
        values.set(name, name);
      }
    } while (body[cursor++] === ",");
  }
  return values;
}

function swiftCapabilities(source: readonly string[]) {
  const descriptor = namedBlock(source, "struct", "EnvironmentDescriptor");
  const body = namedBlock(descriptor, "struct", "Capabilities");
  const fields: string[] = [];
  for (const index of memberIndices(body)) {
    const name = body[index + 1];
    if (!name || (body[index] !== "var" && body[index] !== "let") || body[index + 2] !== ":") {
      continue;
    }
    if (body[index - 1] === "static" || body[index - 1] === "class") continue;
    for (let cursor = index + 3; cursor < body.length; cursor += 1) {
      const token = body[cursor];
      if (token === "{") {
        if (body[cursor + 1] === "didSet" || body[cursor + 1] === "willSet") fields.push(name);
        break;
      }
      if (
        token &&
        /^(?:=|;|@|let|var|private|public|internal|fileprivate|static|func|init|enum|struct|typealias)$/.test(
          token,
        )
      ) {
        fields.push(name);
        break;
      }
      if (cursor === body.length - 1) fields.push(name);
    }
  }
  return fields;
}

function contractDefinitions(sources: Sources) {
  const methods = new Set<string>();
  const capabilities = new Set<string>();
  for (const [path, content] of sources) {
    const source = tokens(content);
    for (const name of RPC_METHOD_TABLES) {
      const table = namedBlock(source, "const", name);
      for (const index of memberIndices(table)) {
        if (table[index] !== ":") continue;
        const method = literal(table[index + 1]);
        if (method) methods.add(method);
      }
    }
    for (let index = 0; index < source.length; index += 1) {
      if (
        source[index] === "Rpc" &&
        source[index + 1] === "." &&
        source[index + 2] === "make" &&
        source[index + 3] === "("
      ) {
        const method = literal(source[index + 4]);
        if (method) methods.add(method);
      }
    }
    if (path === CONTRACT_ROOT + "/environment.ts") {
      const fields = namedBlock(source, "const", "ExecutionEnvironmentCapabilities");
      for (const index of memberIndices(fields)) {
        const key = fields[index];
        if (key && fields[index + 1] === ":") capabilities.add(literal(key) ?? key);
      }
    }
  }
  return { methods, capabilities };
}

export function checkSwiftContracts(swift: Sources, contracts: Sources): string[] {
  const problems: string[] = [];
  const files = new Map(
    [...swift]
      .filter(([path]) => !path.startsWith(SWIFT_ROOT + "/Tests/"))
      .map(([path, content]) => [path, tokens(content)] as const),
  );
  const { methods, capabilities } = contractDefinitions(contracts);

  function enumInFiles(name: string) {
    for (const source of files.values()) {
      const body = namedBlock(source, "enum", name);
      if (body.length > 0) return enumValues(body);
    }
    return new Map<string, string>();
  }

  function methodProperty(type: string, name: string) {
    for (const source of files.values()) {
      const body = namedBlock(source, type, name);
      const property = [...memberIndices(body)].find(
        (index) => body[index] === "var" && body[index + 1] === "method" && body[index + 4] === "{",
      );
      if (property === undefined) continue;
      return body
        .slice(property + 5, blockEnd(body, property + 4))
        .flatMap((token) => literal(token) ?? []);
    }
    return [];
  }

  const rpcEnum = enumInFiles("RPCMethod");
  const used = new Map<string, string>();
  for (const [path, source] of files) {
    for (let index = 0; index < source.length; index += 1) {
      if (!RPC_CALLS.has(source[index]!) || source[index + 1] !== "(") continue;

      const first = index + 2;
      const direct = literal(source[first]);
      const rpcReceiver =
        source[index - 1] === "." &&
        (source[index - 2] === "rpc" || (source[index - 2] === "?" && source[index - 3] === "rpc"));
      if (!rpcReceiver && (!direct || source[index - 1] === ".")) continue;

      const argumentEnd = source.findIndex(
        (token, cursor) => cursor >= first && (token === "," || token === ")"),
      );
      if (argumentEnd < 0) continue;
      const arg = source.slice(first, argumentEnd).join("");
      let names: readonly string[] = [];
      if (direct && argumentEnd === first + 1) {
        names = [direct];
      } else if (source[first] === "RPCMethod" && source[first + 4] === "rawValue") {
        const method = rpcEnum.get(source[first + 2]!);
        if (method) names = [method];
      } else if (arg === "action.rawValue") {
        names = [...enumInFiles("ProjectCloneAction").values()];
      } else if (arg === '"mcpApps.\\(operation.rawValue)"') {
        names = [...enumInFiles("FeatureMCPOperation").values()].map((value) => "mcpApps." + value);
      } else if (arg === "action.method") {
        names = methodProperty("enum", "ProviderSetupAction");
      } else if (arg === "query.method") {
        names = methodProperty("struct", "ReviewCheckpointDiffQuery");
      } else if (arg === "step.method") {
        const commands = files.get(SWIFT_ROOT + "/Core/OrchestrationV2Commands.swift") ?? [];
        names = commands.flatMap((token, cursor) =>
          token === "Request" &&
          commands[cursor + 1] === "(" &&
          commands[cursor + 2] === "method" &&
          commands[cursor + 3] === ":"
            ? (literal(commands[cursor + 4]) ?? [])
            : [],
        );
      }
      if (names.length === 0) problems.push(path + ": cannot resolve SwiftUI RPC argument " + arg);
      for (const name of names) if (!used.has(name)) used.set(name, path);
    }
  }

  if (used.size === 0) problems.push("No SwiftUI RPC methods found.");
  const kept = new Set<string>(SWIFT_RPC_LEGACY_ALLOWLIST);
  for (const [name, path] of used) {
    if (!methods.has(name) && !kept.has(name)) {
      problems.push(path + ": SwiftUI RPC method " + name + " is missing from the contracts.");
    }
  }

  const modelPath = SWIFT_ROOT + "/Core/Models.swift";
  const fields = swiftCapabilities(files.get(modelPath) ?? []);
  if (fields.length === 0) problems.push(modelPath + ": no SwiftUI capability fields found.");
  if (capabilities.size === 0) problems.push("No ExecutionEnvironmentCapabilities fields found.");
  for (const field of fields) {
    if (!capabilities.has(field)) {
      problems.push(
        modelPath + ": " + field + " is missing from ExecutionEnvironmentCapabilities.",
      );
    }
  }
  return problems;
}

function readSources(root: string, rev?: string, gitDir?: string) {
  const git = (args: string[]) =>
    NodeChildProcess.execFileSync("git", [...(gitDir ? ["--git-dir", gitDir] : []), ...args], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
  const paths = rev
    ? git(["ls-tree", "-r", "--name-only", "-z", rev, "--", SWIFT_ROOT, CONTRACT_ROOT]).split("\0")
    : NodeFS.globSync([SWIFT_ROOT + "/**/*.swift", CONTRACT_ROOT + "/**/*.ts"], {
        cwd: root,
        exclude: [SWIFT_ROOT + "/Tests/**"],
      }).map((path) => path.replaceAll(NodePath.sep, "/"));
  const swift: Sources = new Map(
    paths
      .filter(
        (path) =>
          path.startsWith(SWIFT_ROOT + "/") &&
          path.endsWith(".swift") &&
          !path.startsWith(SWIFT_ROOT + "/Tests/"),
      )
      .map((path) => [path, read(path)]),
  );
  const contracts: Sources = new Map(
    paths
      .filter(
        (path) =>
          path.startsWith(CONTRACT_ROOT + "/") &&
          path.endsWith(".ts") &&
          !path.endsWith(".test.ts"),
      )
      .map((path) => [path, read(path)]),
  );
  return { swift, contracts };

  function read(path: string) {
    return rev
      ? git(["show", rev + ":" + path])
      : NodeFS.readFileSync(NodePath.join(root, path), "utf8");
  }
}

if (import.meta.main) {
  try {
    const { values } = NodeUtil.parseArgs({
      options: { "git-rev": { type: "string" }, "git-dir": { type: "string" } },
    });
    if (values["git-dir"] && !values["git-rev"]) throw new Error("--git-dir requires --git-rev");
    const root = NodePath.resolve(import.meta.dirname, "../..");
    const { swift, contracts } = readSources(root, values["git-rev"], values["git-dir"]);
    const problems = checkSwiftContracts(swift, contracts);
    if (problems.length > 0) throw new Error(problems.join("\n"));
    console.log("SwiftUI RPC methods and environment capabilities match the contracts.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
