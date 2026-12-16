import mbgl from '@maplibre/maplibre-gl-native';
import sharp from 'sharp';

import { createAttributionOverlay } from './attribution';
import { createConcurrencyLimiter } from './concurrency';
import env from './env';
import { buildMarkersGeoJson, rasterizeMarkerImages } from './markers';
import { buildPathsFillGeoJson, buildPathsLineGeoJson } from './paths';
import { createResourceCache } from './resource-cache';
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

// MapLibre ResourceKind values: Source=2, Tile=3, Glyphs=4, SpriteImage=5, SpriteJSON=6
const RESOURCE_KIND_SOURCE = 2;
const RESOURCE_KIND_TILE = 3;
const RESOURCE_KIND_GLYPHS = 4;
const RESOURCE_KIND_SPRITE_IMAGE = 5;
const RESOURCE_KIND_SPRITE_JSON = 6;

const mapResourceCache = createResourceCache({
  maxBytes: 128 * 1024 * 1024,
  defaultTtlMs: 10 * 60_000,
  ttlByKind: {
    [RESOURCE_KIND_SOURCE]: 60 * 60_000,
    [RESOURCE_KIND_TILE]: 10 * 60_000,
    [RESOURCE_KIND_GLYPHS]: 24 * 60 * 60_000,
    [RESOURCE_KIND_SPRITE_IMAGE]: 24 * 60 * 60_000,
    [RESOURCE_KIND_SPRITE_JSON]: 24 * 60 * 60_000,
  },
});

function handleMapResourceRequest(
  req: { url: string; kind: number },
  callback: (error?: Error, response?: { data: Uint8Array }) => void,
): void {
  mapResourceCache
    .getOrFetch(req.url, req.kind, async () => {
      const res = await fetch(req.url);
      if (
        res.status === 204 ||
        (res.status === 404 &&
          (req.kind === RESOURCE_KIND_TILE || req.kind === RESOURCE_KIND_GLYPHS))
      ) {
        return new Uint8Array(0);
      }
      if (!res.ok) {
        throw new Error(`Failed to fetch map resource ${req.url}: HTTP ${res.status}`);
      }
      return new Uint8Array(await res.arrayBuffer());
    })
    .then(
      (data) => {
        if (data.byteLength === 0) {
          callback();
        } else {
          callback(undefined, { data });
        }
      },
      (error) => {
        callback(error instanceof Error ? error : new Error(String(error)));
      },
    );
}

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
  const pixelWidth = width * ratio;
  const pixelHeight = height * ratio;

  const [markerImages, attributionOverlay] = await Promise.all([
    markers.length > 0 ? rasterizeMarkerImages(markers, ratio) : Promise.resolve([]),
    attribution !== false
      ? createAttributionOverlay(attribution, pixelWidth, pixelHeight, ratio)
      : Promise.resolve(null),
  ]);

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

  let image = sharp(rawBuffer, {
    raw: {
      width: pixelWidth,
      height: pixelHeight,
      channels: 4,
      premultiplied: true,
    },
  });

  if (attributionOverlay !== null) {
    image = image.composite([attributionOverlay]);
  }

  let encoded: Buffer;
  switch (format) {
    case 'png':
      encoded = await image.png().toBuffer();
      break;
    case 'webp':
      encoded = await image.webp({ effort: 2 }).toBuffer();
      break;
    case 'jpeg':
      encoded = await image.jpeg().toBuffer();
      break;
    case 'avif':
      encoded = await image.avif({ effort: 2 }).toBuffer();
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
  const map = new mbgl.Map({ ratio, request: handleMapResourceRequest });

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
