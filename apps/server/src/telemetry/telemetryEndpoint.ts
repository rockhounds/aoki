import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

// Aoki ships no analytics endpoint; events go out only when an operator configures one.
export const TelemetryEndpointConfig = Config.all({
  ingestKey: Config.String("AOKI_TELEMETRY_KEY").pipe(Config.withDefault("")),
  ingestHost: Config.String("AOKI_TELEMETRY_HOST").pipe(Config.withDefault("")),
});

export const isTelemetryEndpoint = (endpoint: Config.Success<typeof TelemetryEndpointConfig>) =>
  endpoint.ingestKey.trim() !== "" && endpoint.ingestHost.trim() !== "";

/** Agent feedback travels as an analytics event, so it is offered only where those can go. */
export const hasTelemetryEndpoint = TelemetryEndpointConfig.pipe(
  Effect.map(isTelemetryEndpoint),
  Effect.orElseSucceed(() => false),
);
