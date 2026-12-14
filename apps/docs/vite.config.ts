import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { fumadocsMdx } from 'fumadocs-mdx/vite';
import { nitro } from 'nitro/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 3001,
  },
  plugins: [
    fumadocsMdx(),
    tailwindcss(),
    tanstackStart({
      prerender: {
        enabled: true,
        // Skip server-rendered raw text/markdown endpoints during HTML prerender crawling.
        filter: ({ path }) => !/\.(md|txt)$/.test(path),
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
