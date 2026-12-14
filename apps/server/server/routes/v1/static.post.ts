import { HTTPError, defineHandler } from 'nitro';

import { RenderCapacityError } from '../../utils/concurrency';
import { renderStaticMap } from '../../utils/renderer';
import { createValidationError, resolveCamera, validationError } from '../../utils/static-request';
import { getStyleJson } from '../../utils/styles';
import { MAX_POST_BODY_BYTES, staticMapPostBodySchema } from '../../utils/validation';

async function readJsonBodyWithLimit(request: Request, maxBytes: number): Promise<unknown> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new HTTPError({
        status: 413,
        statusText: 'Payload Too Large',
        message: `Request body exceeds maximum size of ${maxBytes} bytes`,
      });
    }
  }

  if (!request.body) {
    throw validationError([], 'Request body must be a JSON object');
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new HTTPError({
          status: 413,
          statusText: 'Payload Too Large',
          message: `Request body exceeds maximum size of ${maxBytes} bytes`,
        });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const rawText = new TextDecoder('utf-8').decode(combined);
  if (!rawText.trim()) {
    throw validationError([], 'Request body must be a JSON object');
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw validationError([], 'Request body must be valid JSON');
  }
}

export default defineHandler(async (event) => {
  const rawBody = await readJsonBodyWithLimit(event.req, MAX_POST_BODY_BYTES);
  const parsed = staticMapPostBodySchema.safeParse(rawBody);

  if (!parsed.success) {
    throw createValidationError(
      parsed.error.issues.map((issue) => ({
        path: issue.path.filter(
          (segment): segment is string | number =>
            typeof segment === 'string' || typeof segment === 'number',
        ),
        message: issue.message,
      })),
    );
  }

  const payload = parsed.data;
  const overlayPoints: Array<readonly [number, number]> = [
    ...payload.markers.map((marker) => [marker.lon, marker.lat] as const),
    ...payload.paths.flatMap((path) => path.coordinates),
  ];
  const camera = resolveCamera(payload.position, payload.size, payload.padding, overlayPoints);

  try {
    const styleJson = await getStyleJson(payload.style);
    const rendered = await renderStaticMap({
      style: styleJson,
      position: camera,
      size: payload.size,
      attribution: payload.attribution,
      markers: payload.markers,
      paths: payload.paths,
    });

    const body = new Uint8Array(rendered.buffer);

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': rendered.contentType,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof RenderCapacityError) {
      return Response.json(
        {
          error: 'Service Unavailable',
          message: error.message,
        },
        {
          status: 503,
          headers: { 'Retry-After': String(error.retryAfterSeconds) },
        },
      );
    }
    console.error('[openmapshot] Render error:', error);
    return Response.json(
      {
        error: 'Failed to render static map',
        message: error instanceof Error ? error.message : 'Unknown render error',
      },
      { status: 500 },
    );
  }
});
