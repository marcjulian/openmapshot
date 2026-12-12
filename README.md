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

| Parameter  | Format                                     | Constraints                                                                                                                        |
| ---------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `style`    | OpenFreeMap style name                     | `liberty`, `bright`, `positron`, `dark`, `fiord`                                                                                   |
| `position` | `{lon},{lat},{zoom}[,{bearing}[,{pitch}]]` | `lon`: `-180..180`, `lat`: `-85.0511..85.0511`, `zoom`: `0..20`, `bearing`: `0..360` (default `0`), `pitch`: `0..60` (default `0`) |
| `size`     | `{width}x{height}[@2x].{format}`           | `width`, `height`: `64..1280`, optional `@2x` retina scale, `format`: `png`, `webp`, `jpeg`, `avif`                                |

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
| `HOST`                 | `0.0.0.0`                       | Bind host for the production Node server                         |
| `PORT`                 | `3000`                          | Bind port for the production Node server                         |

## Local Development

Requires Node.js 22+ and pnpm.

```bash
pnpm install
pnpm dev
```

Testing, linting, formatting, and typechecking:

```bash
pnpm test        # Run Vitest unit + Hamburg render integration tests
pnpm lint        # Run oxlint
pnpm fmt         # Format with oxfmt
pnpm fmt:check   # Check formatting with oxfmt
pnpm typecheck   # Run TypeScript typecheck
```

Build and run the production bundle locally:

```bash
pnpm build
node .output/server/index.mjs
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
