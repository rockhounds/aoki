import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

// Aoki ships no analytics endpoint; events go out only when an operator configures one.
export const TelemetryEndpointConfig = Config.all({
  ingestHost: Config.String("AOKI_TELEMETRY_HOST").pipe(Config.withDefault("")),
});

/** Agent feedback travels as an analytics event, so it is offered only where those can go. */
export const hasTelemetryEndpoint = TelemetryEndpointConfig.pipe(
  Effect.map((endpoint) => endpoint.ingestHost.trim() !== ""),
  Effect.orElseSucceed(() => false),
);
