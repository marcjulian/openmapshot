import mbgl from '@maplibre/maplibre-gl-native';
import sharp from 'sharp';
import { createAttributionOverlay } from './attribution';
import type { StyleJSON } from './styles';
import type { AttributionOption, ImageFormat, ParsedSize } from './validation';
import type { CameraState } from './viewport';

const CONTENT_TYPES: Record<ImageFormat, string> = {
  png: 'image/png',
  webp: 'image/webp',
  jpeg: 'image/jpeg',
  avif: 'image/avif',
};

export interface RenderMapInput {
  style: StyleJSON;
  position: CameraState;
  size: ParsedSize;
  attribution?: AttributionOption;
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
}: RenderMapInput): Promise<RenderedMap> {
  const { lon, lat, zoom, bearing, pitch } = position;
  const { width, height, ratio, format } = size;

  const map = new mbgl.Map({ ratio });
  let rawBuffer: Uint8Array;

  try {
    map.load(style);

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
