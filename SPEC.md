# openmapshot — Technical Specification

Architecture blueprint for `openmapshot`: a fast, self-hostable static map rendering API (Nitro v3 / `@maplibre/maplibre-gl-native` / `sharp` / `zod`) and zero-dependency TypeScript URL builder (`@openmapshot/client`).

---

## Workspace Architecture

```text
openmapshot/
├── apps/server/                  # @openmapshot/server (Nitro v3, node-server preset)
│   └── server/
│       ├── routes/
│       │   ├── health.get.ts
│       │   └── v1/
│       │       ├── static.post.ts                        # POST /v1/static (JSON payload)
│       │       └── static/[style]/[position]/[size].get.ts
│       └── utils/
│           ├── validation.ts     # Zod v4 schemas (params, query, POST body)
│           ├── static-request.ts # Shared camera resolution & validation error helpers
│           ├── styles.ts         # OpenFreeMap style fetch + in-memory cache
│           ├── viewport.ts       # Web Mercator bbox & auto-fit math
│           ├── markers.ts        # SVG pin/circle/bare/dot/Lucide -> sharp RGBA -> map.addImage
│           ├── paths.ts          # Polyline decoding & GeoJSON line/fill builders
│           ├── attribution.ts    # ODbL attribution SVG badge compositing
│           └── renderer.ts       # MapLibre Native render + sharp encode/composite
├── packages/client/              # @openmapshot/client (tsdown, zero runtime deps)
│   └── src/
│       ├── index.ts              # createOpenMapShot() + centered(), bounded(), automatic()
│       └── polyline.ts           # Iterative RDP simplifier + Google Polyline encoder (v1.0)
└── Dockerfile                    # Ubuntu 24.04 + Node 24 + Mesa/Xvfb multi-stage image
```

---

## 1. HTTP API Design

### Endpoints

| Method | Path                                | Purpose                                                |
| ------ | ----------------------------------- | ------------------------------------------------------ |
| `GET`  | `/health`                           | Liveness check returning `{ "status": "ok" }`          |
| `GET`  | `/v1/static/:style/:position/:size` | Cacheable static map image render                      |
| `POST` | `/v1/static`                        | JSON payload render mirroring `GET` for large overlays |

### Path Parameters

1. **`:style`** — Built-in OpenFreeMap styles:
   - `liberty` | `bright` | `positron` | `dark` | `fiord`
   - Fetched from `${OPENFREEMAP_BASE_URL}/styles/${style}` (default `https://tiles.openfreemap.org`) and cached in memory with in-flight request deduplication.

2. **`:position`** — Three mutually exclusive modes:
   - **Center:** `{lon},{lat},{zoom}` or `{lon},{lat},{zoom},{bearing},{pitch}`
     - Ranges: `lon` `-180..180`, `lat` `-85.0511..85.0511`, `zoom` `0..20`, `bearing` `0..360` (default `0`), `pitch` `0..60` (default `0`).
   - **Bounds (`bbox`):** `{minLon},{minLat},{maxLon},{maxLat}` (4 numbers; `minLat < maxLat`, `minLon !== maxLon`).
   - **Auto-fit:** `auto` — computes bounding box across all markers, paths, and GeoJSON features. Returns `400` if no overlays are present. Single-point bounds fall back to zoom `15`.

3. **`:size`** — `{width}x{height}[@2x].{format}`:
   - `width`, `height`: integers `64..MAX_DIMENSION` (`MAX_DIMENSION` env defaults to `2048`).
   - `@2x`: optional retina scale (`ratio: 2` in MapLibre Native, doubling pixel output dimensions).
   - `format`: `webp` (`image/webp`), `png` (`image/png`), `jpg` or `jpeg` (both aliased to `image/jpeg`), `avif` (`image/avif`).

### Query Parameters (`GET`)

