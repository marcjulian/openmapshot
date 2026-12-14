<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg" />
    <img alt="openmapshot logo" src="assets/logo-light.svg" width="84" height="84" />
  </picture>
</p>

<h1 align="center">openmapshot</h1>

<p align="center">
  Fast, self-hosted static map image API with markers and paths, powered by <a href="https://openfreemap.org/">OpenFreeMap</a>.
</p>

Built with [Nitro.js](https://nitro.build) (Node.js preset), [`@maplibre/maplibre-gl-native`](https://github.com/maplibre/maplibre-native), [`sharp`](https://sharp.pixelplumbing.com/), and [OpenFreeMap](https://openfreemap.org/) vector tiles.

## Examples (Hamburg — `9.9937,53.5511,13`, `800x500.png`)

| Style      | Preview                                              |
| ---------- | ---------------------------------------------------- |
| `liberty`  | ![Hamburg - liberty](examples/hamburg-liberty.png)   |
| `bright`   | ![Hamburg - bright](examples/hamburg-bright.png)     |
| `positron` | ![Hamburg - positron](examples/hamburg-positron.png) |
| `dark`     | ![Hamburg - dark](examples/hamburg-dark.png)         |
| `fiord`    | ![Hamburg - fiord](examples/hamburg-fiord.png)       |

### Markers (Auto-Fit)

| Example                                                            | Preview                                                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| 1 marker (Lucide `landmark` icon, `auto`)                          | ![Hamburg - 1 marker](examples/hamburg-marker-single.png)                                |
| 5 markers (colors, `lg`/`md`/`dot`, label, Lucide icons, `auto`)   | ![Hamburg - 5 markers](examples/hamburg-markers-five.png)                                |
| 5 default markers (bare coordinates, default `#ef4444` `md` pin)   | ![Hamburg - 5 default markers](examples/hamburg-markers-default.png)                     |
| 5 markers with `marker_color=2563eb` and 1 `color:orange` override | ![Hamburg - 5 markers custom default color](examples/hamburg-markers-custom-default.png) |
| Marker shapes (`pin`, `circle`, bare `none`) & custom `fg` colors  | ![Hamburg - marker shapes and fg](examples/hamburg-markers-shapes.png)                   |
| Repeatable paths (route + filled polygon) with start/end markers   | ![Hamburg - route and polygon paths](examples/hamburg-path-route.png)                    |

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

| Parameter      | Values                                                                                               | Default       | Description                                                                                                                                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `latlng`       | `true` \| `false`                                                                                    | `false`       | Interpret `position` coordinates as `lat,lon` instead of `lon,lat`                                                                                                                                           |
| `attribution`  | `bottomright` \| `bottomleft` \| `topleft` \| `topright` \| `false`                                  | `bottomright` | Corner for the `OpenFreeMap © OpenStreetMap` attribution badge, or `false` to disable                                                                                                                        |
| `padding`      | `{all}` or `{top},{right},{bottom},{left}` (px, `>= 0`)                                              | `40`          | Padding applied when fitting `bbox` or `auto` viewports                                                                                                                                                      |
| `marker_color` | 6-char hex without `#` or named color (`red`, `blue`, `green`, `orange`, `purple`, `black`, `white`) | `ef4444`      | Default color for markers without `color:...` (overridden per marker; configurable via `DEFAULT_MARKER_COLOR`)                                                                                               |
| `marker`       | Repeatable: `{lon},{lat}[,color:...,fg:...,size:...,shape:...,anchor:...,label:...\|icon:...]`       | `[]`          | Up to 50 markers: 6-char hex or named `color` and optional `fg`, `size` (`xs`/`dot`, `sm`, `md`, `lg`), `shape` (`pin`, `circle`, `none`), `anchor` (`bottom`, `center`), 1–2 char `label`, or Lucide `icon` |
| `path`         | Repeatable: `[stroke:...,width:...,fill:...]lon1,lat1\|lon2,lat2\|...` or `...\|enc:<polyline>`      | `[]`          | Up to 20 paths/polygons: 6/8-char hex or named `stroke`/`fill`, `width` (`1..20`), raw coords or Google Encoded Polyline (`enc:`)                                                                            |

Responses include `Content-Type` (`image/png`, `image/webp`, `image/jpeg`, or `image/avif`) and `Cache-Control: public, max-age=86400, immutable`.

### Render Static Map (POST — Large Overlays)

```http
POST /v1/static
Content-Type: application/json
```

Accepts a JSON body (up to `1 MB`) mirroring all `GET` options (`style`, `position` as `"auto"` | `{ lon, lat, zoom, bearing?, pitch? }` | `{ minLon, minLat, maxLon, maxLat }` | `[minLon, minLat, maxLon, maxLat]`, `width`, `height`, `ratio`, `format`, `attribution`, `padding`, `markerColor`, up to `500` `markers`, up to `100` `paths`). Hex colors in JSON accept an optional leading `#`. Responds with the binary image and `Cache-Control: no-store`.

### Health Check

```http
GET /health
```

Returns `{ "status": "ok" }`.

### OpenAPI Specification

```http
GET /openapi.json
```

Returns the OpenAPI 3.1.0 specification generated by Nitro (with interactive API explorers at `/_scalar` and `/_swagger`).

## Environment Variables

| Variable                 | Default                         | Description                                                                                                                                      |
| ------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `OPENFREEMAP_BASE_URL`   | `https://tiles.openfreemap.org` | Base URL used to fetch `${OPENFREEMAP_BASE_URL}/styles/${style}`                                                                                 |
| `MAX_DIMENSION`          | `2048`                          | Maximum allowed logical image `width` and `height` (px)                                                                                          |
| `DEFAULT_MARKER_COLOR`   | `ef4444`                        | Instance-wide default marker color (6-char hex without `#` or named preset)                                                                      |
| `DEFAULT_PATH_COLOR`     | `2563eb`                        | Instance-wide default path stroke color (6/8-char hex without `#` or named preset)                                                               |
| `ALLOWED_ORIGINS`        | _(unset — open)_                | Comma-separated allowed `Origin`/`Referer` hostnames or subdomain wildcards (e.g. `kiek.co,*.kiek.co`); rejects missing/unlisted origins (`403`) |
| `API_KEY`                | _(unset — open)_                | Optional secret checked via `Authorization: Bearer <key>` or `X-API-Key`; bypasses `ALLOWED_ORIGINS` for backend calls (`401` if sole auth)      |
| `RATE_LIMIT_MAX`         | `0` _(disabled)_                | Maximum `/v1/static` requests per IP within `RATE_LIMIT_WINDOW_MS` (`429` + `Retry-After` when exceeded)                                         |
| `RATE_LIMIT_WINDOW_MS`   | `60000`                         | Rate-limit window duration in milliseconds (`>= 1000`)                                                                                           |
| `TRUST_PROXY`            | `false`                         | Set to `true` behind a reverse proxy (Caddy/Nginx/Cloudflare) to read client IPs from `X-Forwarded-For`                                          |
| `MAX_CONCURRENT_RENDERS` | `4`                             | Maximum concurrent MapLibre GL Native renders (`1..64`); overflows beyond the bounded queue return `503` + `Retry-After`                         |
| `HOST`                   | `0.0.0.0`                       | Bind host for the production Node server                                                                                                         |
| `PORT`                   | `3000`                          | Bind port for the production Node server                                                                                                         |

### Production Security & Rate Limiting

To restrict browser `<img>` / `fetch` usage to specific domains (like MapTiler's Allowed HTTP Origins) while allowing backend `POST` calls and capping render load:

```bash
docker run --rm -p 3000:3000 \
  -e ALLOWED_ORIGINS="kiek.co,*.kiek.co" \
  -e API_KEY="your-backend-secret" \
  -e RATE_LIMIT_MAX="60" \
  -e TRUST_PROXY="true" \
  -e MAX_CONCURRENT_RENDERS="4" \
  ghcr.io/marcjulian/openmapshot:main
```

- `/health` always remains accessible for container/load-balancer healthchecks.
- Browser requests from `kiek.co`, `app.kiek.co`, or `map.kiek.co` are validated via `Origin` / `Referer` (ensure your site does not send `Referrer-Policy: no-referrer`).
- Server-to-server requests pass `Authorization: Bearer your-backend-secret` (or `X-API-Key`) to authenticate without a `Referer` header.

## Workspace Layout

- `apps/server` (`@openmapshot/server`) — Nitro v3 static map rendering API
- `packages/client` (`@openmapshot/client`) — Zero-dependency TypeScript URL builder library

## Local Development

Requires Node.js 24+ and pnpm.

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

Run the prebuilt image from GitHub Container Registry:

```bash
docker run --rm -p 3000:3000 ghcr.io/marcjulian/openmapshot:main
```

Or build the Ubuntu 24.04 + Node.js 24 + Xvfb image locally:

```bash
docker build -t openmapshot .
docker run --rm -p 3000:3000 openmapshot
```

## Example Requests

```bash
# Standard PNG (Hamburg, liberty style)
curl -fsS "http://localhost:3000/v1/static/liberty/9.9937,53.5511,13/800x500.png" -o hamburg-liberty.png

# Retina @2x WebP with bearing and pitch
curl -fsS "http://localhost:3000/v1/static/bright/9.9937,53.5511,13,20,30/400x250@2x.webp" -o hamburg-bright.webp

# Auto-fit 3 markers with hex/named colors, label, and Lucide icon
curl -fsS -G "http://localhost:3000/v1/static/liberty/auto/800x500.png" \
  --data-urlencode "padding=60" \
  --data-urlencode "marker=9.9924,53.5503,color:red,size:lg,icon:landmark" \
  --data-urlencode "marker=9.9841,53.5413,color:2563eb,size:md,label:A" \
  --data-urlencode "marker=9.9978,53.5446,color:16a34a,icon:coffee" \
  -o hamburg-markers.png

# Auto-fit markers with shapes (pin, circle, bare none) and custom fg colors
curl -fsS -G "http://localhost:3000/v1/static/liberty/auto/800x500.png" \
  --data-urlencode "padding=65" \
  --data-urlencode "marker=9.9924,53.5503,shape:pin,color:111827,fg:facc15,size:lg,icon:landmark" \
  --data-urlencode "marker=9.9978,53.5446,shape:circle,color:white,fg:92400e,size:lg,icon:coffee" \
  --data-urlencode "marker=9.9841,53.5413,shape:none,color:e11d48,size:lg,icon:heart" \
  -o hamburg-markers-shapes.png

# Auto-fit route path + filled polygon + start/end markers
curl -fsS -G "http://localhost:3000/v1/static/liberty/auto/800x500.png" \
  --data-urlencode "padding=55" \
  --data-urlencode "path=stroke:2563eb|width:4|9.9699,53.5459|9.9841,53.5413|9.9978,53.5446|9.9924,53.5503|10.0069,53.5530" \
  --data-urlencode "path=stroke:16a34a|width:2|fill:16a34a33|9.9931523,53.5575873|9.997442,53.5569182|10.0008211,53.5556228|9.997442,53.5533592|9.9949736,53.5519355|9.9924334,53.5536297|9.9907798,53.5545266|9.9931523,53.5575873" \
  --data-urlencode "marker=9.9699,53.5459,color:16a34a,label:S" \
  --data-urlencode "marker=10.0069,53.5530,color:ef4444,label:E" \
  -o hamburg-path-route.png

# POST /v1/static with JSON markers and paths
curl -fsS -X POST "http://localhost:3000/v1/static" \
  -H "Content-Type: application/json" \
  -d '{
    "style": "liberty",
    "position": "auto",
    "width": 800,
    "height": 500,
    "format": "webp",
    "padding": 60,
    "markers": [
      { "lon": 9.9924, "lat": 53.5503, "color": "#111827", "fg": "#facc15", "size": "lg", "icon": "landmark" },
      { "lon": 9.9841, "lat": 53.5413, "shape": "none", "color": "#e11d48", "size": "lg", "icon": "heart", "anchor": "bottom" }
    ],
    "paths": [
      { "coordinates": [[9.9699, 53.5459], [9.9841, 53.5413], [9.9924, 53.5503]], "stroke": "#2563eb", "width": 4 }
    ]
  }' \
  -o hamburg-post.webp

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

const markersUrl = openmapshot.automatic({
  style: MapStyle.LIBERTY,
  padding: 60,
  markers: [
    { position: [9.9924, 53.5503], color: 'red', size: 'lg', icon: 'landmark' },
    { position: [9.9841, 53.5413], color: '2563eb', label: 'A' },
    { position: [9.9978, 53.5446], color: '16a34a', icon: 'coffee' },
  ],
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
