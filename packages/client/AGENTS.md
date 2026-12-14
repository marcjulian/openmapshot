# @openmapshot/client

Lightweight, zero-dependency TypeScript client for building `openmapshot` static map image URLs, bundled with [tsdown](https://tsdown.dev/).

## Design Constraints

- **Zero runtime dependencies:** Do not add runtime packages (`dependencies` must stay empty). Keep bundle size minimal and tree-shakeable.
- **Pure & synchronous URL builder:** Never call `fetch` or rely on Node-only APIs (`node:*`). Must work identically in browsers, SSR, Node.js, Bun, Deno, and edge runtimes, returning `<img>`-ready URL strings synchronously.
- **Single root entry:** Export all public functions, constants, and types from `src/index.ts` (avoid unnecessary subpath exports unless introducing optional framework adapters).

## API & Parity Conventions

- Export both standalone helpers (`centered`, `bounded`, `automatic`) and the bound client factory (`createOpenMapShot({ baseUrl, ... })`).
- Keep all constants, defaults, validation limits, and query serialization strictly aligned with `apps/server` and `README.md`:
  - Styles (`MapStyle`): `liberty`, `bright`, `positron`, `dark`, `fiord`
  - Formats (`IMAGE_FORMATS`): `png`, `webp`, `jpeg`, `jpg`, `avif`
  - Dimensions: `64..maxDimension` (default `2048`), optional `hiDPI` (`@2x`)
  - Query params: `latlng`, `attribution` (omitted when default `'bottomright'`), `padding` (omitted when default `40`), `marker_color` (omitted on bare maps with no markers), repeatable `marker` (`lon,lat[,key:value,...]`, max `50`), repeatable `path` (`[stroke:...,width:...,fill:...]enc:<polyline>` or raw `lon,lat|...`, max `20`, iterative RDP auto-simplification under 8 KB)
- Validate all inputs eagerly and throw clear `TypeError` (invalid `baseUrl` / wrong option types) or `RangeError` (out-of-range coordinates, dimensions, colors, icons, caps).

## Scripts

- `pnpm build` — Build ESM bundle and `.d.mts` types with `tsdown` (`dts: true`, `exports: true`)
- `pnpm dev` — Watch mode (`tsdown --watch`)
- `pnpm typecheck` — Run `tsc --noEmit`
- `pnpm test` — Run Vitest unit tests (`tests/index.test.ts`)
