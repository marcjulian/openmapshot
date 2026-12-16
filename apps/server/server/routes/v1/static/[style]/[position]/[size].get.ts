import { defineHandler, defineRouteMeta } from 'nitro';
import { getValidatedQuery, getValidatedRouterParams } from 'nitro/h3';

import { RenderCapacityError } from '../../../../../utils/concurrency';
import { renderStaticMap } from '../../../../../utils/renderer';
import { resolveCamera } from '../../../../../utils/static-request';
import { getStyleJson } from '../../../../../utils/styles';
import { createStaticMapParamsSchema, staticMapQuerySchema } from '../../../../../utils/validation';

defineRouteMeta({
  openAPI: {
    tags: ['Static Maps'],
    summary: 'Render static map image (GET)',
    description:
      'Render a cacheable static map image using path and query parameters. Supports up to 50 markers and 20 paths. Responds with Cache-Control: public, max-age=86400, immutable.',
    parameters: [
      {
        name: 'style',
        in: 'path',
        required: true,
        description: 'OpenFreeMap vector map style name.',
        schema: {
          type: 'string',
          enum: ['liberty', 'bright', 'positron', 'dark', 'fiord'],
        },
      },
      {
        name: 'position',
        in: 'path',
        required: true,
        description:
          'Viewport: {lon},{lat},{zoom}[,{bearing},{pitch}], {minLon},{minLat},{maxLon},{maxLat}, or auto (fits overlays).',
        schema: { type: 'string' },
      },
      {
        name: 'size',
        in: 'path',
        required: true,
        description:
          'Output dimensions and format as {width}x{height}[@2x].{format} (64..MAX_DIMENSION px; png, webp, jpg/jpeg, avif).',
        schema: { type: 'string' },
      },
      {
        name: 'latlng',
        in: 'query',
        description: 'Interpret coordinates as lat,lon instead of lon,lat.',
        schema: { type: 'string', enum: ['true', 'false'], default: 'false' },
      },
      {
        name: 'attribution',
        in: 'query',
        description:
          'Corner for the OpenFreeMap © OpenStreetMap attribution badge, or false to disable.',
        schema: {
          type: 'string',
          enum: ['bottomright', 'bottomleft', 'topleft', 'topright', 'false'],
          default: 'bottomright',
        },
      },
      {
        name: 'padding',
        in: 'query',
        description:
          'Padding in px for bbox/auto viewports ({all} or {top},{right},{bottom},{left}).',
        schema: { type: 'string', default: '40' },
      },
      {
        name: 'marker_color',
        in: 'query',
        description:
          'Default marker color: 6-char hex without # or named preset (red, blue, green, orange, purple, black, white).',
        schema: { type: 'string', default: 'ef4444' },
      },
      {
        name: 'marker',
        in: 'query',
        description:
          'Repeatable marker (up to 50): {lon},{lat}[,color:...,fg:...,size:...,shape:...,anchor:...,label:...|icon:...].',
        schema: { type: 'array', maxItems: 50, items: { type: 'string' } },
      },
      {
        name: 'path',
        in: 'query',
        description:
          'Repeatable path or polygon (up to 20): [stroke:...,width:...,fill:...]lon1,lat1|lon2,lat2|... or ...|enc:<polyline>.',
        schema: { type: 'array', maxItems: 20, items: { type: 'string' } },
      },
    ],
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
        description: 'Invalid path or query parameters.',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
      401: { description: 'Missing or invalid API key.' },
      403: { description: 'Origin or Referer not permitted by ALLOWED_ORIGINS.' },
      429: { description: 'Per-IP rate limit exceeded.' },
      503: { description: 'Render queue saturated (MAX_CONCURRENT_RENDERS).' },
    },
  },
});

const CACHE_CONTROL_HEADER = 'public, max-age=86400, immutable';

export default defineHandler(async (event) => {
  const query = await getValidatedQuery(event, staticMapQuerySchema);
  const { style, position, size } = await getValidatedRouterParams(
    event,
    createStaticMapParamsSchema({ latlng: query.latlng }),
    { decode: true },
  );

  const overlayPoints: Array<readonly [number, number]> = [
    ...query.markers.map((marker) => [marker.lon, marker.lat] as const),
    ...query.paths.flatMap((path) => path.coordinates),
  ];
  const camera = resolveCamera(position, size, query.padding, overlayPoints);

  try {
    const styleJson = await getStyleJson(style);
    const rendered = await renderStaticMap({
      style: styleJson,
      position: camera,
      size,
      attribution: query.attribution,
      markers: query.markers,
      paths: query.paths,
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
        'Cache-Control': CACHE_CONTROL_HEADER,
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