| Param          | Values                                                                                                | Default                           | Notes                                                                                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `latlng`       | `true` \| `false`                                                                                     | `false`                           | When `true`, coordinate pairs in `position` (center/bbox), `marker`, and raw `path` coords use `lat,lon`. Google Encoded Polylines (`enc:`) remain `lat,lng` per spec. |
| `attribution`  | `bottomright` \| `bottomleft` \| `topleft` \| `topright` \| `false`                                   | `bottomright`                     | Composites a compact `OpenFreeMap © OpenStreetMap` badge onto the image via `sharp` for attribution & ODbL compliance.                                                 |
| `padding`      | `{all}` or `{top},{right},{bottom},{left}` (px, `>= 0`)                                               | `40`                              | Applied to `bbox` and `auto` viewport fitting. Rejected if total horizontal/vertical padding >= image size.                                                            |
| `before_layer` | MapLibre style layer ID                                                                               | _(none)_                          | Inserts path/GeoJSON layers below the specified style layer (e.g. below road/place labels).                                                                            |
| `marker_color` | 6-char hex without `#` or named preset (`red`, `blue`, `green`, `orange`, `purple`, `black`, `white`) | `ef4444` (`DEFAULT_MARKER_COLOR`) | Fallback color for all `marker` entries that omit `color:...` (per-marker `color:` overrides).                                                                         |
| `marker`       | Repeatable (`?marker=...&marker=...`)                                                                 | `[]`                              | See Section 2.                                                                                                                                                         |
| `path`         | Repeatable (`?path=...&path=...`)                                                                     | `[]`                              | See Section 2.                                                                                                                                                         |

### Response & Error Contract

- **Success (`200`):** Binary image body with `Content-Type` (`image/webp`, `image/png`, `image/jpeg`, `image/avif`) and `Cache-Control: public, max-age=86400, immutable` (on `GET`).
- **Validation error (`400`):** Structured JSON via H3 `getValidatedRouterParams` / `getValidatedQuery` (`{ error: true, status: 400, message: "Validation failed", data: { issues } }`).
- **Render error (`500`):** Clean JSON `{ error, message }`.

---

## 2. Overlays (Markers, Paths & GeoJSON)

### Markers (`?marker=...`, repeatable)

**Syntax:** `lon,lat[,key:value,...]` (or `lat,lon[,key:value,...]` when `latlng=true`).

Examples:

- `?marker=9.9937,53.5511`
- `?marker=9.9937,53.5511,color:2563eb,label:A,size:lg`
- `?marker=9.9937,53.5511,color:16a34a,icon:coffee`
- `?marker=9.9937,53.5511,shape:circle,color:white,fg:2563eb,icon:coffee`
- `?marker=9.9937,53.5511,shape:none,color:e11d48,size:lg,icon:heart`
- `?marker=9.9937,53.5511,color:orange,size:dot`

**Options:**

- `color`: 6-char hex without `#` (default `ef4444`) or named preset (`red`, `blue`, `green`, `orange`, `purple`, `black`, `white`). Sets the pin/circle fill color, or the bare icon/label color when `shape:none`.
- `fg`: Optional 6-char hex without `#` or named preset for the inner icon/label color (overrides automatic white/dark contrast inside `pin` and `circle` shapes).
- `shape`: `pin` (teardrop pin anchored at bottom-center, default), `circle` (circular badge anchored at center), or `none` (bare icon/label with no shell, anchored at center; requires `icon` or `label` and cannot be combined with `size:xs`/`dot`).
- `anchor`: Optional `bottom` or `center` override (defaults to `bottom` for `shape:pin` and `center` for `shape:circle`, `shape:none`, and `size:xs`/`dot`).
- `size`: `xs` / `dot` (12px circle dot), `sm` (24px pin / 22px circle / 20px bare), `md` (32px pin / 28px circle / 26px bare, default), `lg` (44px pin / 36px circle / 34px bare).
- `label`: 1–2 alphanumeric characters (XML-escaped; mutually exclusive with `icon`).
- `icon`: Bundled Lucide icon name from `lucide-static` (validated via `/^[a-z0-9-]+$/`; mutually exclusive with `label`).
- Cap: max `50` markers per request.

**Rendering Strategy (Native MapLibre Layers):**

