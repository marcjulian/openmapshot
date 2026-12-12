import { defineConfig } from 'nitro';

export default defineConfig({
  preset: 'node-server',
  serverDir: './server',
  traceDeps: ['@maplibre/maplibre-gl-native*', 'sharp*'],
  devServer: {
    // @maplibre/maplibre-gl-native posts render callbacks on uv_default_loop()
    // and crashes V8 if loaded inside a worker_threads worker ("node-worker").
    runner: 'node-process',
  },
});
