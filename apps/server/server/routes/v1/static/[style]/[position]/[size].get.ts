import { defineHandler } from 'nitro';
import { getValidatedQuery, getValidatedRouterParams } from 'nitro/h3';

import { RenderCapacityError } from '../../../../../utils/concurrency';
import { renderStaticMap } from '../../../../../utils/renderer';
import { resolveCamera } from '../../../../../utils/static-request';
import { getStyleJson } from '../../../../../utils/styles';
import { createStaticMapParamsSchema, staticMapQuerySchema } from '../../../../../utils/validation';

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

    const body = new Uint8Array(rendered.buffer);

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