1. Generate the teardrop pin, circle badge, bare icon/label, or circle dot SVG in memory, optionally embedding the 1–2 char label or inner `<path>` elements from `lucide-static`, scaled by `ratio` (`1` or `2`).
2. Rasterize SVG to a raw RGBA buffer via `sharp(svg).ensureAlpha().raw().toBuffer({ resolveWithObject: true })`.
3. Deduplicate identical `(shape, color, fg, size, label, icon)` variants per render and register via `map.addImage(id, raw, { width, height, pixelRatio: ratio })`.
4. Add a single GeoJSON `Point` FeatureCollection source and a MapLibre `symbol` layer (`icon-image: ['get', 'imageId']`, `icon-anchor: 'bottom'` for pins / `'center'` for dots, circles, and bare markers, `icon-allow-overlap: true`, `icon-ignore-placement: true`).
5. Result: `bearing`, `pitch`, `@2x`, and `before_layer` work natively in WebGL/Metal.

### Paths (`?path=...`, repeatable)

**Syntax:**

- Explicit coords: `[opt:val|...]lon1,lat1|lon2,lat2|...`
- Google Encoded Polyline: `[opt:val|...]enc:<polyline>`

Examples:

- `?path=stroke:2563eb|width:4|9.99,53.55|10.00,53.56|10.01,53.55`
- `?path=stroke:ef4444|width:3|fill:ef444433|enc:_p~iF~ps|U_ulLnnqC`

**Options:**

- `stroke`: hex (6 or 8-digit RGBA) or named color (default `#2563eb`).
- `width`: stroke width in px, `1..20` (default `3`).
- `fill`: optional hex (6 or 8-digit RGBA) or named color; when set and path has `>= 3` vertices, closes the ring and renders a MapLibre `fill` layer underneath the `line` layer.

**Rendering Strategy:**

- Decode coords / `enc:` polylines into GeoJSON `LineString` (and `Polygon` when `fill` is present), attach via `map.addSource()` + `map.addLayer()`, respecting `before_layer` when valid in the loaded style.

### Large Payloads (`POST /v1/static`)

Accepts `application/json` (up to `1 MB`, returning `413` if exceeded) mirroring all `GET` options (`style`, `position` as `'auto'` | `{ lon, lat, zoom, bearing?, pitch? }` | `{ minLon, minLat, maxLon, maxLat }` | `[minLon, minLat, maxLon, maxLat]`, `width`, `height`, `ratio`, `format`, `attribution`, `padding`, `markerColor`, `markers` up to `500`, `paths` up to `100`, with optional `#` prefix on JSON hex colors), bypassing the ~8 KB URL length limit. Returns `Cache-Control: no-store`.

_(Planned for v1.1+: full `geojson` (`simplestyle-spec`) payloads and `before_layer` ordering.)_

### Viewport Fitting (`bbox` & `auto`)

- Project `[minLon, minLat]` and `[maxLon, maxLat]` to normalized Web Mercator (`[0..1]`).
- Subtract `padding` (`top + bottom`, `left + right`) from logical `width`/`height`.
- Compute fractional `zoom = clamp(Math.min(zoomX, zoomY), 0, 20)` and Mercator-midpoint `center`, accounting for asymmetric padding offsets (`left - right`, `top - bottom`) so the target bounds sit centered inside the padded inner box.

### Security & Resource Limits

- **No unrestricted external URLs:** Never fetch arbitrary user-supplied URLs for styles or marker icons. External styles/icons require explicit opt-in env allowlists (disabled by default).
- **Safe icon resolution:** Lucide icons are loaded strictly from bundled `lucide-static` assets after matching `/^[a-z0-9-]+$/` (zero path traversal or SSRF).
- **Input & resource caps:** Enforce `MAX_DIMENSION` (default `2048`), max markers per request (e.g. `100`), max paths per request (e.g. `20`), max vertices per path (e.g. `10_000`), and max `POST` JSON payload size (e.g. `1 MB`). Always call `map.release()` in `finally`.

---

## 3. TypeScript Client (`packages/client`)

`@openmapshot/client` is a **zero-dependency, synchronous URL builder** (no `fetch`, works in browser, SSR, Node, Bun, Deno, and edge runtimes) that outputs `<img>`-ready URLs.

### Public API

Supports both a bound client factory (`createOpenMapShot({ baseUrl, defaultStyle?, defaultFormat?, defaultAttribution?, maxDimension? })`) and standalone helpers (`centered()`, `bounded()`, `automatic()` accepting `baseUrl` in options):

