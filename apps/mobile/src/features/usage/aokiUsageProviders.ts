// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT
import type { UsageProviderKind } from "@aoki/contracts/usage";

export const AOKI_USAGE_PROVIDERS = [
  "commandCode",
  "devin",
  "factoryDroid",
] as const satisfies readonly UsageProviderKind[];

type AokiUsageProvider = (typeof AOKI_USAGE_PROVIDERS)[number];

export const AOKI_USAGE_PROVIDER_LABELS = {
  commandCode: "Command Code",
  devin: "Devin",
  factoryDroid: "Factory Droid",
} satisfies Record<AokiUsageProvider, string>;

export const AOKI_USAGE_PROVIDER_COLORS = {
  commandCode: "#e0913a",
  devin: "#8269dc",
  factoryDroid: "#a2755e",
} satisfies Record<AokiUsageProvider, string>;
