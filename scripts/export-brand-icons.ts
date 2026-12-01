#!/usr/bin/env node

import { AOKI_MARK_VIEW_BOX } from "@aoki/shared/aokiBrand";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import sharp from "sharp";

import {
  BRAND_ASSET_PATHS,
  DEVELOPMENT_PUBLIC_ICON_OVERRIDES,
  resolveWebIconOverrides,
} from "./lib/brand-assets.ts";
import {
  canvasSvg,
  ICON_MARK_FRACTION,
  markColorFor,
  markIn,
  PRODUCTION_BACKGROUND_COLOR,
  PRODUCTION_MARK_COLOR,
  renderIcon,
} from "./lib/brand-icon-art.ts";
import { encodePngIco, WINDOWS_ICON_SIZES } from "./lib/icon-export.ts";

class BrandExportError extends Schema.TaggedError<
  BrandExportError,
  { readonly brand: unique symbol }
>()("BrandExportError", { asset: Schema.String, cause: Schema.Defect() }) {}

class StaleBrandAssets extends Schema.TaggedError<
  StaleBrandAssets,
  { readonly brand: unique symbol }
>()("StaleBrandAssets", { paths: Schema.Array(Schema.String) }) {
  override get message() {
    return "Generated icon assets are stale:\n" + this.paths.join("\n");
  }
}

const ICON_VARIANTS = [
  {
    variant: "dev",
    source: BRAND_ASSET_PATHS.developmentIconComposerProject,
    outputs: {
      ios: BRAND_ASSET_PATHS.developmentIosIconPng,
      macos: BRAND_ASSET_PATHS.developmentDesktopIconPng,
      universal: BRAND_ASSET_PATHS.developmentUniversalIconPng,
      appleTouch: BRAND_ASSET_PATHS.developmentWebAppleTouchIconPng,
      webIcon192: BRAND_ASSET_PATHS.developmentWebIcon192Png,
      webIcon512: BRAND_ASSET_PATHS.developmentWebIcon512Png,
      favicon16: BRAND_ASSET_PATHS.developmentWebFavicon16Png,
      favicon32: BRAND_ASSET_PATHS.developmentWebFavicon32Png,
      faviconIco: BRAND_ASSET_PATHS.developmentWebFaviconIco,
      windowsIco: BRAND_ASSET_PATHS.developmentWindowsIconIco,
    },
  },
  {
    variant: "nightly",
    source: BRAND_ASSET_PATHS.nightlyIconComposerProject,
    outputs: {
      ios: BRAND_ASSET_PATHS.nightlyIosIconPng,
      macos: BRAND_ASSET_PATHS.nightlyMacIconPng,
      universal: BRAND_ASSET_PATHS.nightlyLinuxIconPng,
      appleTouch: BRAND_ASSET_PATHS.nightlyWebAppleTouchIconPng,
      webIcon192: BRAND_ASSET_PATHS.nightlyWebIcon192Png,
      webIcon512: BRAND_ASSET_PATHS.nightlyWebIcon512Png,
      favicon16: BRAND_ASSET_PATHS.nightlyWebFavicon16Png,
      favicon32: BRAND_ASSET_PATHS.nightlyWebFavicon32Png,
      faviconIco: BRAND_ASSET_PATHS.nightlyWebFaviconIco,
      windowsIco: BRAND_ASSET_PATHS.nightlyWindowsIconIco,
    },
  },
  {
    variant: "prod",
    source: BRAND_ASSET_PATHS.productionIconComposerProject,
    outputs: {
      ios: BRAND_ASSET_PATHS.productionIosIconPng,
      macos: BRAND_ASSET_PATHS.productionMacIconPng,
      universal: BRAND_ASSET_PATHS.productionLinuxIconPng,
      appleTouch: BRAND_ASSET_PATHS.productionWebAppleTouchIconPng,
      webIcon192: BRAND_ASSET_PATHS.productionWebIcon192Png,
      webIcon512: BRAND_ASSET_PATHS.productionWebIcon512Png,
      favicon16: BRAND_ASSET_PATHS.productionWebFavicon16Png,
      favicon32: BRAND_ASSET_PATHS.productionWebFavicon32Png,
      faviconIco: BRAND_ASSET_PATHS.productionWebFaviconIco,
      windowsIco: BRAND_ASSET_PATHS.productionWindowsIconIco,
    },
  },
] as const;

const render = (asset: string, operation: () => Promise<Buffer>) =>
  Effect.tryPromise({ try: operation, catch: (cause) => new BrandExportError({ asset, cause }) });

const markSvg = (size: number, inner: number, color: string) => {
  const inset = (size - inner) / 2;
  return (
    '<svg x="' +
    inset +
    '" y="' +
    inset +
    '" width="' +
    inner +
    '" height="' +
    inner +
    '" viewBox="' +
    AOKI_MARK_VIEW_BOX +
    '">' +
    markIn(color) +
    "</svg>"
  );
};

const renderRounded = (art: Buffer, size: number) =>
  sharp(art)
    .resize(size, size)
    .ensureAlpha()
    .composite([
      {
        input: Buffer.from(
          canvasSvg(
            size,
            '<rect width="' +
              size +
              '" height="' +
              size +
              '" rx="' +
              Math.round(size * 0.22) +
              '" fill="#fff"/>',
          ),
        ),
        blend: "dest-in",
      },
    ])
    .png()
    .toBuffer();

