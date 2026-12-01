# Brand icons

The [shared Aoki mark](../packages/shared/src/aokiBrand.ts) defines the glyph. The
Icon Composer projects in dev, nightly, and prod hold the variant backgrounds
and receive the same generated glyph.

Run `vp run icons:export` to regenerate the desktop, web, and marketing icons.
Run `vp run icons:check` to compare the generated outputs without changing them.
The exporter runs on any platform with the repository dependencies installed.

The macOS PNG uses a 1024×1024 transparent canvas with an inset 824×824 icon
body and a shadow. Desktop packaging converts that PNG to ICNS. Windows
uses a multi-size ICO and Linux uses the rounded PNG. Development web assets
are copied into `apps/web/public`. The release build selects the production or
nightly assets for its channel.

The desktop app also ships `nightly/Assets.car` or `prod/Assets.car`, which macOS 26 and newer use instead of the ICNS.
`icons:export` does not write them. After changing an Icon Composer project, recompile its catalog on a Mac with
Xcode 26 or newer (shown for `nightly`):

```sh
xcrun actool assets/nightly/app-icon.icon --compile assets/nightly --app-icon app-icon \
  --output-partial-info-plist /dev/null --target-device mac --platform macosx \
  --minimum-deployment-target 26.0
rm assets/nightly/app-icon.icns
```

## React Native artwork

Run `vp run icons:export:mobile` after changing the [Aoki mark](../packages/shared/src/aokiBrand.ts)
or a background layer. The mobile app uses its own generated artwork in `apps/mobile/assets`.
The development icon uses the blueprint grid, the nightly icon uses the night sky and clouds,
and production uses a solid background.

- `app-icon-*.png` supplies the iOS app icon, Android's legacy icon, and the Expo web favicon.
- Android adaptive icons mask the central two thirds of their canvas. The export centers the mark
  within that safe area over a full-bleed background.
- Android themed icons, Android notifications, and iOS widgets use a single-color silhouette.
