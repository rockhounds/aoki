import { assert, it } from "@effect/vitest";
import type { ManagedPolicyDocument } from "@aoki/contracts/managedPolicy";
import * as RelayTracing from "@aoki/shared/relayTracing";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import { allowedFor, relayLayer } from "./relayTracing.ts";

const tracesTo = (policy?: ManagedPolicyDocument) =>
  Effect.service(RelayTracing.RelayClientTracer).pipe(
    Effect.provide(
      relayLayer(
        { serviceName: "aoki-server", runtime: "node", client: "environment-server" },
        (set) => Effect.sync(() => set("minimal")),
        { tracesUrl: "https://traces.example.com", tracesDataset: "relay", tracesToken: "token" },
      ).pipe(Layer.provide(ManagedPolicy.layerTest(policy)), Layer.provide(FetchHttpClient.layer)),
    ),
    Effect.map(Option.isSome),
  );

it.effect("a policy with telemetry off stops relay tracing to T3 Connect", () =>
  Effect.gen(function* () {
    assert.isTrue(yield* tracesTo());
    assert.isFalse(
      yield* tracesTo({
        schemaVersion: 1,
        organization: "Example Corp",
        limits: { telemetry: false },
      }),
    );
  }),
);

it("reports the server's relay tracing policy to clients", () => {
  const host = { AOKI_TELEMETRY_HOST: "http://localhost" };
  assert.isFalse(allowedFor({}, undefined));
  assert.isTrue(allowedFor(host, undefined));
  assert.isFalse(allowedFor({ ...host, AOKI_TELEMETRY_ENABLED: "false" }, undefined));
  assert.isFalse(allowedFor({ ...host, CI: "true" }, undefined));
  assert.isTrue(allowedFor({ ...host, CI: "true", AOKI_TELEMETRY_ENABLED: "true" }, undefined));
  assert.isFalse(allowedFor(host, undefined, "off"));
  assert.isFalse(
    allowedFor({ ...host, AOKI_DESKTOP_SHELL_DISCOVERY_PENDING: "1" }, undefined, "full"),
  );
  assert.isFalse(
    allowedFor(
      { ...host, AOKI_TELEMETRY_ENABLED: "true" },
      { organization: "Example Corp", lockedSettings: [], limits: { telemetry: false } },
    ),
  );
});
