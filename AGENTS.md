# openmapshot

Monorepo for **openmapshot**, an open-source static map rendering API (Nitro v3 + MapLibre GL Native + OpenFreeMap) and zero-dependency TypeScript URL builder client.

## Workspace Layout

- `apps/server` (`@openmapshot/server`) — Nitro v3 Node.js static map API (see `apps/server/AGENTS.md`)
- `packages/client` (`@openmapshot/client`) — Zero-dependency `tsdown` TypeScript URL builder library (see `packages/client/AGENTS.md`)
- `examples/` — Rendered Hamburg example PNGs referenced in `README.md`
- `SPEC.md` — Architecture blueprint and phased roadmap; consult before adding new API or client features
- `Dockerfile` — Multi-stage Ubuntu 24.04 + Node 24 + Mesa/Xvfb image building `@openmapshot/server`

## Package Management

- Uses `pnpm` workspaces (`apps/*`, `packages/*`) configured in `pnpm-workspace.yaml`.
- Put dependencies shared across workspaces (e.g. `typescript`, `vitest`) in `pnpm-workspace.yaml`'s `catalog:` and reference them with `"catalog:"`.
- Native build scripts (`@maplibre/maplibre-gl-native`, `sharp`) are explicitly approved via `allowBuilds` in `pnpm-workspace.yaml`.
- If a new workspace package is added, also copy its `package.json` in `Dockerfile` before `pnpm install --frozen-lockfile --filter @openmapshot/server...`.

## Code Style & Tooling

- Always import Zod as `import * as z from 'zod';`.
- Formatting: `oxfmt` (`.oxfmtrc.json`, single quotes, `printWidth: 100`).
- Linting: `oxlint` (`.oxlintrc.json`, `typescript`, `unicorn`, `oxc`, `vitest` plugins — avoid conditional `expect()` in tests).
- Keep API query/path parameters, defaults, and validation rules in sync between `apps/server`, `packages/client`, and `SPEC.md`.

## Root Scripts

- `pnpm dev` — Start `@openmapshot/server` dev server
- `pnpm build` — Build all workspaces (`build:server`, `build:client` also available)
- `pnpm test` — Run Vitest suites across all workspaces
- `pnpm typecheck` — Run `tsc --noEmit` across all workspaces
- `pnpm lint` / `pnpm lint:fix` — Run `oxlint`
- `pnpm fmt` / `pnpm fmt:check` — Run `oxfmt`
