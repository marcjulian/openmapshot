/**
 * Regenerates the static map preview embedded in the landing page OG image
 * (`apps/docs/src/assets/hamburg-fiord-og.webp`).
 *
 * Usage:
 *   pnpm og:map                                      # renders locally via built @openmapshot/server
 *   OPENMAPSHOT_URL=http://localhost:3000 pnpm og:map # renders via a running server (POST /v1/static)
 *
 * Edit `OG_MAP_CONFIG` below to customize the style, framing, markers, or paths.
 * If you change `style` or dimensions, also update the viewport label in `apps/docs/src/lib/og.tsx`.
 */

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DOCS_ROOT = resolve(SCRIPT_DIR, '..');
const REPO_ROOT = resolve(DOCS_ROOT, '../..');
const OUTPUT_PATH = resolve(DOCS_ROOT, 'src/assets/hamburg-fiord-og.webp');
const SERVER_VALIDATION_CHUNK = resolve(
  REPO_ROOT,
  'apps/server/.output/server/_chunks/validation.mjs',
);

const OG_MAP_CONFIG = {
  style: 'fiord',
  position: 'auto',
  width: 640,
  height: 400,
  ratio: 2,
  format: 'webp',
  padding: 62,
  markers: [
    // Dark pin with yellow fg landmark icon (Rathaus)
    {
      lon: 9.9924,
      lat: 53.5503,
      shape: 'pin',
      color: '#111827',
      fg: '#facc15',
      size: 'lg',
      icon: 'landmark',
    },
    // White circle badge with brown fg coffee icon (Speicherstadt)
    {
      lon: 9.9978,
      lat: 53.5446,
      shape: 'circle',
      color: 'white',
      fg: '#92400e',
      size: 'lg',
      icon: 'coffee',
    },
    // Emerald circle badge with train icon (Hauptbahnhof)
    {
      lon: 10.0069,
      lat: 53.553,
      shape: 'circle',
      color: '#10b981',
      size: 'md',
      icon: 'train-front',
    },
    // Bare rose heart icon (Elbphilharmonie)
    {
      lon: 9.9841,
      lat: 53.5413,
      shape: 'none',
      color: '#f43f5e',
      size: 'lg',
      icon: 'heart',
    },
    // Bare sky-blue ship icon (Landungsbrücken)
    {
      lon: 9.9699,
      lat: 53.5459,
      shape: 'none',
      color: '#38bdf8',
      size: 'lg',
      icon: 'ship',
    },
    // Bare cyan sailboat icon (Binnenalster)
    {
      lon: 9.9958,
      lat: 53.5552,
      shape: 'none',
      color: '#7dd3fc',
      size: 'md',
      icon: 'sailboat',
    },
  ],
  paths: [],
};

async function renderViaHttp(baseUrl) {
  const endpoint = `${baseUrl.replace(/\/$/, '')}/v1/static`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(OG_MAP_CONFIG),
  });

  if (!response.ok) {
    throw new Error(`POST ${endpoint} failed with ${response.status}: ${await response.text()}`);
  }

  return Buffer.from(await response.arrayBuffer());
}

async function renderLocally() {
  if (!existsSync(SERVER_VALIDATION_CHUNK)) {
    throw new Error(
      `Built server not found at ${SERVER_VALIDATION_CHUNK}. Run "pnpm build:server" first, or set OPENMAPSHOT_URL to a running server.`,
    );
  }

  const { getStyleJson, renderStaticMap, resolveCamera, staticMapPostBodySchema } = await import(
    pathToFileURL(SERVER_VALIDATION_CHUNK).href
  );

  const payload = staticMapPostBodySchema.parse(OG_MAP_CONFIG);
  const overlayPoints = [
    ...payload.markers.map((marker) => [marker.lon, marker.lat]),
    ...payload.paths.flatMap((path) => path.coordinates),
  ];
  const camera = resolveCamera(payload.position, payload.size, payload.padding, overlayPoints);
  const styleJson = await getStyleJson(payload.style);
  const rendered = await renderStaticMap({
    style: styleJson,
    position: camera,
    size: payload.size,
    attribution: payload.attribution,
    markers: payload.markers,
    paths: payload.paths,
  });

  return rendered.buffer;
}

const serverUrl = process.env.OPENMAPSHOT_URL;
const buffer = serverUrl ? await renderViaHttp(serverUrl) : await renderLocally();

await mkdir(dirname(OUTPUT_PATH), { recursive: true });
await writeFile(OUTPUT_PATH, buffer);

console.log(
  `Saved OG map preview (${OG_MAP_CONFIG.style}, ${OG_MAP_CONFIG.width}x${OG_MAP_CONFIG.height}@${OG_MAP_CONFIG.ratio}x.${OG_MAP_CONFIG.format}, ${buffer.length} bytes) -> ${OUTPUT_PATH}`,
);
