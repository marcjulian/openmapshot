/**
 * This oracle owns the server geometry, polyline decoding, and camera-viewport utilities in
 * `apps/server`: `server/utils/paths.ts`, `server/utils/viewport.ts`, and
 * `server/utils/static-request.ts`, checked on decoded coordinates, GeoJSON feature collections,
 * bounding boxes, fitted camera states, and HTTP 400 validation errors.
 *
 * ```ts
 * decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')
 * // → [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]
 *
 * decodePolyline('______C?') // → throws overflow error (never wraps 32-bit shift to [[0, 0]])
 *
 * fitBoundsToViewport({ bounds: { minLon: 9.85, minLat: 53.48, maxLon: 10.12, maxLat: 53.62 },
 *   width: 800, height: 500, padding: { top: 40, right: 40, bottom: 40, left: 40 } })
 * // → camera whose 4 projected corners fit tightly inside [40, 760] × [40, 460]
 * ```
 *
 * Two subtle failure modes hide behind standard implementations. In polyline decoding, checking
 * `shift > 35` after a 5-bit left shift allows a 7th varint chunk (`shift === 30`) to silently
 * discard high bits mod 32 and wrap into valid coordinates like `[0, 0]`, while `maxVertices: NaN`
 * bypasses the vertex cap. In viewport fitting, `NaN` dimensions or padding skip `<= 0` guards and
 * produce `NaN` cameras, negative padding zooms past the image edges, and inverted bounds are
 * silently accepted via `Math.abs`.
 *
 * The two laws below enforce each guarantee over generated and enumerated inputs: polyline
 * round-trip accuracy, overflow/bounds/limit enforcement, and GeoJSON ring closing (`README.md`,
 * `apps/server/tests/paths.test.ts`, and Marc Stammerjohann's decision); and bounding-box
 * computation, Web Mercator viewport fitting, corner containment, monotonicity, eager validation,
 * and `resolveCamera` error reporting (`README.md`, `apps/server/tests/viewport.test.ts`, and
 * Marc Stammerjohann's decision).
 *
 * Limits: Assumes non-antimeridian bounding boxes (`minLon <= maxLon` within `[-180, 180]`) and
 * Web Mercator latitudes within `[-85.0511, 85.0511]`.
 */

import { differs, oracleProperty, pass, violation, type Observation } from '@tanstack/oracles';
import fc from 'fast-check';
import { HTTPError } from 'nitro';

import {
  MAX_PATH_VERTICES,
  buildPathsFillGeoJson,
  buildPathsLineGeoJson,
  decodePolyline,
} from '../server/utils/paths';
import {
  createValidationError,
  resolveCamera,
  validationError,
} from '../server/utils/static-request';
import type { ParsedPath, ParsedPosition, ParsedSize } from '../server/utils/validation';
import {
  computeBoundsFromPoints,
  fitBoundsToViewport,
  type Bounds,
  type CameraState,
  type Padding,
} from '../server/utils/viewport';

const AUTHORITY_GEOMETRY =
  'README.md (Paths, Auto-Fit & Bounding Boxes), apps/server/tests/paths.test.ts, apps/server/tests/viewport.test.ts';
const AUTHORITY_MARC_DECISION = 'Decision by Marc Stammerjohann (GitHub marcjulian), 2026-12-16';

const MAX_LAT = 85.0511;
const TILE_SIZE = 512;

function getObservation<T>(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): T | undefined {
  const found = observations.find((o) => o.checkpoint === checkpoint);
  return found?.value as T | undefined;
}

function decodeThrows(raw: string): boolean {
  try {
    decodePolyline(raw);
    return false;
  } catch {
    return true;
  }
}

function captureErrorName(fn: () => unknown): string {
  try {
    fn();
    return 'no-throw';
  } catch (err) {
    return err instanceof Error ? err.name : typeof err;
  }
}

function camerasClose(a: CameraState, b: CameraState): boolean {
  return (
    Math.abs(a.lon - b.lon) <= 1e-9 &&
    Math.abs(a.lat - b.lat) <= 1e-9 &&
    Math.abs(a.zoom - b.zoom) <= 1e-9 &&
    a.bearing === b.bearing &&
    a.pitch === b.pitch
  );
}

// ---------------------------------------------------------------------------
// Independent reference Google Encoded Polyline encoder (precision 1e5)
// ---------------------------------------------------------------------------

function refEncodeSignedValue(value: number): string {
  let encoded = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (encoded >= 0x20) {
    out += String.fromCharCode((0x20 | (encoded & 0x1f)) + 63);
    encoded >>>= 5;
  }
  out += String.fromCharCode(encoded + 63);
  return out;
}

function refEncodePolyline(coords: readonly (readonly [number, number])[]): string {
  let prevLat = 0;
  let prevLon = 0;
  let out = '';
  for (const [lon, lat] of coords) {
    const qLat = Math.round(lat * 1e5);
    const qLon = Math.round(lon * 1e5);
    out += refEncodeSignedValue(qLat - prevLat);
    out += refEncodeSignedValue(qLon - prevLon);
    prevLat = qLat;
    prevLon = qLon;
  }
  return out;
}

