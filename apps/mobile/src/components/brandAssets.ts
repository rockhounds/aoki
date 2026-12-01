import Constants from "expo-constants";

const appVariant = Constants.expoConfig?.extra?.appVariant;

export const AOKI_BRAND_MARK_SOURCE =
  appVariant === "development"
    ? require("../../assets/app-icon-dev.png")
    : appVariant === "preview"
      ? require("../../assets/app-icon-nightly.png")
      : require("../../assets/app-icon-prod.png");
