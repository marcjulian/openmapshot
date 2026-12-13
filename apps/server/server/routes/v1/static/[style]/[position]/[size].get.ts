import { defineHandler } from 'nitro';
import { getValidatedQuery, getValidatedRouterParams } from 'nitro/h3';
import { renderStaticMap } from '../../../../../utils/renderer';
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

  try {
    const styleJson = await getStyleJson(style);
    const rendered = await renderStaticMap({
      style: styleJson,
      position,
      size,
      attribution: query.attribution,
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