function refRoundCoord(v: number): number {
  const rounded = Math.round(v * 1e5) / 1e5;
  return Object.is(rounded, -0) ? 0 : rounded;
}

// ---------------------------------------------------------------------------
// Law 1: Polyline decoding, overflow/bounds/limit enforcement, and GeoJSON
// ---------------------------------------------------------------------------

interface PolylineHistory {
  coordsInt: Array<[number, number]>;
  hasFill: boolean;
  alreadyClosed: boolean;
  fillOpacity: number | undefined;
  strokeOpacity: number;
  width: number;
  extraMaxVertices: number;
}

const coordIntArb: fc.Arbitrary<[number, number]> = fc.tuple(
  fc.integer({ min: -18_000_000, max: 18_000_000 }),
  fc.integer({ min: -8_505_110, max: 8_505_110 }),
);

const polylineHistoryArb: fc.Arbitrary<PolylineHistory> = fc.record({
  coordsInt: fc.array(coordIntArb, { minLength: 1, maxLength: 10 }),
  hasFill: fc.boolean(),
  alreadyClosed: fc.boolean(),
  fillOpacity: fc.constantFrom(undefined, 0.25, 0.75, 1),
  strokeOpacity: fc.constantFrom(0.5, 0.8, 1),
  width: fc.constantFrom(1, 3, 10),
  extraMaxVertices: fc.integer({ min: 0, max: 4 }),
});

interface PolylineCheckObservation {
  decoded: [number, number][];
  defaultMaxWorks: boolean;
  overCapRejected: boolean;
  invalidInputsRejected: Record<string, boolean>;
  invalidMaxVerticesErrors: string[];
  lineGeoJson: ReturnType<typeof buildPathsLineGeoJson>;
  fillGeoJson: ReturnType<typeof buildPathsFillGeoJson>;
}

function refCloseRing(coords: readonly [number, number][]): [number, number][] {
  const first = coords[0]!;
  const last = coords.at(-1)!;
  if (first[0] === last[0] && first[1] === last[1]) {
    return [...coords];
  }
  return [...coords, first];
}

