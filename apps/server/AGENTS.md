# @openmapshot/server

This is a [Nitro](https://nitro.build) v3 server app (built on H3 v2, `node-server` preset) that renders static map images from OpenFreeMap vector tiles using `@maplibre/maplibre-gl-native`, `sharp`, `zod`, and `lucide-static`.

Nitro v3 differs significantly from v2: read https://nitro.build/llms.txt (especially `docs/utils.md` and `docs/migration.md`) when unsure.

## Nitro v3 / H3 v2 Conventions

- `server/` is `serverDir` (`routes/`, `utils/`, `middleware/`, `plugins/`, `assets/`). File paths map to URLs: `server/routes/v1/static/[style]/[position]/[size].get.ts` → `GET /v1/static/:style/:position/:size`.
- **No auto-imports:** import `defineHandler`, `HTTPError`, etc. from `'nitro'`; H3 helpers (`getValidatedRouterParams`, `getValidatedQuery`, `getRouterParam`, `getQuery`) from `'nitro/h3'`; local utilities from `'../utils/...'` using relative paths.
- Handlers receive an H3 v2 event (`event.req` is a web `Request`, `event.url` a `URL`) and return JSON, a string, or a `Response`.
- Always import Zod as `import * as z from 'zod';` and validate inputs via H3's Standard Schema helpers (`getValidatedQuery`, `getValidatedRouterParams`).
- Read environment variables exclusively through the Zod-validated singleton `server/utils/env.ts` (`OPENFREEMAP_BASE_URL`, `MAX_DIMENSION`, `DEFAULT_MARKER_COLOR`, `DEFAULT_PATH_COLOR`, `ALLOWED_ORIGINS`, `API_KEY`, `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS`, `TRUST_PROXY`, `MAX_CONCURRENT_RENDERS`) — never scatter raw `process.env` reads across handlers/utils.

## MapLibre Native & Sharp Gotchas

- **Dev runner:** Keep `devServer: { runner: 'node-process' }` in `nitro.config.ts`. The default `'node-worker'` (`worker_threads`) crashes V8 because `mbgl.node` dispatches `NodeMap::renderFinished()` on the main thread's `uv_default_loop()`.
- **Native dependency tracing:** Keep `traceDeps: ['@maplibre/maplibre-gl-native*', 'sharp*']` in `nitro.config.ts` so `nitro build` includes the native `.node` binaries in `.output/server/node_modules/`.
- **Memory & cache safety:**
  - Always `structuredClone(style)` before calling `map.load(style)` so the shared in-memory style cache in `server/utils/styles.ts` is never mutated.
  - Always `await` the `map.render(...)` promise inside `try` and call `map.release()` in `finally`.
- **Alpha channels:** `map.render()` outputs **premultiplied** RGBA (`sharp(rawBuffer, { raw: { width, height, channels: 4, premultiplied: true } })`). `map.addImage(id, data, { width, height, pixelRatio })` takes 3 arguments with **unpremultiplied** RGBA from `sharp(...).ensureAlpha().raw().toBuffer({ resolveWithObject: true })`.
- **Headless Linux:** Requires `xvfb-run` with `+extension GLX`, `LIBGL_ALWAYS_SOFTWARE=1`, Mesa runtime libs, and `fonts-dejavu-core` (for `sharp`/`librsvg` SVG text rendering).

## Security & Assets

- Load Lucide marker icons strictly from bundled `lucide-static/icon-nodes.json` after validating `/^[a-z0-9-]+$/`. Never fetch arbitrary user-supplied URLs for styles or icons and never read filesystem paths derived from user input.
- Escape any user-supplied text (e.g. marker `label`) before interpolating into SVG strings.

## Scripts & Testing

- `pnpm dev` / `pnpm build` (outputs `.output/server/index.mjs`) / `pnpm preview`
- `npx nitro fetch /health` sends a single request against sources without building; `npx nitro serve` starts from sources.
- `pnpm test` runs Vitest: offline unit suites (`tests/env.test.ts`, `tests/validation.test.ts`, `tests/viewport.test.ts`) and live rendering integration tests (`tests/hamburg-styles.test.ts`, which also refreshes `../../examples/hamburg-*.png`).
