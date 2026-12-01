// SPDX-FileCopyrightText: 2026 Aoki contributors
// SPDX-License-Identifier: MIT
import { ProviderDriverKind } from "@aoki/contracts/providerInstance";

export const AOKI_USAGE_PROVIDERS = {
  commandCode: {
    label: "Command Code",
    color: "#e0913a",
    driverKind: ProviderDriverKind.make("acpRegistry"),
  },
  devin: {
    label: "Devin",
    color: "#8269dc",
    driverKind: ProviderDriverKind.make("acpRegistry"),
  },
  factoryDroid: {
    label: "Factory Droid",
    color: "#a2755e",
    driverKind: ProviderDriverKind.make("acpRegistry"),
  },
};
