import mbgl from '@maplibre/maplibre-gl-native';
import sharp from 'sharp';

import { createAttributionOverlay } from './attribution';
import { createConcurrencyLimiter } from './concurrency';
import env from './env';
import { buildMarkersGeoJson, rasterizeMarkerImages } from './markers';
import { buildPathsFillGeoJson, buildPathsLineGeoJson } from './paths';
import type { StyleJSON } from './styles';
import type {
  AttributionOption,
  ImageFormat,
  ParsedMarker,
  ParsedPath,
  ParsedSize,
} from './validation';
import type { CameraState } from './viewport';

const CONTENT_TYPES: Record<ImageFormat, string> = {
  png: 'image/png',
  webp: 'image/webp',
  jpeg: 'image/jpeg',
  avif: 'image/avif',
};

const PATHS_FILL_SOURCE_ID = 'openmapshot-paths-fill';
const PATHS_FILL_LAYER_ID = 'openmapshot-paths-fill-layer';
const PATHS_LINE_SOURCE_ID = 'openmapshot-paths-line';
const PATHS_LINE_LAYER_ID = 'openmapshot-paths-line-layer';
const MARKERS_SOURCE_ID = 'openmapshot-markers';
const MARKERS_LAYER_ID = 'openmapshot-markers-layer';

export interface RenderMapInput {
  style: StyleJSON;
  position: CameraState;
  size: ParsedSize;
  attribution?: AttributionOption;
  markers?: readonly ParsedMarker[];
  paths?: readonly ParsedPath[];
}

export interface RenderedMap {
  buffer: Buffer;
  contentType: string;
}

const renderLimiter = createConcurrencyLimiter({
  maxConcurrent: env.MAX_CONCURRENT_RENDERS,
});

export async function renderStaticMap({
  style,
  position,
  size,
  attribution = 'bottomright',
  markers = [],
  paths = [],
}: RenderMapInput): Promise<RenderedMap> {
  const { lon, lat, zoom, bearing, pitch } = position;
  const { width, height, ratio, format } = size;

  const markerImages = markers.length > 0 ? await rasterizeMarkerImages(markers, ratio) : [];

  const rawBuffer = await renderLimiter.run(() =>
    renderMapBuffer({
      style,
      lon,
      lat,
      zoom,
      bearing,
      pitch,
      width,
      height,
      ratio,
      markers,
      markerImages,
      paths,
    }),
  );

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

interface RenderMapBufferInput {
  style: StyleJSON;
  lon: number;
  lat: number;
  zoom: number;
  bearing: number;
  pitch: number;
  width: number;
  height: number;
  ratio: 1 | 2;
  markers: readonly ParsedMarker[];
  markerImages: Awaited<ReturnType<typeof rasterizeMarkerImages>>;
  paths: readonly ParsedPath[];
}

async function renderMapBuffer({
  style,
  lon,
  lat,
  zoom,
  bearing,
  pitch,
  width,
  height,
  ratio,
  markers,
  markerImages,
  paths,
}: RenderMapBufferInput): Promise<Uint8Array> {
  const map = new mbgl.Map({ ratio });

  try {
    const styleCopy = structuredClone(style);
    map.load(styleCopy);

    if (paths.length > 0) {
      const fillGeoJson = buildPathsFillGeoJson(paths);
      if (fillGeoJson.features.length > 0) {
        map.addSource(PATHS_FILL_SOURCE_ID, {
          type: 'geojson',
          data: fillGeoJson,
        });

        map.addLayer({
          id: PATHS_FILL_LAYER_ID,
          type: 'fill',
          source: PATHS_FILL_SOURCE_ID,
          paint: {
            'fill-color': ['get', 'fill'],
            'fill-opacity': ['get', 'fillOpacity'],
          },
        });
      }

      map.addSource(PATHS_LINE_SOURCE_ID, {
        type: 'geojson',
        data: buildPathsLineGeoJson(paths),
      });

      map.addLayer({
        id: PATHS_LINE_LAYER_ID,
        type: 'line',
        source: PATHS_LINE_SOURCE_ID,
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': ['get', 'stroke'],
          'line-opacity': ['get', 'strokeOpacity'],
          'line-width': ['get', 'width'],
        },
      });
    }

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

    return await new Promise<Uint8Array>((resolve, reject) => {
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
}