oracleProperty({
  id: 'polyline-decode-and-geojson',
  timeout: 15_000,
  owns: ['server/utils/paths.ts'],
  law: {
    statement:
      'For every valid coordinate list and path styling, decodePolyline(encode(coords)) recovers every coordinate to 1e-5 precision, enforces maxVertices and rejects invalid maxVertices with RangeError, rejects empty/truncated/invalid-ASCII/7-chunk-overflow/out-of-bounds polylines, and buildPathsLineGeoJson/buildPathsFillGeoJson preserve styles and close polygon rings iff fill is set and coordinates.length >= 3.',
    authority: `${AUTHORITY_GEOMETRY}; ${AUTHORITY_MARC_DECISION}: reject 7-chunk 32-bit overflow and invalid maxVertices`,
    limits: 'Precision 1e5 Google Encoded Polyline within [-180, 180] × [-85.0511, 85.0511].',
  },
  histories: {
    arbitrary: polylineHistoryArb,
    runs: 120,
    fixedSeeds: [20261215],
    states: [
      'world-span-delta',
      'polygon-open-ring-closed',
      'polygon-already-closed-preserved',
      'two-point-fill-ignored-for-polygon',
      'pipe-char-in-polyline',
    ],
    constructed: [
      {
        name: 'world-span-delta',
        enters: ['world-span-delta'],
        build: (base): PolylineHistory => ({
          ...base,
          coordsInt: [
            [-18_000_000, -8_505_110],
            [18_000_000, 8_505_110],
          ],
          hasFill: false,
          alreadyClosed: false,
        }),
      },
      {
        name: 'polygon-open-ring-closed',
        enters: ['polygon-open-ring-closed'],
        build: (base): PolylineHistory => ({
          ...base,
          coordsInt: [
            [999_000, 5_355_000],
            [1_000_000, 5_355_000],
            [999_000, 5_356_000],
          ],
          hasFill: true,
          alreadyClosed: false,
          fillOpacity: undefined,
        }),
      },
      {
        name: 'polygon-already-closed-preserved',
        enters: ['polygon-already-closed-preserved'],
        build: (base): PolylineHistory => ({
          ...base,
          coordsInt: [
            [999_000, 5_355_000],
            [1_000_000, 5_355_000],
            [1_000_000, 5_356_000],
          ],
          hasFill: true,
          alreadyClosed: true,
          fillOpacity: 0.25,
        }),
      },
      {
        name: 'two-point-fill-ignored-for-polygon',
        enters: ['two-point-fill-ignored-for-polygon'],
        build: (base): PolylineHistory => ({
          ...base,
          coordsInt: [
            [999_000, 5_355_000],
            [1_000_000, 5_356_000],
          ],
          hasFill: true,
          alreadyClosed: false,
        }),
      },
      {
        name: 'pipe-char-in-polyline',
        enters: ['pipe-char-in-polyline'],
        build: (base): PolylineHistory => ({
          ...base,
          coordsInt: [
            [-12_020_000, 3_850_000],
            [-12_095_000, 4_070_000],
            [-12_645_300, 4_325_200],
          ],
          hasFill: false,
          alreadyClosed: false,
        }),
      },
    ],
  },
  resolve: (h) => {
    const coords: [number, number][] = h.coordsInt.map(([lonInt, latInt]) => [
      refRoundCoord(lonInt / 1e5),
      refRoundCoord(latInt / 1e5),
    ]);
    if (h.alreadyClosed && coords.length >= 2) {
      coords.push([coords[0]![0], coords[0]![1]]);
    }
    const encoded = refEncodePolyline(coords);
    const path: ParsedPath = {
      coordinates: coords,
      stroke: '#2563eb',
      strokeOpacity: h.strokeOpacity,
      width: h.width,
      ...(h.hasFill
        ? {
            fill: '#16a34a',
            ...(h.fillOpacity !== undefined ? { fillOpacity: h.fillOpacity } : {}),
          }
        : {}),
    };
    return {
      coords,
      encoded,
      path,
      maxVertices: coords.length + h.extraMaxVertices,
    };
  },
  model: (plan) => {
    const shouldClosePolygon = plan.path.fill !== undefined && plan.coords.length >= 3;
    const expectedLineCoords = shouldClosePolygon ? refCloseRing(plan.coords) : plan.coords;
    const expectedLineGeoJson = {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          geometry: {
            type: 'LineString' as const,
            coordinates: expectedLineCoords,
          },
          properties: {
            stroke: plan.path.stroke,
            strokeOpacity: plan.path.strokeOpacity,
            width: plan.path.width,
          },
        },
      ],
    };
    const expectedFillGeoJson = {
      type: 'FeatureCollection' as const,
      features: shouldClosePolygon
        ? [
            {
              type: 'Feature' as const,
              geometry: {
                type: 'Polygon' as const,
                coordinates: [refCloseRing(plan.coords)],
              },
              properties: {
                fill: plan.path.fill!,
                fillOpacity: plan.path.fillOpacity ?? 1,
              },
            },
          ]
        : [],
    };
    return {
      decoded: plan.coords,
      defaultMaxWorks: true,
      overCapRejected: plan.coords.length > 1,
      invalidInputsRejected: {
        empty: true,
        truncLat: true,
        truncLon: true,
        lowCharLat: true,
        highCharLat: true,
        lowCharLon: true,
        highCharLon: true,
        overflowLat7Chunk: true,
        overflowLon7Chunk: true,
        overflowLat8Chunk: true,
        overflowLon8Chunk: true,
        latTooHigh: true,
        latTooLow: true,
        lonTooHigh: true,
        lonTooLow: true,
      },
      invalidMaxVerticesErrors: [
        'RangeError',
        'RangeError',
        'RangeError',
        'RangeError',
        'RangeError',
      ],
      lineGeoJson: expectedLineGeoJson,
      fillGeoJson: expectedFillGeoJson,
    } satisfies PolylineCheckObservation;
  },
  reached: (plan) => {
    const s: string[] = [];
    if (
      plan.coords.some(([lon, lat]) => lon === -180 && lat === -MAX_LAT) &&
      plan.coords.some(([lon, lat]) => lon === 180 && lat === MAX_LAT)
    ) {
      s.push('world-span-delta');
    }
    const isClosed =
      plan.coords.length >= 3 &&
      plan.coords[0]![0] === plan.coords.at(-1)![0] &&
      plan.coords[0]![1] === plan.coords.at(-1)![1];
    if (plan.path.fill !== undefined && plan.coords.length >= 3 && !isClosed) {
      s.push('polygon-open-ring-closed');
    }
    if (plan.path.fill !== undefined && plan.coords.length >= 3 && isClosed) {
      s.push('polygon-already-closed-preserved');
    }
    if (plan.path.fill !== undefined && plan.coords.length === 2) {
      s.push('two-point-fill-ignored-for-polygon');
    }
    if (plan.encoded.includes('|')) {
      s.push('pipe-char-in-polyline');
    }
    return s;
  },
  driver: (plan, observe) => {
    try {
      const decoded = decodePolyline(plan.encoded, plan.maxVertices);
      const defaultDecoded = decodePolyline(plan.encoded);
      const defaultMaxWorks =
        MAX_PATH_VERTICES === 10_000 &&
        defaultDecoded.length === decoded.length &&
        defaultDecoded.every((pt, idx) => pt[0] === decoded[idx]![0] && pt[1] === decoded[idx]![1]);

      let overCapRejected = false;
      if (plan.coords.length > 1) {
        try {
          decodePolyline(plan.encoded, plan.coords.length - 1);
        } catch {
          overCapRejected = true;
        }
      }

      const invalidInputsRejected: Record<string, boolean> = {
        empty: decodeThrows(''),
        truncLat: decodeThrows('_'),
        truncLon: decodeThrows('?_'),
        lowCharLat: decodeThrows('!?'),
        highCharLat: decodeThrows('\x7f?'),
        lowCharLon: decodeThrows('?!'),
        highCharLon: decodeThrows('?\x7f'),
        overflowLat7Chunk: decodeThrows('______C?'),
        overflowLon7Chunk: decodeThrows('?______C'),
        overflowLat8Chunk: decodeThrows('_______??'),
        overflowLon8Chunk: decodeThrows('?_______?'),
        latTooHigh: decodeThrows(refEncodePolyline([[0, 86]])),
        latTooLow: decodeThrows(refEncodePolyline([[0, -86]])),
        lonTooHigh: decodeThrows(refEncodePolyline([[181, 0]])),
        lonTooLow: decodeThrows(refEncodePolyline([[-181, 0]])),
      };

      const invalidMaxVerticesErrors = [0, -1, Number.NaN, 1.5, Number.POSITIVE_INFINITY].map(
        (mv) => {
          try {
            decodePolyline('??', mv);
            return 'no-throw';
          } catch (err) {
            return err instanceof Error ? err.name : typeof err;
          }
        },
      );

      observe('result', {
        decoded,
        defaultMaxWorks,
        overCapRejected,
        invalidInputsRejected,
        invalidMaxVerticesErrors,
        lineGeoJson: buildPathsLineGeoJson([plan.path]),
        fillGeoJson: buildPathsFillGeoJson([plan.path]),
      } satisfies PolylineCheckObservation);
    } catch (err) {
      observe('error', {
        name: err instanceof Error ? err.name : typeof err,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  },
  check: (_plan, observations, expected) => {
    const err = getObservation<{ name: string; message: string }>(observations, 'error');
    if (err) {
      return violation(
        'error',
        `paths helper threw unexpectedly: ${err.name}: ${err.message}`,
        'polyline-decode-and-geojson',
      );
    }
    return (
      differs(
        'result',
        'polyline-decode-and-geojson',
        getObservation(observations, 'result'),
        expected,
        'polyline decode or GeoJSON builder diverged from model',
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: 'rejects unrejected 7-chunk overflow',
      law: 'polyline-decode-and-geojson',
      history: { constructed: 'world-span-delta' },
      corrupt: (trace) =>
        trace.map((obs) => {
          if (obs.checkpoint !== 'result') return obs;
          const v = obs.value as PolylineCheckObservation;
          return {
            checkpoint: obs.checkpoint,
            value: {
              ...v,
              invalidInputsRejected: { ...v.invalidInputsRejected, overflowLat7Chunk: false },
            },
          };
        }),
    },
  ],
});

// ---------------------------------------------------------------------------
// Law 2: Viewport bounds, Web Mercator fitBoundsToViewport, and resolveCamera
// ---------------------------------------------------------------------------

function refClamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

function refProjectX(lon: number): number {
  return (lon + 180) / 360;
}

function refProjectY(lat: number): number {
  const c = refClamp(lat, -MAX_LAT, MAX_LAT);
  const rad = (c * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function refUnprojectLon(x: number): number {
  return x * 360 - 180;
}

function refUnprojectLat(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

function refFitBounds(
  bounds: Bounds,
  width: number,
  height: number,
  padding: Padding,
  singlePointZoom = 15,
): CameraState {
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const xMin = refProjectX(bounds.minLon);
  const xMax = refProjectX(bounds.maxLon);
  const yMin = refProjectY(bounds.maxLat);
  const yMax = refProjectY(bounds.minLat);
  const dx = xMax - xMin;
  const dy = yMax - yMin;

  let zoom: number;
  if (dx === 0 && dy === 0) {
    zoom = refClamp(singlePointZoom, 0, 20);
  } else {
    const zoomX = Math.log2(innerWidth / (TILE_SIZE * dx));
    const zoomY = Math.log2(innerHeight / (TILE_SIZE * dy));
    zoom = refClamp(Math.min(zoomX, zoomY), 0, 20);
  }

  const worldSize = TILE_SIZE * 2 ** zoom;
  const midX = (xMin + xMax) / 2;
  const midY = (yMin + yMax) / 2;
  const offsetPxX = (padding.left - padding.right) / 2;
  const offsetPxY = (padding.top - padding.bottom) / 2;
  const centerX = midX - offsetPxX / worldSize;
  const centerY = refClamp(midY - offsetPxY / worldSize, 0, 1);

  return {
    lon: refClamp(refUnprojectLon(centerX), -180, 180),
    lat: refClamp(refUnprojectLat(centerY), -MAX_LAT, MAX_LAT),
    zoom,
    bearing: 0,
    pitch: 0,
  };
}

interface ViewportHistory {
  points: Array<[number, number]>;
  width: number;
  height: number;
  padTopFrac: number;
  padRightFrac: number;
  padBottomFrac: number;
  padLeftFrac: number;
  singlePointZoom: number | undefined;
  positionMode: 'center' | 'bbox' | 'auto';
}

const viewportHistoryArb: fc.Arbitrary<ViewportHistory> = fc.record({
  points: fc.array(
    fc.tuple(
      fc.double({ min: -179, max: 179, noNaN: true }),
      fc.double({ min: -84, max: 84, noNaN: true }),
    ),
    { minLength: 1, maxLength: 8 },
  ),
  width: fc.integer({ min: 100, max: 1600 }),
  height: fc.integer({ min: 100, max: 1200 }),
  padTopFrac: fc.integer({ min: 0, max: 35 }),
  padRightFrac: fc.integer({ min: 0, max: 35 }),
  padBottomFrac: fc.integer({ min: 0, max: 35 }),
  padLeftFrac: fc.integer({ min: 0, max: 35 }),
  singlePointZoom: fc.constantFrom(undefined, 0, 12, 15, 25),
  positionMode: fc.constantFrom('center', 'bbox', 'auto'),
});

interface ViewportObservation {
  emptyBoundsIsNull: boolean;
  bounds: Bounds;
  camera: CameraState;
  cornersContained: boolean;
  monotonicWithPadding: boolean;
  resolvedCamera: CameraState;
  autoEmptyStatus: number;
  autoEmptyPath: (string | number)[];
  padOverflowStatus: number;
  padOverflowPath: (string | number)[];
  padOverflowXStatus: number;
  padOverflowXPath: (string | number)[];
  validationHelperOk: boolean;
  invalidCallsThrowRangeError: Record<string, string>;
}

oracleProperty({
  id: 'viewport-bounds-and-fit',
  timeout: 15_000,
  owns: ['server/utils/viewport.ts', 'server/utils/static-request.ts'],
  law: {
    statement:
      'For every valid point list, dimensions, and non-negative padding smaller than dimensions, computeBoundsFromPoints returns exact min/max bounds (null on empty, RangeError on non-finite), fitBoundsToViewport matches Web Mercator projection with corners inside the padded frame and monotonic zoom under increased padding, rejects non-finite/inverted/negative/overflow inputs with RangeError, and resolveCamera dispatches center/bbox/auto and raises HTTP 400 HTTPError on invalid padding or empty auto overlays.',
    authority: `${AUTHORITY_GEOMETRY}; ${AUTHORITY_MARC_DECISION}: reject NaN/negative/inverted viewport inputs with RangeError`,
    limits: 'Assumes non-antimeridian bounds within [-180, 180] × [-85.0511, 85.0511].',
  },
  histories: {
    arbitrary: viewportHistoryArb,
    runs: 120,
    fixedSeeds: [20261215],
    states: [
      'single-point-bounds',
      'asymmetric-padding',
      'vertical-line-bounds',
      'horizontal-line-bounds',
    ],
    constructed: [
      {
        name: 'single-point-bounds',
        enters: ['single-point-bounds'],
        build: (base): ViewportHistory => ({
          ...base,
          points: [[9.9937, 53.5511]],
          width: 800,
          height: 500,
          padTopFrac: 10,
          padRightFrac: 10,
          padBottomFrac: 10,
          padLeftFrac: 10,
          singlePointZoom: undefined,
          positionMode: 'auto',
        }),
      },
      {
        name: 'asymmetric-padding',
        enters: ['asymmetric-padding'],
        build: (base): ViewportHistory => ({
          ...base,
          points: [
            [9.85, 53.48],
            [10.12, 53.62],
          ],
          width: 800,
          height: 500,
          padTopFrac: 5,
          padRightFrac: 0,
          padBottomFrac: 10,
          padLeftFrac: 30,
          singlePointZoom: 12,
          positionMode: 'bbox',
        }),
      },
      {
        name: 'vertical-line-bounds',
        enters: ['vertical-line-bounds'],
        build: (base): ViewportHistory => ({
          ...base,
          points: [
            [10, 53.4],
            [10, 53.6],
          ],
          width: 800,
          height: 500,
          padTopFrac: 10,
          padRightFrac: 10,
          padBottomFrac: 10,
          padLeftFrac: 10,
          positionMode: 'auto',
        }),
      },
      {
        name: 'horizontal-line-bounds',
        enters: ['horizontal-line-bounds'],
        build: (base): ViewportHistory => ({
          ...base,
          points: [
            [9.8, 53.5],
            [10.2, 53.5],
          ],
          width: 800,
          height: 500,
          padTopFrac: 10,
          padRightFrac: 10,
          padBottomFrac: 10,
          padLeftFrac: 10,
          positionMode: 'auto',
        }),
      },
    ],
  },
  resolve: (h) => {
    const padding: Padding = {
      top: Math.floor((h.height * h.padTopFrac) / 100),
      right: Math.floor((h.width * h.padRightFrac) / 100),
      bottom: Math.floor((h.height * h.padBottomFrac) / 100),
      left: Math.floor((h.width * h.padLeftFrac) / 100),
    };
    const bounds: Bounds = {
      minLon: Math.min(...h.points.map((p) => p[0])),
      minLat: Math.min(...h.points.map((p) => p[1])),
      maxLon: Math.max(...h.points.map((p) => p[0])),
      maxLat: Math.max(...h.points.map((p) => p[1])),
    };
    const size: ParsedSize = { width: h.width, height: h.height, ratio: 1, format: 'png' };
    let position: ParsedPosition;
    if (h.positionMode === 'center') {
      position = {
        mode: 'center',
        lon: bounds.minLon,
        lat: bounds.minLat,
        zoom: 12,
        bearing: 15,
        pitch: 20,
      };
    } else if (h.positionMode === 'bbox') {
      position = { mode: 'bbox', ...bounds };
    } else {
      position = { mode: 'auto' };
    }
    return {
      points: h.points,
      bounds,
      width: h.width,
      height: h.height,
      padding,
      singlePointZoom: h.singlePointZoom,
      size,
      position,
    };
  },
  model: (plan) => {
    const camera = refFitBounds(
      plan.bounds,
      plan.width,
      plan.height,
      plan.padding,
      plan.singlePointZoom,
    );
    const resolvedCamera: CameraState =
      plan.position.mode === 'center'
        ? {
            lon: plan.position.lon,
            lat: plan.position.lat,
            zoom: plan.position.zoom,
            bearing: plan.position.bearing,
            pitch: plan.position.pitch,
          }
        : refFitBounds(plan.bounds, plan.width, plan.height, plan.padding);
    return {
      emptyBoundsIsNull: true,
      bounds: plan.bounds,
      camera,
      cornersContained: true,
      monotonicWithPadding: true,
      resolvedCamera,
      autoEmptyStatus: 400,
      autoEmptyPath: ['position'],
      padOverflowStatus: 400,
      padOverflowPath: ['padding'],
      padOverflowXStatus: 400,
      padOverflowXPath: ['padding'],
      validationHelperOk: true,
      invalidCallsThrowRangeError: {
        boundsNaNLon: 'RangeError',
        boundsNaNLat: 'RangeError',
        boundsInf: 'RangeError',
        fitNaNPadding: 'RangeError',
        fitNaNPaddingRight: 'RangeError',
        fitNaNPaddingBottom: 'RangeError',
        fitNaNPaddingLeft: 'RangeError',
        fitNegativePadding: 'RangeError',
        fitNegativePaddingRight: 'RangeError',
        fitNegativePaddingBottom: 'RangeError',
        fitNegativePaddingLeft: 'RangeError',
        fitPaddingOverflowX: 'RangeError',
        fitPaddingOverflowY: 'RangeError',
        fitInvertedLon: 'RangeError',
        fitInvertedLat: 'RangeError',
        fitNaNBounds: 'RangeError',
        fitZeroWidth: 'RangeError',
        fitZeroHeight: 'RangeError',
        fitNaNWidth: 'RangeError',
        fitInfHeight: 'RangeError',
        fitNaNSinglePointZoom: 'RangeError',
      },
    } satisfies ViewportObservation;
  },
  reached: (plan) => {
    const s: string[] = [];
    const dx = refProjectX(plan.bounds.maxLon) - refProjectX(plan.bounds.minLon);
    const dy = refProjectY(plan.bounds.minLat) - refProjectY(plan.bounds.maxLat);
    if (plan.points.length === 1) s.push('single-point-bounds');
    if (plan.padding.left !== plan.padding.right || plan.padding.top !== plan.padding.bottom) {
      s.push('asymmetric-padding');
    }
    if (dx === 0 && dy > 0) s.push('vertical-line-bounds');
    if (dy === 0 && dx > 0) s.push('horizontal-line-bounds');
    return s;
  },
  driver: (plan, observe) => {
    try {
      const emptyBoundsIsNull = computeBoundsFromPoints([]) === null;
      const bounds = computeBoundsFromPoints(plan.points)!;
      const camera = fitBoundsToViewport({
        bounds: plan.bounds,
        width: plan.width,
        height: plan.height,
        padding: plan.padding,
        ...(plan.singlePointZoom !== undefined ? { singlePointZoom: plan.singlePointZoom } : {}),
      });

      // Verify screen corner containment when neither zoom nor center is clamped at world edge
      let cornersContained = true;
      const world = TILE_SIZE * 2 ** camera.zoom;
      const unClamped =
        camera.zoom > 0 &&
        camera.zoom < 20 &&
        Math.abs(camera.lon) < 179.999 &&
        Math.abs(camera.lat) < MAX_LAT - 0.001;
      if (unClamped) {
        const cx = refProjectX(camera.lon);
        const cy = refProjectY(camera.lat);
        const corners: Array<[number, number]> = [
          [plan.bounds.minLon, plan.bounds.maxLat],
          [plan.bounds.maxLon, plan.bounds.minLat],
        ];
        for (const [lon, lat] of corners) {
          const sx = plan.width / 2 + (refProjectX(lon) - cx) * world;
          const sy = plan.height / 2 + (refProjectY(lat) - cy) * world;
          if (
            sx < plan.padding.left - 1e-5 ||
            sx > plan.width - plan.padding.right + 1e-5 ||
            sy < plan.padding.top - 1e-5 ||
            sy > plan.height - plan.padding.bottom + 1e-5
          ) {
            cornersContained = false;
          }
        }
      }

      // Monotonicity: adding 1px padding on every side (when room permits) never increases zoom
      let monotonicWithPadding = true;
      if (
        plan.padding.left + plan.padding.right + 2 < plan.width &&
        plan.padding.top + plan.padding.bottom + 2 < plan.height
      ) {
        const tighter = fitBoundsToViewport({
          bounds: plan.bounds,
          width: plan.width,
          height: plan.height,
          padding: {
            top: plan.padding.top + 1,
            right: plan.padding.right + 1,
            bottom: plan.padding.bottom + 1,
            left: plan.padding.left + 1,
          },
          ...(plan.singlePointZoom !== undefined ? { singlePointZoom: plan.singlePointZoom } : {}),
        });
        if (tighter.zoom > camera.zoom + 1e-12) {
          monotonicWithPadding = false;
        }
      }

      const resolvedCamera = resolveCamera(
        plan.position,
        plan.size,
        plan.padding,
        plan.position.mode === 'bbox' ? [] : plan.points,
      );

      let autoEmptyStatus = 0;
      let autoEmptyPath: (string | number)[] = [];
      try {
        resolveCamera({ mode: 'auto' }, plan.size, plan.padding, []);
      } catch (err) {
        if (err instanceof HTTPError) {
          autoEmptyStatus = err.status;
          const data = err.data as { issues?: Array<{ path: (string | number)[] }> } | undefined;
          autoEmptyPath = data?.issues?.[0]?.path ?? [];
        }
      }

      let padOverflowStatus = 0;
      let padOverflowPath: (string | number)[] = [];
      try {
        resolveCamera(
          { mode: 'bbox', ...plan.bounds },
          plan.size,
          { top: plan.height, right: 0, bottom: 0, left: 0 },
          [],
        );
      } catch (err) {
        if (err instanceof HTTPError) {
          padOverflowStatus = err.status;
          const data = err.data as { issues?: Array<{ path: (string | number)[] }> } | undefined;
          padOverflowPath = data?.issues?.[0]?.path ?? [];
        }
      }

      let padOverflowXStatus = 0;
      let padOverflowXPath: (string | number)[] = [];
      try {
        resolveCamera(
          { mode: 'bbox', ...plan.bounds },
          plan.size,
          { top: 0, right: 0, bottom: 0, left: plan.width },
          [],
        );
      } catch (err) {
        if (err instanceof HTTPError) {
          padOverflowXStatus = err.status;
          const data = err.data as { issues?: Array<{ path: (string | number)[] }> } | undefined;
          padOverflowXPath = data?.issues?.[0]?.path ?? [];
        }
      }

      const ve = validationError(['x'], 'bad');
      const cve = createValidationError([{ path: ['a', 0], message: 'm' }]);
      const veData = ve.data as
        | { issues?: Array<{ path: (string | number)[]; message: string }>; message?: string }
        | undefined;
      const cveData = cve.data as
        | { issues?: Array<{ path: (string | number)[]; message: string }>; message?: string }
        | undefined;
      const validationHelperOk =
        ve instanceof HTTPError &&
        ve.status === 400 &&
        ve.statusText === 'Validation failed' &&
        ve.message === 'Validation failed' &&
        veData?.message === 'Validation failed' &&
        veData?.issues?.[0]?.message === 'bad' &&
        cve instanceof HTTPError &&
        cve.status === 400 &&
        cve.message === 'Validation failed' &&
        cveData?.message === 'Validation failed' &&
        cveData?.issues?.[0]?.message === 'm';

      const validBounds: Bounds = { minLon: 9, minLat: 53, maxLon: 10, maxLat: 54 };
      const validPad: Padding = { top: 10, right: 10, bottom: 10, left: 10 };
      const invalidCallsThrowRangeError: Record<string, string> = {
        boundsNaNLon: captureErrorName(() => computeBoundsFromPoints([[Number.NaN, 53]])),
        boundsNaNLat: captureErrorName(() => computeBoundsFromPoints([[10, Number.NaN]])),
        boundsInf: captureErrorName(() =>
          computeBoundsFromPoints([[Number.POSITIVE_INFINITY, 53]]),
        ),
        fitNaNPadding: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 800,
            height: 600,
            padding: { top: Number.NaN, right: 0, bottom: 0, left: 0 },
          }),
        ),
        fitNaNPaddingRight: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 800,
            height: 600,
            padding: { top: 0, right: Number.NaN, bottom: 0, left: 0 },
          }),
        ),
        fitNaNPaddingBottom: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 800,
            height: 600,
            padding: { top: 0, right: 0, bottom: Number.NaN, left: 0 },
          }),
        ),
        fitNaNPaddingLeft: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 800,
            height: 600,
            padding: { top: 0, right: 0, bottom: 0, left: Number.NaN },
          }),
        ),
        fitNegativePadding: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 800,
            height: 600,
            padding: { top: -1, right: 0, bottom: 0, left: 0 },
          }),
        ),
        fitNegativePaddingRight: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 800,
            height: 600,
            padding: { top: 0, right: -1, bottom: 0, left: 0 },
          }),
        ),
        fitNegativePaddingBottom: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 800,
            height: 600,
            padding: { top: 0, right: 0, bottom: -1, left: 0 },
          }),
        ),
        fitNegativePaddingLeft: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 800,
            height: 600,
            padding: { top: 0, right: 0, bottom: 0, left: -1 },
          }),
        ),
        fitPaddingOverflowX: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 200,
            height: 200,
            padding: { top: 0, right: 100, bottom: 0, left: 100 },
          }),
        ),
        fitPaddingOverflowY: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 200,
            height: 200,
            padding: { top: 100, right: 0, bottom: 100, left: 0 },
          }),
        ),
        fitInvertedLon: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: { minLon: 10, minLat: 53, maxLon: 9, maxLat: 54 },
            width: 800,
            height: 600,
            padding: validPad,
          }),
        ),
        fitInvertedLat: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: { minLon: 9, minLat: 54, maxLon: 10, maxLat: 53 },
            width: 800,
            height: 600,
            padding: validPad,
          }),
        ),
        fitNaNBounds: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: { minLon: Number.NaN, minLat: 53, maxLon: 10, maxLat: 54 },
            width: 800,
            height: 600,
            padding: validPad,
          }),
        ),
        fitZeroWidth: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 0,
            height: 600,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
          }),
        ),
        fitZeroHeight: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 800,
            height: 0,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
          }),
        ),
        fitNaNWidth: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: Number.NaN,
            height: 600,
            padding: validPad,
          }),
        ),
        fitInfHeight: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: validBounds,
            width: 800,
            height: Number.POSITIVE_INFINITY,
            padding: validPad,
          }),
        ),
        fitNaNSinglePointZoom: captureErrorName(() =>
          fitBoundsToViewport({
            bounds: { minLon: 10, minLat: 53, maxLon: 10, maxLat: 53 },
            width: 800,
            height: 600,
            padding: validPad,
            singlePointZoom: Number.NaN,
          }),
        ),
      };

      observe('result', {
        emptyBoundsIsNull,
        bounds,
        camera,
        cornersContained,
        monotonicWithPadding,
        resolvedCamera,
        autoEmptyStatus,
        autoEmptyPath,
        padOverflowStatus,
        padOverflowPath,
        padOverflowXStatus,
        padOverflowXPath,
        validationHelperOk,
        invalidCallsThrowRangeError,
      } satisfies ViewportObservation);
    } catch (err) {
      observe('error', {
        name: err instanceof Error ? err.name : typeof err,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  },
  check: (_plan, observations, expected) => {
    const err = getObservation<{ name: string; message: string }>(observations, 'error');
    if (err) {
      return violation(
        'error',
        `viewport helper threw unexpectedly: ${err.name}: ${err.message}`,
        'viewport-bounds-and-fit',
      );
    }
    const actual = getObservation<ViewportObservation>(observations, 'result');
    if (!actual) {
      return violation('result', 'missing viewport observation', 'viewport-bounds-and-fit');
    }

    if (!actual.camera || !camerasClose(actual.camera, expected.camera)) {
      return violation(
        'result',
        `fitBoundsToViewport camera ${JSON.stringify(actual.camera)} != expected ${JSON.stringify(expected.camera)}`,
        'viewport-bounds-and-fit',
      );
    }
    if (!actual.resolvedCamera || !camerasClose(actual.resolvedCamera, expected.resolvedCamera)) {
      return violation(
        'result',
        `resolveCamera ${JSON.stringify(actual.resolvedCamera)} != expected ${JSON.stringify(expected.resolvedCamera)}`,
        'viewport-bounds-and-fit',
      );
    }

    return (
      differs(
        'result',
        'viewport-bounds-and-fit',
        { ...actual, camera: expected.camera, resolvedCamera: expected.resolvedCamera },
        expected,
        'viewport bounds, invariants, or error handling diverged from model',
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: 'rejects NaN padding accepted without throwing',
      law: 'viewport-bounds-and-fit',
      history: { constructed: 'single-point-bounds' },
      corrupt: (trace) =>
        trace.map((obs) => {
          if (obs.checkpoint !== 'result') return obs;
          const v = obs.value as ViewportObservation;
          return {
            checkpoint: obs.checkpoint,
            value: {
              ...v,
              invalidCallsThrowRangeError: {
                ...v.invalidCallsThrowRangeError,
                fitNaNPadding: 'no-throw',
              },
            },
          };
        }),
    },
  ],
});
