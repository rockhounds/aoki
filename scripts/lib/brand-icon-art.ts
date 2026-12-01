import { AOKI_MARK_PATH, AOKI_MARK_VIEW_BOX } from "@aoki/shared/aokiBrand";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import sharp from "sharp";

type IconVariant = "dev" | "nightly" | "prod";

const COMPOSER_CANVAS_PT = 1024;
const SVG_DENSITY = 300;
export const PRODUCTION_BACKGROUND_COLOR = "#FCE01C";
export const PRODUCTION_MARK_COLOR = "#007A87";
const DEFAULT_MARK_COLOR = "#fff";
// One mark-to-tile ratio for every icon, including Icon Composer's text.svg layer.
export const ICON_MARK_FRACTION = 0.84;
// Android shows the inner 72dp of a 108dp adaptive canvas, and circular masks keep only a 66dp
// circle; the diagonal mark's box must fit inside that circle.
export const ADAPTIVE_MARK_FRACTION = Math.min(
  (ICON_MARK_FRACTION * 72) / 108,
  66 / 108 / Math.SQRT2,
);

class BrandIconRenderError extends Schema.TaggedError<
  BrandIconRenderError,
  { readonly brand: unique symbol }
>()("BrandIconRenderError", { layer: Schema.String, cause: Schema.Defect() }) {}

export const markIn = (color: string) =>
  `<path d="${AOKI_MARK_PATH}" fill="${color}" fill-rule="evenodd"/>`;
export const mark = markIn(DEFAULT_MARK_COLOR);
export const markColorFor = (variant: IconVariant) =>
  variant === "prod" ? PRODUCTION_MARK_COLOR : DEFAULT_MARK_COLOR;

export const canvasSvg = (size: number, inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">${inner}</svg>`;

// Remove the iOS 10pt corner clip; Android's own mask needs full bleed.
const fullBleed = (svg: string) =>
  svg.replace(/<rect width="128" height="128" rx="10"\/>/, '<rect width="128" height="128"/>');

const rasterize = (layer: string, svg: string, width: number, height = width) =>
  Effect.tryPromise({
    try: () =>
      sharp(Buffer.from(svg), { density: SVG_DENSITY }).resize(width, height).png().toBuffer(),
    catch: (cause) => new BrandIconRenderError({ layer, cause }),
  });

const composite = (
  layer: string,
  base: Buffer,
  overlays: ReadonlyArray<{ input: Buffer; left?: number; top?: number }>,
) =>
  Effect.tryPromise({
    try: () =>
      sharp(base)
        .composite([...overlays])
        .png()
        .toBuffer(),
    catch: (cause) => new BrandIconRenderError({ layer, cause }),
  });

const solidCanvas = (layer: string, size: number, background: string) =>
  Effect.tryPromise({
    try: () =>
      sharp({ create: { width: size, height: size, channels: 4, background } })
        .png()
        .toBuffer(),
    catch: (cause) => new BrandIconRenderError({ layer, cause }),
  });

const readLayerSource = Effect.fn("brandIcons.readLayerSource")(function* (
  repositoryRoot: string,
  variant: IconVariant,
  file: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.readFileString(
    path.join(repositoryRoot, "assets", variant, "app-icon.icon", "Assets", file),
  );
});

export const renderForeground = (
  size: number,
  fraction = ICON_MARK_FRACTION,
  color = DEFAULT_MARK_COLOR,
) => {
  const width = size * fraction;
  const inset = (size - width) / 2;
  return rasterize(
    "foreground",
    canvasSvg(
      size,
      `<svg x="${inset}" y="${inset}" width="${width}" height="${width}" viewBox="${AOKI_MARK_VIEW_BOX}">${markIn(color)}</svg>`,
    ),
    size,
  );
};

const renderDevelopmentBackground = Effect.fn("brandIcons.renderDevelopmentBackground")(function* (
  repositoryRoot: string,
  size: number,
) {
  const paper = yield* readLayerSource(repositoryRoot, "dev", "background.svg");
  return yield* rasterize("dev-background", fullBleed(paper), size);
});

const renderNightlyBackground = Effect.fn("brandIcons.renderNightlyBackground")(function* (
  repositoryRoot: string,
  size: number,
) {
  // Match assets/nightly/app-icon.icon/icon.json; omit blur, which Icon Composer ignores and rasterization smears.
  const clouds = [
    { file: "cloud-lower-left.svg", scale: 25, translation: [-309.6375, 268.66077693836917] },
    {
      file: "cloud-upper-right.svg",
      scale: 15,
      translation: [387.9605131881942, -134.30064713259117],
    },
  ] as const;
  const k = size / COMPOSER_CANVAS_PT;
  const overlays = yield* Effect.forEach(clouds, (cloud) =>
    Effect.gen(function* () {
      const width = Math.round(64 * cloud.scale * k);
      const height = Math.round(32 * cloud.scale * k);
      const left = Math.round((COMPOSER_CANVAS_PT / 2 + cloud.translation[0]) * k - width / 2);
      const top = Math.round((COMPOSER_CANVAS_PT / 2 + cloud.translation[1]) * k - height / 2);
      const source = yield* readLayerSource(repositoryRoot, "nightly", cloud.file);
      const png = yield* rasterize(
        cloud.file,
        source.replace(/ filter="url\(#soft\)"/, ""),
        width,
        height,
      );
      const x0 = Math.max(0, left);
      const y0 = Math.max(0, top);
      const x1 = Math.min(size, left + width);
      const y1 = Math.min(size, top + height);
      const clipped = yield* Effect.tryPromise({
        try: () =>
          sharp(png)
            .extract({ left: x0 - left, top: y0 - top, width: x1 - x0, height: y1 - y0 })
            .png()
            .toBuffer(),
        catch: (cause) => new BrandIconRenderError({ layer: cloud.file, cause }),
      });
      return { input: clipped, left: x0, top: y0 };
    }),
  );
  const sky = yield* readLayerSource(repositoryRoot, "nightly", "background.svg");
  const background = yield* rasterize("nightly-background", fullBleed(sky), size);
  return yield* composite("nightly-background", background, overlays);
});

export const renderBackground = Effect.fn("brandIcons.renderBackground")(function* (
  repositoryRoot: string,
  variant: IconVariant,
  size: number,
) {
  switch (variant) {
    case "dev":
      return yield* renderDevelopmentBackground(repositoryRoot, size);
    case "nightly":
      return yield* renderNightlyBackground(repositoryRoot, size);
    case "prod":
      return yield* solidCanvas("prod-background", size, PRODUCTION_BACKGROUND_COLOR);
  }
});

export const renderIcon = Effect.fn("brandIcons.renderIcon")(function* (
  repositoryRoot: string,
  variant: IconVariant,
  size: number,
  opaque = false,
) {
  const background = yield* renderBackground(repositoryRoot, variant, size);
  const foreground = yield* renderForeground(size, undefined, markColorFor(variant));
  const icon = yield* composite(variant, background, [{ input: foreground }]);
  if (!opaque) return icon;
  return yield* Effect.tryPromise({
    try: () => sharp(icon).flatten({ background: PRODUCTION_BACKGROUND_COLOR }).png().toBuffer(),
    catch: (cause) => new BrandIconRenderError({ layer: variant, cause }),
  });
});
