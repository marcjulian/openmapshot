# openmapshot

Minimal, open-source static map rendering API built with [Nitro.js](https://nitro.build) (Node.js preset), [`@maplibre/maplibre-gl-native`](https://github.com/maplibre/maplibre-native), [`sharp`](https://sharp.pixelplumbing.com/), and [OpenFreeMap](https://openfreemap.org/) vector tiles.

## Examples (Hamburg — `9.9937,53.5511,13`, `800x500.png`)

| Style      | Preview                                              |
| ---------- | ---------------------------------------------------- |
| `liberty`  | ![Hamburg - liberty](examples/hamburg-liberty.png)   |
| `bright`   | ![Hamburg - bright](examples/hamburg-bright.png)     |
| `positron` | ![Hamburg - positron](examples/hamburg-positron.png) |
| `dark`     | ![Hamburg - dark](examples/hamburg-dark.png)         |
| `fiord`    | ![Hamburg - fiord](examples/hamburg-fiord.png)       |

## API

### Render Static Map

```http
GET /v1/static/:style/:position/:size
```

| Parameter  | Format                                                                                     | Constraints                                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `style`    | OpenFreeMap style name                                                                     | `liberty`, `bright`, `positron`, `dark`, `fiord`                                                                                                                                                |
| `position` | `{lon},{lat},{zoom}[,{bearing},{pitch}]`, `{minLon},{minLat},{maxLon},{maxLat}`, or `auto` | Center (`lon`: `-180..180`, `lat`: `-85.0511..85.0511`, `zoom`: `0..20`, `bearing`: `0..360`, `pitch`: `0..60`), bounding box (`minLon < maxLon`, `minLat < maxLat`), or `auto` (fits overlays) |
| `size`     | `{width}x{height}[@2x].{format}`                                                           | `width`, `height`: `64..MAX_DIMENSION` (default `2048`), optional `@2x` retina scale, `format`: `png`, `webp`, `jpg`/`jpeg`, `avif`                                                             |

Query parameters:

| Parameter     | Values                                                              | Default       | Description                                                                           |
| ------------- | ------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------- |
| `latlng`      | `true` \| `false`                                                   | `false`       | Interpret `position` coordinates as `lat,lon` instead of `lon,lat`                    |
| `attribution` | `bottomright` \| `bottomleft` \| `topleft` \| `topright` \| `false` | `bottomright` | Corner for the `OpenFreeMap © OpenStreetMap` attribution badge, or `false` to disable |
| `padding`     | `{all}` or `{top},{right},{bottom},{left}` (px, `>= 0`)             | `40`          | Padding applied when fitting `bbox` or `auto` viewports                               |

Responses include `Content-Type` (`image/png`, `image/webp`, `image/jpeg`, or `image/avif`) and `Cache-Control: public, max-age=86400, immutable`.

### Health Check

```http
GET /health
```

Returns `{ "status": "ok" }`.

## Environment Variables

| Variable               | Default                         | Description                                                      |
| ---------------------- | ------------------------------- | ---------------------------------------------------------------- |
| `OPENFREEMAP_BASE_URL` | `https://tiles.openfreemap.org` | Base URL used to fetch `${OPENFREEMAP_BASE_URL}/styles/${style}` |
| `MAX_DIMENSION`        | `2048`                          | Maximum allowed logical image `width` and `height` (px)          |
| `HOST`                 | `0.0.0.0`                       | Bind host for the production Node server                         |
| `PORT`                 | `3000`                          | Bind port for the production Node server                         |

## Workspace Layout

- `apps/server` (`@openmapshot/server`) — Nitro v3 static map rendering API
- `packages/client` (`@openmapshot/client`) — Zero-dependency TypeScript URL builder library

## Local Development

Requires Node.js 22+ and pnpm.

```bash
pnpm install
pnpm dev
```

Testing, linting, formatting, and typechecking:

```bash
pnpm test        # Run Vitest unit + Hamburg render integration tests across workspace
pnpm lint        # Run oxlint
pnpm fmt         # Format with oxfmt
pnpm fmt:check   # Check formatting with oxfmt
pnpm typecheck   # Run TypeScript typecheck across workspace
```

Build and run the production server locally:

```bash
pnpm build
node apps/server/.output/server/index.mjs
```

> On headless Linux servers, wrap the Node command with `xvfb-run` (configured automatically in the `Dockerfile`).

## Docker

Build the Ubuntu 24.04 + Node.js 22 + Xvfb image:

```bash
docker build -t openmapshot .
```

Run the container:

```bash
docker run --rm -p 3000:3000 openmapshot
```

## Example Requests

```bash
# Standard PNG (Hamburg, liberty style)
curl -fsS "http://localhost:3000/v1/static/liberty/9.9937,53.5511,13/800x500.png" -o hamburg-liberty.png

# Retina @2x WebP with bearing and pitch
curl -fsS "http://localhost:3000/v1/static/bright/9.9937,53.5511,13,20,30/400x250@2x.webp" -o hamburg-bright.webp

# Health check
curl -fsS "http://localhost:3000/health"
```

## TypeScript Client (`packages/client`)

Use [`@openmapshot/client`](packages/client/README.md) to build typed static map URLs against your `openmapshot` domain:

```ts
import { MapStyle, bounded, centered, createOpenMapShot } from '@openmapshot/client';

const openmapshot = createOpenMapShot({
  baseUrl: 'https://maps.example.com',
});

const url = openmapshot.centered([9.9937, 53.5511], 13, {
  style: MapStyle.LIBERTY,
  width: 800,
  height: 500,
  hiDPI: true,
  format: 'avif',
});

const bboxUrl = openmapshot.bounded([9.85, 53.48, 10.12, 53.62], {
  style: MapStyle.POSITRON,
  padding: 40,
});

// Or standalone without creating a client instance
const standaloneUrl = centered([9.9937, 53.5511], 13, {
  baseUrl: 'https://maps.example.com',
  style: 'fiord',
});
const standaloneBbox = bounded([9.85, 53.48, 10.12, 53.62], {
  baseUrl: 'https://maps.example.com',
});
```