const renderMacIcon = async (art: Buffer) => {
  const body = await renderRounded(art, 824);
  const shadow = Buffer.from(
    canvasSvg(
      1024,
      [
        '<defs><filter id="shadow" x="-25%" y="-25%" width="150%" height="150%">',
        '<feGaussianBlur stdDeviation="24"/></filter></defs>',
        '<rect x="100" y="115" width="824" height="824" rx="181" opacity=".38" fill="#000" filter="url(#shadow)"/>',
      ].join(""),
    ),
  );
  return sharp(shadow)
    .composite([{ input: body, left: 100, top: 100 }])
    .png()
    .toBuffer();
};

const renderVariant = Effect.fn("brandIcons.renderVariant")(function* (
  root: string,
  config: (typeof ICON_VARIANTS)[number],
) {
  const { variant, source, outputs } = config;
  const art = yield* renderIcon(root, variant, 1024, true);
  const rounded = yield* render(variant, () => renderRounded(art, 1024));
  const rendition = (size: number) =>
    render(variant, () => sharp(rounded).resize(size, size).png().toBuffer());
  const ico = encodePngIco(
    yield* Effect.forEach(WINDOWS_ICON_SIZES, (size) =>
      rendition(size).pipe(Effect.map((contents) => ({ size, contents }))),
    ),
  );
  return [
    [outputs.ios, art],
    [outputs.macos, yield* render(variant, () => renderMacIcon(art))],
    [outputs.universal, rounded],
    [outputs.appleTouch, yield* rendition(180)],
    [outputs.webIcon192, yield* rendition(192)],
    [outputs.webIcon512, yield* rendition(512)],
    [outputs.favicon16, yield* rendition(16)],
    [outputs.favicon32, yield* rendition(32)],
    [outputs.faviconIco, ico],
    [outputs.windowsIco, ico],
    [
      source + "/Assets/text.svg",
      Buffer.from(
        canvasSvg(128, markSvg(128, 128 * ICON_MARK_FRACTION, markColorFor(variant))) + "\n",
      ),
    ],
  ] as const;
});

export const exportBrandIcons = Effect.fn("brandIcons.export")(function* (checkOnly: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(import.meta.dirname, "..");
  const assets = new Map(
    (yield* Effect.forEach(ICON_VARIANTS, (variant) => renderVariant(root, variant))).flat(),
  );

  const copy = (from: string, to: string) => {
    const bytes = assets.get(from);
    if (!bytes) throw new Error("Missing generated icon " + from);
    assets.set(to, bytes);
  };
  for (const { sourceRelativePath, targetRelativePath } of DEVELOPMENT_PUBLIC_ICON_OVERRIDES) {
    copy(sourceRelativePath, targetRelativePath);
  }
  for (const { sourceRelativePath, targetRelativePath } of resolveWebIconOverrides(
    "production",
    "apps/marketing/public",
  )) {
    if (path.basename(targetRelativePath).startsWith("icon-")) continue;
    copy(sourceRelativePath, targetRelativePath);
  }
  for (const [source, target] of [
    [BRAND_ASSET_PATHS.productionLinuxIconPng, "apps/marketing/src/assets/icon.webp"],
    [BRAND_ASSET_PATHS.nightlyLinuxIconPng, "apps/marketing/src/assets/icon-nightly.webp"],
  ] as const) {
    const png = assets.get(source);
    if (!png) return yield* Effect.die(new Error("Missing generated icon " + source));
    assets.set(
      target,
      yield* render(target, () => sharp(png).resize(512).webp({ lossless: true }).toBuffer()),
    );
  }

  assets.set(
    "assets/prod/logo.svg",
    Buffer.from(
      canvasSvg(
        128,
        `<rect width="128" height="128" rx="28" fill="${PRODUCTION_BACKGROUND_COLOR}"/>` +
          markSvg(128, 128 * ICON_MARK_FRACTION, PRODUCTION_MARK_COLOR),
      ) + "\n",
    ),
  );
  const socialCard = "apps/marketing/src/assets/social-card.webp";
  const socialMark = 320 * ICON_MARK_FRACTION;
  const socialCardSvg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="glow">
        <stop stop-color="#343f65"/>
        <stop offset="1" stop-color="#101321"/>
      </radialGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#glow)"/>
    <rect x="440" y="155" width="320" height="320" rx="74" fill="${PRODUCTION_BACKGROUND_COLOR}"/>
    <svg x="${600 - socialMark / 2}" y="${315 - socialMark / 2}" width="${socialMark}" height="${socialMark}" viewBox="${AOKI_MARK_VIEW_BOX}">${markIn(PRODUCTION_MARK_COLOR)}</svg>
  </svg>`;
  assets.set(
    socialCard,
    yield* render(socialCard, () =>
      sharp(Buffer.from(socialCardSvg)).webp({ quality: 90 }).toBuffer(),
    ),
  );

  const stale: string[] = [];
  for (const [relative, expected] of assets) {
    const output = path.join(root, relative);
    if ((yield* fs.exists(output)) && expected.equals(yield* fs.readFile(output))) continue;
    stale.push(relative);
    if (checkOnly) continue;
    const temporary = yield* fs.makeTempFileScoped({
      directory: path.dirname(output),
      prefix: ".aoki-icon-",
    });
    yield* fs.writeFile(temporary, expected);
    yield* fs.rename(temporary, output);
  }
  if (checkOnly && stale.length > 0) return yield* new StaleBrandAssets({ paths: stale });
  yield* Console.log(
    checkOnly
      ? "Verified " + assets.size + " icon assets."
      : "Updated " + stale.length + " icon assets.",
  );
});

export const exportBrandIconsCommand = Command.make(
  "export-brand-icons",
  { check: Flag.Boolean("check").pipe(Flag.withDefault(false)) },
  ({ check }) => exportBrandIcons(check).pipe(Effect.scoped),
);

if (import.meta.main) {
  Command.run(exportBrandIconsCommand, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
