# Zudo Editor brand

Approved mark E33-E (Inset). The four text bars and right-hand cursor occupy
the inner 80 units of a 100-unit square. Keep the ten-unit margins intact.
The SVG symbol and horizontal lockup are transparent. The lockup uses outlined
Jost SemiBold 600 from https://github.com/google/fonts/tree/main/ofl/jost
with the accompanying SIL Open Font License. The font is not needed at runtime.

The SVG favicon uses `#111111`, or `#ffffff` under `prefers-color-scheme: dark`.
The PNG and ICO fallbacks keep a transparent backing and a near-black mark.

## Social card

[`source/social-card.svg`](source/social-card.svg) owns the approved 08-caret-rhythm
composition. It is a self-contained 1200 × 630 path-only SVG: charcoal `#191b1d`
background, the white Inset mark, the outlined lowercase `zudo-editor` wordmark,
and the caret-rhythm bars clipped at the outer edges. Both site locales share
the same opaque PNG at `public/img/social-card.png`.

Normal docs builds use the committed PNG and need none of the rendering tools.
To regenerate it, install the optional tools into a temporary directory and run
the renderer from `doc/`:

```sh
social_tools="$(mktemp -d)"
npm install --prefix "$social_tools" --no-save --package-lock=false \
  @resvg/resvg-js@2.6.2 sharp@0.35.6
NODE_PATH="$social_tools/node_modules" node brand/source/render-social-card.cjs
```

The renderer reads the SVG, rasterizes it at 3600 px wide with resvg, then uses
sharp to remove the alpha channel, resize to 1200 px wide and encode the opaque
PNG at compression level 9. Rendering writes only `public/img/social-card.png`.
