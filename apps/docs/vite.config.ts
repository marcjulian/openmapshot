import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { fumadocsMdx } from 'fumadocs-mdx/vite';
import { nitro } from 'nitro/vite';
import { defineConfig } from 'vite';

const isCloudflare =
  process.env.NITRO_PRESET === 'cloudflare-module' ||
  Boolean(process.env.WORKERS_CI || process.env.CF_PAGES);

export default defineConfig({
  server: {
    port: 3001,
  },
  plugins: [
    fumadocsMdx({
      globalOptions: {
        mdxOptions: {
          remarkImageOptions: {
            useImport: false,
          },
        },
      },
    }),
    tailwindcss(),
    tanstackStart({
      prerender: {
        enabled: !isCloudflare,
        // Skip server-rendered text/markdown and static JSON endpoints during HTML prerender crawling.
        filter: ({ path }) => !/\.(md|txt|json)$/.test(path),
      },
    }),
    react(),
    // Auto-detects deployment provider (Cloudflare, Vercel, etc.) or defaults to Node locally.
    // Set NITRO_PRESET=cloudflare-module when deploying to Cloudflare Workers.
    nitro(),
  ],
  resolve: {
    tsconfigPaths: true,
    alias: {
      tslib: 'tslib/tslib.es6.js',
    },
  },
});
