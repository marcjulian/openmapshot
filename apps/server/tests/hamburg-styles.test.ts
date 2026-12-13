import { type ChildProcess, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALLOWED_STYLES } from '../server/utils/validation';

const SERVER_ROOT = resolve(import.meta.dirname, '..');
const HAMBURG_POSITION = '9.9937,53.5511,13';
const EXAMPLES_DIR = resolve(SERVER_ROOT, '../../examples');

function getAvailablePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      if (!address || typeof address === 'string') {
        srv.close(() => reject(new Error('Could not determine free port')));
        return;
      }
      const { port } = address;
      srv.close(() => resolvePort(port));
    });
  });
}

async function waitForHealth(baseUrl: string): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) {
        return;
      }
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Nitro server at ${baseUrl} did not become ready in time`);
}

describe('static map API (Hamburg examples)', () => {
  let serverProcess: ChildProcess;
  let baseUrl: string;

  beforeAll(async () => {
    const port = await getAvailablePort();
    baseUrl = `http://127.0.0.1:${port}`;
    await mkdir(EXAMPLES_DIR, { recursive: true });

    const nitroBin = resolve(SERVER_ROOT, 'node_modules/.bin/nitro');
    serverProcess = spawn(nitroBin, ['serve', '--host=127.0.0.1', `--port=${port}`], {
      cwd: SERVER_ROOT,
      stdio: 'pipe',
    });

    await waitForHealth(baseUrl);
  });

  afterAll(async () => {
    if (!serverProcess || serverProcess.killed) {
      return;
    }
    await new Promise<void>((resolveExit) => {
      serverProcess.once('exit', () => resolveExit());
      serverProcess.kill('SIGTERM');
    });
  });

  it('returns ok from GET /health', async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: 'ok' });
  });

  it('returns 400 JSON for invalid parameters', async () => {
    const res = await fetch(`${baseUrl}/v1/static/unknown/${HAMBURG_POSITION}/800x500.png`);
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = (await res.json()) as {
      error: boolean;
      status: number;
      message: string;
      data: { issues: unknown[] };
    };
    expect(body.error).toBe(true);
    expect(body.status).toBe(400);
    expect(body.message).toBe('Validation failed');
    expect(body.data.issues.length).toBeGreaterThan(0);
  });

  it.each(ALLOWED_STYLES)('renders Hamburg in %s style and saves example PNG', async (style) => {
    const res = await fetch(`${baseUrl}/v1/static/${style}/${HAMBURG_POSITION}/800x500.png`);

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400, immutable');

    const buffer = Buffer.from(await res.arrayBuffer());
    const metadata = await sharp(buffer).metadata();
    expect(metadata.format).toBe('png');
    expect(metadata.width).toBe(800);
    expect(metadata.height).toBe(500);

    const outputPath = resolve(EXAMPLES_DIR, `hamburg-${style}.png`);
    await writeFile(outputPath, buffer);
  });

  it('renders Hamburg as @2x retina WebP, JPEG/JPG, and AVIF', async () => {
    const webpRes = await fetch(
      `${baseUrl}/v1/static/liberty/${HAMBURG_POSITION},20,30/400x250@2x.webp`,
    );
    expect(webpRes.status).toBe(200);
    expect(webpRes.headers.get('content-type')).toBe('image/webp');
    const webpMeta = await sharp(Buffer.from(await webpRes.arrayBuffer())).metadata();
    expect(webpMeta.format).toBe('webp');
    expect(webpMeta.width).toBe(800);
    expect(webpMeta.height).toBe(500);

    const jpgRes = await fetch(`${baseUrl}/v1/static/dark/${HAMBURG_POSITION}/400x250.jpg`);
    expect(jpgRes.status).toBe(200);
    expect(jpgRes.headers.get('content-type')).toBe('image/jpeg');
    const jpgMeta = await sharp(Buffer.from(await jpgRes.arrayBuffer())).metadata();
    expect(jpgMeta.format).toBe('jpeg');
    expect(jpgMeta.width).toBe(400);
    expect(jpgMeta.height).toBe(250);

    const avifRes = await fetch(`${baseUrl}/v1/static/fiord/${HAMBURG_POSITION}/400x250.avif`);
    expect(avifRes.status).toBe(200);
    expect(avifRes.headers.get('content-type')).toBe('image/avif');
    const avifMeta = await sharp(Buffer.from(await avifRes.arrayBuffer())).metadata();
    expect(avifMeta.format).toBe('heif');
    expect(avifMeta.compression).toBe('av1');
    expect(avifMeta.width).toBe(400);
    expect(avifMeta.height).toBe(250);
  });

  it('supports latlng=true, attribution corners/false, and minimum 64x64 dimensions', async () => {
    const latlngRes = await fetch(
      `${baseUrl}/v1/static/liberty/53.5511,9.9937,13/300x200.png?latlng=true&attribution=topleft`,
    );
    expect(latlngRes.status).toBe(200);
    expect(latlngRes.headers.get('content-type')).toBe('image/png');
    const latlngMeta = await sharp(Buffer.from(await latlngRes.arrayBuffer())).metadata();
    expect(latlngMeta.width).toBe(300);
    expect(latlngMeta.height).toBe(200);

    const noAttrRes = await fetch(
      `${baseUrl}/v1/static/positron/${HAMBURG_POSITION}/64x64.png?attribution=false`,
    );
    expect(noAttrRes.status).toBe(200);

    const tinyAttrRes = await fetch(`${baseUrl}/v1/static/positron/${HAMBURG_POSITION}/64x64.png`);
    expect(tinyAttrRes.status).toBe(200);
    const tinyMeta = await sharp(Buffer.from(await tinyAttrRes.arrayBuffer())).metadata();
    expect(tinyMeta.width).toBe(64);
    expect(tinyMeta.height).toBe(64);
  });

  it('renders Hamburg using bbox mode with padding and validates auto / oversized padding', async () => {
    const bboxRes = await fetch(
      `${baseUrl}/v1/static/liberty/9.85,53.48,10.12,53.62/800x500.png?padding=20,40,20,40`,
    );
    expect(bboxRes.status).toBe(200);
    expect(bboxRes.headers.get('content-type')).toBe('image/png');
    const bboxBuf = Buffer.from(await bboxRes.arrayBuffer());
    const bboxMeta = await sharp(bboxBuf).metadata();
    expect(bboxMeta.width).toBe(800);
    expect(bboxMeta.height).toBe(500);

    const badPaddingRes = await fetch(
      `${baseUrl}/v1/static/liberty/9.85,53.48,10.12,53.62/200x200.png?padding=100`,
    );
    expect(badPaddingRes.status).toBe(400);

    const autoNoOverlayRes = await fetch(`${baseUrl}/v1/static/liberty/auto/800x500.png`);
    expect(autoNoOverlayRes.status).toBe(400);
    const autoBody = (await autoNoOverlayRes.json()) as {
      error: boolean;
      status: number;
      data: { issues: Array<{ path: string[]; message: string }> };
    };
    expect(autoBody.error).toBe(true);
    expect(autoBody.status).toBe(400);
    expect(autoBody.data.issues[0]?.message).toContain('requires at least one overlay');
  });
});
