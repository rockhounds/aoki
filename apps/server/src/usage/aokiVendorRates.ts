// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT

import type { ModelRate } from "./usagePricing.ts";

function listRate(input: number, output: number, cacheRead: number, cacheWrite = input): ModelRate {
  const perToken = (perMillion: number) => perMillion / 1_000_000;
  return {
    inputCostPerToken: perToken(input),
    outputCostPerToken: perToken(output),
    cacheReadCostPerToken: perToken(cacheRead),
    cacheCreationCostPerToken: perToken(cacheWrite),
    cacheCreation1hCostPerToken: perToken(cacheWrite),
    fast: null,
    ultrafast: null,
    contextTiers: [],
  };
}

// Prices from https://docs.devin.ai/desktop/models for models LiteLLM does not carry yet.
const SWE_2_RATE = listRate(3, 15, 0.3);
const SWE_2_1_RATE = listRate(2, 10, 0.2);
export const VENDOR_LIST_RATES: ReadonlyMap<string, ModelRate> = new Map([
  ["cognition/swe-2", SWE_2_RATE],
  ["cognition/swe-2-flash", listRate(0.1, 0.5, 0.01, 0.125)],
  ["cognition/swe-2.1", SWE_2_1_RATE],
]);

// Introductory prices, billed through the named day in Pacific time.
const INTRO_RATES = new Map([
  [SWE_2_RATE, { rate: listRate(0.5, 2.5, 0.05), endsMs: Date.parse("2027-01-01T00:00-08:00") }],
  [SWE_2_1_RATE, { rate: listRate(0.5, 2.5, 0.05), endsMs: Date.parse("2027-01-31T00:00-08:00") }],
]);

/** The price in effect when the usage happened, for a model still on an introductory price then. */
export function rateAtTime(rate: ModelRate, timestampMs: number): ModelRate {
  const intro = INTRO_RATES.get(rate);
  return intro !== undefined && timestampMs < intro.endsMs ? intro.rate : rate;
}
