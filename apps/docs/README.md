# @openmapshot/docs

Documentation and marketing website for [OpenMapShot](https://github.com/marcjulian/openmapshot), built with [Fumadocs](https://fumadocs.dev) on [TanStack Start](https://tanstack.com/start).

## Development

From the repository root:

```bash
pnpm dev:docs
```

Runs on [http://localhost:3001](http://localhost:3001) (leaving port `3000` free for `@openmapshot/server`).

## Build & Preview

```bash
pnpm build:docs
pnpm preview:docs
```

## AI & Markdown Endpoints

- `/llms.txt`: Page index for LLMs and coding agents
- `/llms-full.txt`: Consolidated Markdown dump of all docs pages
- `/docs.md` & `/docs/<slug>.md`: Processed Markdown per page
- `Accept: text/markdown`: Automatic content negotiation on `/docs/*` routes

## Deploying to Cloudflare Workers

`apps/docs/wrangler.jsonc` configures the Worker (`openmapshot-docs`, `nodejs_compat`, observability), and Nitro's `cloudflare-module` preset merges it into `.output/server/wrangler.json` with the static assets and Takumi WASM bundle.

### Cloudflare Dashboard (Workers Git Integration)

In **Workers & Pages -> Create -> Import a repository**:

- **Root directory:** `/` (monorepo root so `@openmapshot/client` resolves)
- **Build command:**
  ```bash
  pnpm --filter @openmapshot/client build && pnpm --filter @openmapshot/docs build:cf
  ```
- **Deploy command:**
  ```bash
  pnpm --filter @openmapshot/docs deploy:cf
  ```
- **Non-production branch deploy command (PR previews):**
  ```bash
  pnpm --filter @openmapshot/docs deploy:preview
  ```
- **Environment variables:** `NODE_VERSION=24`

### Manual CLI Deploy & Local Worker Preview

```bash
pnpm build:client
pnpm --filter @openmapshot/docs build:cf

# Local Cloudflare Worker preview (workerd)
pnpm --filter @openmapshot/docs preview:cf

# Upload a preview version (non-production)
pnpm --filter @openmapshot/docs deploy:preview

# Deploy to production
pnpm --filter @openmapshot/docs deploy:cf
```
