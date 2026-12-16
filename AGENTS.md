# openmapshot

Monorepo for **openmapshot**, an open-source static map rendering API (Nitro v3 + MapLibre GL Native + OpenFreeMap) and zero-dependency TypeScript URL builder client.

## Workspace Layout

- `apps/server` (`@openmapshot/server`) — Nitro v3 Node.js static map API (see `apps/server/AGENTS.md`)
- `packages/client` (`@openmapshot/client`) — Zero-dependency `tsdown` TypeScript URL builder library (see `packages/client/AGENTS.md`)
- `examples/` — Rendered Hamburg example PNGs referenced in `README.md`
- `Dockerfile` — Multi-stage Ubuntu 24.04 + Node 24 + Mesa/Xvfb image building `@openmapshot/server`

## Package Management

- Uses `pnpm` workspaces (`apps/*`, `packages/*`) configured in `pnpm-workspace.yaml`.
- Always pin new dependencies to exact versions (no `^` or `~` ranges) in both workspace `package.json` files and `pnpm-workspace.yaml`'s `catalog:`.
- Put dependencies shared across workspaces (e.g. `typescript`, `vitest`) in `pnpm-workspace.yaml`'s `catalog:` and reference them with `"catalog:"`.
- Native build scripts (`@maplibre/maplibre-gl-native`, `sharp`) are explicitly approved via `allowBuilds` in `pnpm-workspace.yaml`.
- If a new workspace package is added, also copy its `package.json` in `Dockerfile` before `pnpm install --frozen-lockfile --filter @openmapshot/server...`.

## Code Style & Tooling

- Always import Zod as `import * as z from 'zod';`.
- Formatting: `oxfmt` (`.oxfmtrc.json`, single quotes, `printWidth: 100`).
- Linting: `oxlint` (`.oxlintrc.json`, `typescript`, `unicorn`, `oxc`, `vitest` plugins — avoid conditional `expect()` in tests).
- Keep API query/path parameters, defaults, and validation rules in sync between `apps/server`, `packages/client`, and `README.md`.

## Root Scripts

- `pnpm dev` — Start `@openmapshot/server` dev server
- `pnpm build` — Build all workspaces (`build:server`, `build:client` also available)
- `pnpm test` — Run Vitest suites across all workspaces
- `pnpm typecheck` — Run `tsc --noEmit` across all workspaces
- `pnpm lint` / `pnpm lint:fix` — Run `oxlint`
- `pnpm fmt` / `pnpm fmt:check` — Run `oxfmt`

<!-- BEGIN @tanstack/oracles (template 4) -->

## Oracle tests

This repository tests its design with `@tanstack/oracles`. An oracle
captures the code's design as laws and enforces them against an independent
model. Work oracle first, production second.

**Who owns what.** The laws belong to the people who maintain this
repository: what the code promises, the authority for each promise, and its
limits. Propose a law, but do not adopt or change one without their
approval. The production code that the oracles own is yours. Whenever you
change it, do a good job, not a minimal or lazy one: the fast, small,
elegant version, as an optimizing compiler for the oracle would write it.
Anything that keeps every oracle passing is allowed, so a big refactor is
fine when it makes the code better; the oracle is the review. Keep it in
proportion to the task: improve the code the work touches, and when you see
a larger win elsewhere, offer it instead of turning the task into a long
optimization project.

**How the work goes.**

- **Probe first.** Before you propose anything, call the real code with
  small scripts and show what they print. Every law and every finding comes
  with a probe that can be rerun.
- **Propose the laws, then build only the approved ones.** Each law is a
  "For every …" sentence with where its promise is written: the docs, a
  test, or a maintainer's decision. A question nobody has decided is fine:
  state it as a limit.
- **Red first, like TDD, but the oracle goes red.** A bug becomes a law and
  a history that fail on the unchanged code. Then fix production at once,
  and show the run going green.
- **Never weaken or quarantine an oracle:** no skip, no `test.fails`, no
  loosened expectation, no switch that turns a check off.
- **Build the strongest model the laws need.** Compare every observable
  result they speak about. The model states the rule a user relies on,
  never the code's algorithm, even when the docs describe that algorithm.
  Give each law a calibration: a wrong answer the check must reject.
- **Run the oracles only through the gap check, never Vitest alone.** It
  prints each test file's result first, then each gap as it is judged, and
  ends with one `oracle-gaps: done` line. A run
  can take minutes: start it in the background with output to a log at a
  path of its own (never a fixed path under `/tmp`), and read the new lines
  every few seconds, acting on a failure first. Stop a
  run only by the process ID you recorded, never by name.
- **Green is not done.** A gap is a change to the owned code that no law
  notices. There are no equivalent mutants: never call one equivalent.
  Widen the histories or the check until the oracle sees it, and keep going
  until a bug or a design question turns up.
- **Report classes of bugs:** the rule broken, and the measured share of
  generated inputs that break it. Never call one minor.

**Skills.**

- To explore an area of the code (or the whole repository), find where an
  oracle would help, or propose a new one, read
  `node_modules/@tanstack/oracles/skills/oracles-explore/SKILL.md` in full
  and follow it.
- Before you create or change an oracle, or change production code that an
  oracle owns, read `node_modules/@tanstack/oracles/skills/oracles-design/SKILL.md`
  in full and follow it.
- Before you review oracle work, read
  `node_modules/@tanstack/oracles/skills/oracles-review/SKILL.md` in full.
- Before you act on review findings, read
  `node_modules/@tanstack/oracles/skills/oracles-evaluate-review/SKILL.md`
  in full.
- Lint: not available here (repository uses `oxlint` with TypeScript 7.0.2; `@typescript-eslint/parser` does not support TypeScript 7 yet; run `pnpm lint` with `oxlint` instead).
- Typecheck each oracle file after you edit it (Vitest strips types without
  checking them).
- Oracle files: `packages/client/tests/**/*.oracle.ts`, `apps/server/tests/**/*.oracle.ts`.
  - Client gap check: `pnpm exec oracle-gaps --package packages/client --config vitest.oracle.config.ts --source src/index.ts,src/polyline.ts --seed 20261215`
  - Server gap check: `pnpm exec oracle-gaps --package apps/server --config vitest.oracle.config.ts --source server/utils/access.ts,server/utils/rate-limit.ts,server/utils/concurrency.ts,server/utils/paths.ts,server/utils/viewport.ts,server/utils/static-request.ts,server/utils/colors.ts,server/utils/validation.ts,server/utils/resource-cache.ts --seed 20261215 --pool threads`

<!-- END @tanstack/oracles -->
