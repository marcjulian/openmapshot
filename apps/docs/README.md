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

- `/llms.txt` — Page index for LLMs and coding agents
- `/llms-full.txt` — Consolidated Markdown dump of all docs pages
- `/docs.md` & `/docs/<slug>.md` — Processed Markdown per page
- `Accept: text/markdown` — Automatic content negotiation on `/docs/*` routes

## Deploying to Cloudflare

Nitro auto-detects Cloudflare deployments, or you can set the preset explicitly:

```bash
NITRO_PRESET=cloudflare-module pnpm build:docs
```
