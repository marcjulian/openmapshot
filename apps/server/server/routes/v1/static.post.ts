import { HTTPError, defineHandler, defineRouteMeta } from 'nitro';

import { RenderCapacityError } from '../../utils/concurrency';
import { renderStaticMap } from '../../utils/renderer';
import { createValidationError, resolveCamera, validationError } from '../../utils/static-request';
import { getStyleJson } from '../../utils/styles';
import { MAX_POST_BODY_BYTES, staticMapPostBodySchema } from '../../utils/validation';

defineRouteMeta({
  openAPI: {
    tags: ['Static Maps'],
    summary: 'Render static map image (POST)',
    description:
      'Render a static map image from a JSON body up to 1 MB. Supports up to 500 markers and 100 paths. Responds with Cache-Control: no-store.',
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/StaticMapPostRequest' },
        },
      },
    },
    responses: {
      200: {
        description: 'Rendered static map image.',
        content: {
          'image/png': { schema: { type: 'string', format: 'binary' } },
          'image/webp': { schema: { type: 'string', format: 'binary' } },
          'image/jpeg': { schema: { type: 'string', format: 'binary' } },
          'image/avif': { schema: { type: 'string', format: 'binary' } },
        },
      },
      400: {
        description: 'Invalid JSON request body.',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
      401: { description: 'Missing or invalid API key.' },
      403: { description: 'Origin or Referer not permitted by ALLOWED_ORIGINS.' },
      413: { description: 'JSON payload exceeds 1 MB limit.' },
      429: { description: 'Per-IP rate limit exceeded.' },
      503: { description: 'Render queue saturated (MAX_CONCURRENT_RENDERS).' },
    },
    $global: {
      components: {
        securitySchemes: {
          BearerAuth: {
            type: 'http',
            scheme: 'bearer',
            description: 'Backend API key configured via API_KEY.',
          },
          ApiKeyAuth: {
            type: 'apiKey',
            in: 'header',
            name: 'X-API-Key',
            description: 'Alternative header for API_KEY.',
          },
        },
        schemas: {
          ErrorResponse: {
            type: 'object',
            properties: {
              error: { type: 'string' },
              message: { type: 'string' },
            },
          },
          CenterPosition: {
            type: 'object',
            required: ['lon', 'lat', 'zoom'],
            properties: {
              lon: { type: 'number', minimum: -180, maximum: 180 },
              lat: { type: 'number', minimum: -85.0511, maximum: 85.0511 },
              zoom: { type: 'number', minimum: 0, maximum: 20 },
              bearing: { type: 'number', minimum: 0, maximum: 360, default: 0 },
              pitch: { type: 'number', minimum: 0, maximum: 60, default: 0 },
            },
          },
          BoundsPosition: {
            type: 'object',
            required: ['minLon', 'minLat', 'maxLon', 'maxLat'],
            properties: {
              minLon: { type: 'number', minimum: -180, maximum: 180 },
              minLat: { type: 'number', minimum: -85.0511, maximum: 85.0511 },
              maxLon: { type: 'number', minimum: -180, maximum: 180 },
              maxLat: { type: 'number', minimum: -85.0511, maximum: 85.0511 },
            },
          },
          MarkerInput: {
            type: 'object',
            required: ['lon', 'lat'],
            properties: {
              lon: { type: 'number', minimum: -180, maximum: 180 },
              lat: { type: 'number', minimum: -85.0511, maximum: 85.0511 },
              color: { type: 'string' },
              fg: { type: 'string' },
              size: { type: 'string', enum: ['xs', 'dot', 'sm', 'md', 'lg'], default: 'md' },
              shape: { type: 'string', enum: ['pin', 'circle', 'none'], default: 'pin' },
              anchor: { type: 'string', enum: ['bottom', 'center'] },
              label: { type: 'string', pattern: '^[a-zA-Z0-9]{1,2}$' },
              icon: { type: 'string' },
            },
          },
          PathInput: {
            type: 'object',
            description: 'Specify either coordinates or encoded (not both).',
            properties: {
              coordinates: {
                type: 'array',
                minItems: 2,
                items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
              },
              encoded: { type: 'string', minLength: 1 },
              stroke: { type: 'string' },
              width: { type: 'number', minimum: 1, maximum: 20, default: 3 },
              fill: { type: 'string' },
            },
          },
          StaticMapPostRequest: {
            type: 'object',
            required: ['position'],
            properties: {
              style: {
                type: 'string',
                enum: ['liberty', 'bright', 'positron', 'dark', 'fiord'],
                default: 'liberty',
              },
              position: {
                oneOf: [
                  { type: 'string', enum: ['auto'] },
                  { $ref: '#/components/schemas/CenterPosition' },
                  { $ref: '#/components/schemas/BoundsPosition' },
                  { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 },
                ],
              },
              width: { type: 'integer', minimum: 64, maximum: 2048, default: 800 },
              height: { type: 'integer', minimum: 64, maximum: 2048, default: 600 },
              ratio: { type: 'integer', enum: [1, 2], default: 1 },
              format: {
                type: 'string',
                enum: ['png', 'webp', 'jpeg', 'jpg', 'avif'],
                default: 'png',
              },
              attribution: {
                oneOf: [
                  { type: 'string', enum: ['bottomright', 'bottomleft', 'topleft', 'topright'] },
                  { type: 'boolean', enum: [false] },
                ],
                default: 'bottomright',
              },
              padding: {
                oneOf: [
                  { type: 'integer', minimum: 0 },
                  {
                    type: 'array',
                    items: { type: 'integer', minimum: 0 },
                    minItems: 4,
                    maxItems: 4,
                  },
                ],
                default: 40,
              },
              markerColor: { type: 'string' },
              markers: {
                type: 'array',
                maxItems: 500,
                items: { $ref: '#/components/schemas/MarkerInput' },
              },
              paths: {
                type: 'array',
                maxItems: 100,
                items: { $ref: '#/components/schemas/PathInput' },
              },
            },
          },
        },
      },
    },
  },
});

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

    const body = new Uint8Array(
      rendered.buffer.buffer as ArrayBuffer,
      rendered.buffer.byteOffset,
      rendered.buffer.byteLength,
    );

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