```ts
import { MapStyle, centered, createOpenMapShot } from '@openmapshot/client';

const openmapshot = createOpenMapShot({
  baseUrl: 'https://maps.example.com',
});

// 1. Center + zoom
openmapshot.centered([9.9937, 53.5511], 13, {
  style: MapStyle.LIBERTY,
  width: 800,
  height: 500,
  hiDPI: true,
  format: 'webp',
  bearing: 20,
  pitch: 30,
  attribution: 'bottomright',
  markers: [{ position: [9.9937, 53.5511], color: 'e11d48', icon: 'map-pin' }],
});

// 2. Explicit bounding box
openmapshot.bounded([9.85, 53.48, 10.12, 53.62], {
  style: MapStyle.POSITRON,
  padding: 40,
  paths: [{ coordinates: routeCoords, stroke: '2563eb', width: 4 }],
});

// 3. Auto-fit all overlays
openmapshot.automatic({
  style: MapStyle.BRIGHT,
  padding: [40, 40, 60, 40],
  markers: [{ position: [9.9937, 53.5511], color: 'e11d48', label: 'A' }],
  paths: [{ coordinates: routeCoords, stroke: '2563eb' }],
});

// Standalone helper (without a client instance)
centered([9.9937, 53.5511], 13, { baseUrl: 'https://maps.example.com', style: 'fiord' });
```

### Path Simplification & Encoding (`packages/client/src/polyline.ts`)

- **Iterative Ramer-Douglas-Peucker (~30 lines):** Stack-based (non-recursive) RDP simplifier to avoid call-stack overflow on long GPS/GeoJSON tracks, reducing vertex counts while preserving shape.
- **Google Encoded Polyline Encoder:** Encodes simplified coordinates into `enc:...` (precision `1e5`, `lat,lng` order per Google spec).
- **8 KB URL Budget:** Automatically uses `enc:...` for paths and can progressively tighten RDP tolerance when a generated URL exceeds the safe `GET` URL length budget (~8 KB), throwing a clear error if a payload still cannot fit in `GET` (guiding callers to `POST /v1/static`).

---

## 4. Environment Variables

| Variable               | Default                         | Description                                                          |
| ---------------------- | ------------------------------- | -------------------------------------------------------------------- |
| `OPENFREEMAP_BASE_URL` | `https://tiles.openfreemap.org` | Base URL for OpenFreeMap style JSON                                  |
| `MAX_DIMENSION`        | `2048`                          | Maximum allowed logical `width` and `height` (px)                    |
| `DEFAULT_MARKER_COLOR` | `ef4444`                        | Default marker color (6-char hex without `#` or named preset)        |
| `DEFAULT_PATH_COLOR`   | `2563eb`                        | Default path stroke color (6/8-char hex without `#` or named preset) |
| `HOST`                 | `0.0.0.0`                       | Bind host in production                                              |
| `PORT`                 | `3000`                          | Bind port in production                                              |

---

## 5. Phased Rollout

- **v0.1 (Current — Bare Map):**
  - `GET /v1/static/:style/:position/:size` (center/zoom/bearing/pitch), 5 OpenFreeMap styles with in-memory caching, `@2x`, `png`/`webp`/`jpg`/`jpeg`/`avif`, `MAX_DIMENSION`, `latlng`, `attribution` ODbL badge compositing via `sharp`, `/health`, monorepo workspace (`apps/server` + `packages/client` `createOpenMapShot()` & `centered()`), Docker + Xvfb, Vitest + `oxlint` + `oxfmt`.
- **v1.0 (Overlays & Full Client):**
  - `bbox` & `auto` position modes + `padding` viewport fitting.
  - Repeatable `marker` (teardrop/dot SVG, `color`, `size`, `label`, bundled `lucide-static` `icon` via `sharp` -> `map.addImage()` + `symbol` layer).
  - Repeatable `path` (`stroke`, `width`, `fill`, raw coords + `enc:` Google Encoded Polyline).
  - `@openmapshot/client`: `createOpenMapShot({ baseUrl })` + standalone `centered()`, `bounded()`, `automatic()`, iterative RDP simplifier + polyline encoder.
- **v1.1+ (Large Payloads & Layer Ordering):**
  - `POST /v1/static` with full GeoJSON (`simplestyle-spec`) support.
  - `before_layer` support for inserting paths/GeoJSON below road/place labels.
  - Optional env-allowlisted external styles/icons.
