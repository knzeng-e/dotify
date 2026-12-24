# Dotify logo pack

## Lagon

The current Studio and live rooms candidate uses a single eighth note inside
six rose dots. The slight lean and tapered flag leave room between the
note and the ring. Keep their spacing and the pink dot over the “i”. Use the
[horizontal wordmark](../web/src/assets/lagon/dotify.svg) or
[standalone mark](../web/src/assets/lagon/logo.svg) on dark surfaces. Use the
[small icon](../web/src/assets/lagon/favicon.svg) in a browser tab and the
[full icon](../web/src/assets/lagon/icon.svg) for an app tile.

The [shared geometry](../web/src/shared/branding/dotifyMarkGeometry.ts)
also draws the radar and system player badge. To export the SVGs, the
180-pixel Product icon and the documentation assets, run
`npm run brand:render` from `web` with the repository’s Node version and
Playwright Chromium installed. Check both the small icon and the full
lockup after export. The icon on an installed Product can change only with
a separate delivery.

## Earlier artwork

The files in this directory preserve the earlier identity for past releases.

The Polkadot ring of six dots with a stylised G clef at the centre. The dots stay pink; the clef carries the contrast colour, so the mark reads on any support. The clef is drawn as vector outlines, so every SVG here is self-contained and needs no music font.

## Mark
- dotify-mark-light.svg : ink clef, for white and light backgrounds
- dotify-mark-dark.svg : white clef, for dark backgrounds
- dotify-mark-light-512.png / dotify-mark-dark-512.png : 512 px transparent raster exports

## Lockups
- dotify-logo-light.svg / dotify-logo-dark.svg : horizontal, mark + wordmark
- dotify-logo-stacked-light.svg / dotify-logo-stacked-dark.svg : mark above the wordmark, for posters and square formats
- dotify-banner-light.svg / dotify-banner-dark.svg (+ .png) : wide banner with the tagline, for headers and social covers
- dotify-mono-ink.svg / dotify-mono-pink.svg / dotify-mono-white.svg : one colour, for stamps, merch, engraving and low quality print

## App and web
- dotify-app-icon-ink.svg / dotify-app-icon-pink.svg : rounded square app icon source
- dotify-app-icon-ink-512.png / dotify-app-icon-pink-512.png : 512 px rounded square app icon exports
- dotify-favicon.svg : mark with slightly fatter dots, for small sizes
- dotify-favicon-ink-square.svg (+ 16/32/64/180 png) : the version that survives a browser tab

## Colours
- Pink #E6007A, dots
- Ink #0B0B12, clef and wordmark on light
- White #FFFFFF, clef and wordmark on dark

## Notes
- Clear space: keep at least one dot width of empty space around the mark.
- Minimum size: 24 px for the full mark, below that use the favicon file.
- The wordmark is set in Manrope ExtraBold, letter spacing -1. In the SVG lockups it is live text; outline it in a vector editor if the target machine has no Manrope.
