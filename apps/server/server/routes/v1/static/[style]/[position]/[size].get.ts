import { HTTPError, defineHandler } from 'nitro';
import { getValidatedQuery, getValidatedRouterParams } from 'nitro/h3';

import { renderStaticMap } from '../../../../../utils/renderer';
import { getStyleJson } from '../../../../../utils/styles';
import {
  createStaticMapParamsSchema,
  staticMapQuerySchema,
  type ParsedPosition,
  type ParsedSize,
} from '../../../../../utils/validation';
import {
  computeBoundsFromPoints,
  fitBoundsToViewport,
  type CameraState,
  type Padding,
} from '../../../../../utils/viewport';

const CACHE_CONTROL_HEADER = 'public, max-age=86400, immutable';

function validationError(path: string[], message: string): HTTPError {
  return new HTTPError({
    status: 400,
    statusText: 'Validation failed',
    message: 'Validation failed',
    data: {
      issues: [{ path, message }],
      message: 'Validation failed',
    },
  });
}

function resolveCamera(
  position: ParsedPosition,
  size: ParsedSize,
  padding: Padding,
  overlayPoints: readonly (readonly [number, number])[],
): CameraState {
  if (position.mode === 'center') {
    return {
      lon: position.lon,
      lat: position.lat,
      zoom: position.zoom,
      bearing: position.bearing,
      pitch: position.pitch,
    };
  }

  if (padding.left + padding.right >= size.width || padding.top + padding.bottom >= size.height) {
    throw validationError(
      ['padding'],
      `padding (${padding.top},${padding.right},${padding.bottom},${padding.left}) must be smaller than image dimensions (${size.width}x${size.height})`,
    );
  }

  if (position.mode === 'bbox') {
    return fitBoundsToViewport({
      bounds: position,
      width: size.width,
      height: size.height,
      padding,
    });
  }

  const bounds = computeBoundsFromPoints(overlayPoints);
  if (!bounds) {
    throw validationError(
      ['position'],
      'position "auto" requires at least one overlay (marker, path, or geojson)',
    );
  }

  return fitBoundsToViewport({
    bounds,
    width: size.width,
    height: size.height,
    padding,
  });
}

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
