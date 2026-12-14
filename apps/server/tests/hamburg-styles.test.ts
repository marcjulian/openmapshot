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

  it('renders Hamburg with 1 marker and 5 markers (auto-fit) and saves example PNGs', async () => {
    // 1 marker: Hamburg Rathaus (auto-fit -> single-point zoom 15)
    const singleParams = new URLSearchParams();
    singleParams.append('marker', '9.9924,53.5503,color:2563eb,size:lg,icon:landmark');
    const singleRes = await fetch(
      `${baseUrl}/v1/static/liberty/auto/800x500.png?${singleParams.toString()}`,
    );
    expect(singleRes.status).toBe(200);
    expect(singleRes.headers.get('content-type')).toBe('image/png');
    const singleBuf = Buffer.from(await singleRes.arrayBuffer());
    const singleMeta = await sharp(singleBuf).metadata();
    expect(singleMeta.width).toBe(800);
    expect(singleMeta.height).toBe(500);
    await writeFile(resolve(EXAMPLES_DIR, 'hamburg-marker-single.png'), singleBuf);

    // 5 markers: Hamburg landmarks with mixed colors, sizes, labels, dot, and Lucide icons
    const fiveParams = new URLSearchParams();
    fiveParams.set('padding', '60');
    fiveParams.append('marker', '9.9924,53.5503,color:red,size:lg,icon:landmark');
    fiveParams.append('marker', '9.9841,53.5413,color:2563eb,size:md,label:A');
    fiveParams.append('marker', '10.0069,53.5530,color:green,size:md,icon:train-front');
    fiveParams.append('marker', '9.9978,53.5446,color:orange,size:md,icon:coffee');
    fiveParams.append('marker', '9.9699,53.5459,color:purple,size:dot');

    const fiveRes = await fetch(
      `${baseUrl}/v1/static/liberty/auto/800x500.png?${fiveParams.toString()}`,
    );
    expect(fiveRes.status).toBe(200);
    expect(fiveRes.headers.get('content-type')).toBe('image/png');
    const fiveBuf = Buffer.from(await fiveRes.arrayBuffer());
    const fiveMeta = await sharp(fiveBuf).metadata();
    expect(fiveMeta.width).toBe(800);
    expect(fiveMeta.height).toBe(500);
    await writeFile(resolve(EXAMPLES_DIR, 'hamburg-markers-five.png'), fiveBuf);

    // 5 default markers: bare coordinates only (default #ef4444 red, md teardrop pin)
    const defaultParams = new URLSearchParams();
    defaultParams.set('padding', '60');
    defaultParams.append('marker', '9.9924,53.5503');
    defaultParams.append('marker', '9.9841,53.5413');
    defaultParams.append('marker', '10.0069,53.5530');
    defaultParams.append('marker', '9.9978,53.5446');
    defaultParams.append('marker', '9.9699,53.5459');

    const defaultRes = await fetch(
      `${baseUrl}/v1/static/liberty/auto/800x500.png?${defaultParams.toString()}`,
    );
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.headers.get('content-type')).toBe('image/png');
    const defaultBuf = Buffer.from(await defaultRes.arrayBuffer());
    const defaultMeta = await sharp(defaultBuf).metadata();
    expect(defaultMeta.width).toBe(800);
    expect(defaultMeta.height).toBe(500);
    await writeFile(resolve(EXAMPLES_DIR, 'hamburg-markers-default.png'), defaultBuf);

    // 5 markers with custom default marker_color=2563eb (blue) and 1 marker overriding to orange
    const customDefaultParams = new URLSearchParams();
    customDefaultParams.set('padding', '60');
    customDefaultParams.set('marker_color', '2563eb');
    customDefaultParams.append('marker', '9.9924,53.5503,color:orange');
    customDefaultParams.append('marker', '9.9841,53.5413');
    customDefaultParams.append('marker', '10.0069,53.5530');
    customDefaultParams.append('marker', '9.9978,53.5446');
    customDefaultParams.append('marker', '9.9699,53.5459');

    const customDefaultRes = await fetch(
      `${baseUrl}/v1/static/liberty/auto/800x500.png?${customDefaultParams.toString()}`,
    );
    expect(customDefaultRes.status).toBe(200);
    expect(customDefaultRes.headers.get('content-type')).toBe('image/png');
    const customDefaultBuf = Buffer.from(await customDefaultRes.arrayBuffer());
    const customDefaultMeta = await sharp(customDefaultBuf).metadata();
    expect(customDefaultMeta.width).toBe(800);
    expect(customDefaultMeta.height).toBe(500);
    await writeFile(resolve(EXAMPLES_DIR, 'hamburg-markers-custom-default.png'), customDefaultBuf);
  });
});
