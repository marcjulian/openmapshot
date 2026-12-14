import { defineConfig } from 'nitro';

export default defineConfig({
  preset: 'node-server',
  serverDir: './server',
  traceDeps: ['@maplibre/maplibre-gl-native*', 'sharp*'],
  experimental: {
    openAPI: true,
  },
  openAPI: {
    route: '/openapi.json',
    production: 'runtime',
    meta: {
      title: 'openmapshot API',
      description:
        'Fast, self-hosted static map image API with markers and paths, powered by OpenFreeMap.',
      version: '0.2.0',
    },
  },
  devServer: {
    // @maplibre/maplibre-gl-native posts render callbacks on uv_default_loop()
    // and crashes V8 if loaded inside a worker_threads worker ("node-worker").
    runner: 'node-process',
  },
});
