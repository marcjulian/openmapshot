import mbgl from '@maplibre/maplibre-gl-native';
import sharp from 'sharp';

import { createAttributionOverlay } from './attribution';
import { buildMarkersGeoJson, rasterizeMarkerImages } from './markers';
import type { StyleJSON } from './styles';
import type { AttributionOption, ImageFormat, ParsedMarker, ParsedSize } from './validation';
import type { CameraState } from './viewport';

const CONTENT_TYPES: Record<ImageFormat, string> = {
  png: 'image/png',
  webp: 'image/webp',
  jpeg: 'image/jpeg',
  avif: 'image/avif',
};

const MARKERS_SOURCE_ID = 'openmapshot-markers';
const MARKERS_LAYER_ID = 'openmapshot-markers-layer';

export interface RenderMapInput {
  style: StyleJSON;
  position: CameraState;
  size: ParsedSize;
  attribution?: AttributionOption;
  markers?: readonly ParsedMarker[];
}

export interface RenderedMap {
  buffer: Buffer;
  contentType: string;
}

export async function renderStaticMap({
  style,
  position,
  size,
  attribution = 'bottomright',
  markers = [],
}: RenderMapInput): Promise<RenderedMap> {
  const { lon, lat, zoom, bearing, pitch } = position;
  const { width, height, ratio, format } = size;

  const markerImages = markers.length > 0 ? await rasterizeMarkerImages(markers, ratio) : [];

  const map = new mbgl.Map({ ratio });
  let rawBuffer: Uint8Array;

  try {
    const styleCopy = structuredClone(style);
    map.load(styleCopy);

    if (markers.length > 0) {
      for (const img of markerImages) {
        map.addImage(img.id, img.data, {
          width: img.width,
          height: img.height,
          pixelRatio: img.pixelRatio,
        });
      }

      map.addSource(MARKERS_SOURCE_ID, {
        type: 'geojson',
        data: buildMarkersGeoJson(markers, ratio),
      });

      map.addLayer({
        id: MARKERS_LAYER_ID,
        type: 'symbol',
        source: MARKERS_SOURCE_ID,
        layout: {
          'icon-image': ['get', 'icon'],
          'icon-anchor': ['get', 'anchor'],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      });
    }

    rawBuffer = await new Promise<Uint8Array>((resolve, reject) => {
      map.render(
        {
          width,
          height,
          center: [lon, lat],
          zoom,
          bearing,
          pitch,
        },
        (err, buffer) => {
          if (err) {
            reject(err);
            return;
          }
          if (!buffer) {
            reject(new Error('MapLibre renderer returned an empty buffer'));
            return;
          }
          resolve(buffer);
        },
      );
    });
  } finally {
    map.release();
  }

  const pixelWidth = width * ratio;
  const pixelHeight = height * ratio;

  let image = sharp(rawBuffer, {
    raw: {
      width: pixelWidth,
      height: pixelHeight,
      channels: 4,
      premultiplied: true,
    },
  });

  if (attribution !== false) {
    image = image.composite([
      createAttributionOverlay(attribution, pixelWidth, pixelHeight, ratio),
    ]);
  }

  let encoded: Buffer;
  switch (format) {
    case 'png':
      encoded = await image.png().toBuffer();
      break;
    case 'webp':
      encoded = await image.webp().toBuffer();
      break;
    case 'jpeg':
      encoded = await image.jpeg().toBuffer();
      break;
    case 'avif':
      encoded = await image.avif().toBuffer();
      break;
  }

  return {
    buffer: encoded,
    contentType: CONTENT_TYPES[format],
  };
}
