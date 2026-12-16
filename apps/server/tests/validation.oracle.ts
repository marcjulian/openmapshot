/**
 * This oracle owns the server color and GET/POST request validation utilities in
 * `apps/server`: `server/utils/colors.ts` and `server/utils/validation.ts`, checked on normalized
 * colors, parsed GET path/query parameters, parsed POST JSON bodies, and validation rejections.
 *
 * ```ts
 * // Same logical map request parsed via GET params+query and POST JSON produces identical output:
 * getParams + getQuery === postBody // style, position, size, attribution, padding, markerColor, markers, paths
 *
 * // Trimming matches @openmapshot/client on both GET and POST:
 * staticMapPostBodySchema.safeParse({ position: 'auto', markers: [{ lon: 10, lat: 53, label: ' A ' }], paths: [{ encoded: ' _p~iF~ps|U_ulLnnqC ' }] })
 * // → success: true, label: 'A', coordinates decoded cleanly
 * ```
 *
 * Three inconsistencies hide between the GET string parser and the POST JSON parser: POST fails to
 * trim whitespace on `marker.label` (unlike GET and `marker.icon`) and on `path.encoded` (unlike
 * `@openmapshot/client`), GET fails to trim leading whitespace before `enc:` or inside `enc:`, and
 * an inverted POST bounding-box object produces an opaque `invalid_union` error instead of naming
 * `minLon`/`minLat`.
 *
 * The law below enforces color normalization, full GET/POST semantic parity (including `latlng=true`
 * coordinate swapping without altering Google polyline lat/lng order), client-aligned trimming, and
 * strict rejection of out-of-range, malformed, conflicting, and over-limit inputs (`README.md`,
 * `apps/server/tests/validation.test.ts`, `apps/server/tests/paths.test.ts`, and Marc
 * Stammerjohann's decision).
 *
 * Limits: Validates static map schema rules (not HTTP body size streaming in `static.post.ts`).
 */

import { differs, oracleProperty, pass, violation, type Observation } from '@tanstack/oracles';
import fc from 'fast-check';
import type * as z from 'zod';

import {
  DEFAULT_MARKER_COLOR_HEX,
  DEFAULT_PATH_STROKE_HEX,
  NAMED_COLORS,
  normalizeColor,
  normalizeColorWithAlpha,
  normalizeFlexibleColor,
  normalizeFlexibleColorWithAlpha,
} from '../server/utils/colors';
import { MAX_PATH_VERTICES } from '../server/utils/paths';
import {
  ALLOWED_FORMAT_INPUTS,
  ALLOWED_STYLES,
  ATTRIBUTION_POSITIONS,
  DEFAULT_HEIGHT,
  DEFAULT_MARKER_SHAPE,
  DEFAULT_MARKER_SIZE,
  DEFAULT_PADDING,
  DEFAULT_PATH_WIDTH,
  DEFAULT_WIDTH,
  MARKER_ANCHORS,
  MARKER_SHAPES,
  MARKER_SIZES,
  MAX_MARKERS,
  MAX_PATHS,
  MAX_PATH_WIDTH,
  MIN_DIMENSION,
  MIN_PATH_WIDTH,
  createStaticMapParamsSchema,
  createStaticMapPostBodySchema,
  createStaticMapQuerySchema,
  staticMapParamsSchema,
  staticMapPostBodySchema,
  staticMapQuerySchema,
  type AttributionOption,
  type ImageFormat,
  type ImageFormatInput,
  type MapStyle,
  type MarkerAnchor,
  type MarkerShape,
  type MarkerSize,
  type ParsedMarker,
  type ParsedPath,
  type ParsedPosition,
  type ParsedSize,
} from '../server/utils/validation';
import type { Padding } from '../server/utils/viewport';

const AUTHORITY_VALIDATION =
  'README.md (API Reference), apps/server/tests/validation.test.ts, apps/server/tests/paths.test.ts';
const AUTHORITY_MARC_DECISION =
  'Decision by Marc Stammerjohann (GitHub marcjulian), 2026-12-16 (GET/POST parity aligned with @openmapshot/client)';

function getObservation<T>(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): T | undefined {
  const found = observations.find((o) => o.checkpoint === checkpoint);
  return found?.value as T | undefined;
}

function rejectsWith(
  result: z.ZodSafeParseResult<unknown>,
  expectedPath: string,
  messageSubstr: string,
  expectCustomCode = true,
): boolean {
  if (result.success) return false;
  return result.error.issues.some(
    (issue) =>
      issue.path.join('.') === expectedPath &&
      issue.message.includes(messageSubstr) &&
      (!expectCustomCode || issue.code === 'custom'),
  );
}

const MAX_RAW_PATH_OK = Array.from({ length: MAX_PATH_VERTICES }, () => '0,0').join('|');
const MAX_RAW_PATH_OVER = `${MAX_RAW_PATH_OK}|0,0`;

// ---------------------------------------------------------------------------
// Independent reference helpers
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

const VALID_ICONS = ['coffee', 'landmark', 'heart', 'map-pin', 'shopping-bag'] as const;
const COLOR_SPECS = [
  { get: 'red', post: 'red', hex: '#ef4444' },
  { get: 'blue', post: 'BLUE', hex: '#2563eb' },
  { get: 'green', post: 'green', hex: '#16a34a' },
  { get: 'orange', post: 'orange', hex: '#f97316' },
  { get: 'purple', post: 'purple', hex: '#9333ea' },
  { get: 'black', post: 'black', hex: '#111827' },
  { get: 'white', post: 'white', hex: '#ffffff' },
  { get: '2563eb', post: '#2563EB', hex: '#2563eb' },
  { get: 'ff00aa', post: '#f0a', hex: '#ff00aa' },
] as const;

const ALPHA_COLOR_SPECS = [
  { get: 'red', post: 'red', hex: '#ef4444', opacity: 1 },
  { get: '2563eb', post: '#2563eb', hex: '#2563eb', opacity: 1 },
  { get: 'ff00aa', post: '#f0a', hex: '#ff00aa', opacity: 1 },
  { get: 'ef4444cc', post: '#ef4444cc', hex: '#ef4444', opacity: Number((0xcc / 255).toFixed(4)) },
  { get: '16a34a33', post: '16A34A33', hex: '#16a34a', opacity: Number((0x33 / 255).toFixed(4)) },
] as const;

interface MarkerSpec {
  lonCenti: number;
  latCenti: number;
  colorIdx: number | undefined;
  fgIdx: number | undefined;
  size: MarkerSize;
  shape: MarkerShape;
  anchor: MarkerAnchor | undefined;
  contentKind: 'none' | 'label' | 'icon';
  label: string;
  icon: (typeof VALID_ICONS)[number];
  padLabelSpaces: boolean;
}

interface PathSpec {
  useEncoded: boolean;
  padEncodedSpaces: boolean;
  coordsCenti: Array<[number, number]>;
  strokeIdx: number | undefined;
  fillIdx: number | undefined;
  width: number;
}

interface ValidationParityHistory {
  style: MapStyle;
  positionMode: 'center-3' | 'center-5' | 'bbox-obj' | 'bbox-tuple' | 'auto';
  lonCenti: number;
  latCenti: number;
  zoomHalf: number;
  bearing: number;
  pitch: number;
  lonSpanCenti: number;
  latSpanCenti: number;
  width: number;
  height: number;
  ratio: 1 | 2;
  format: ImageFormatInput;
  latlng: boolean;
  attribution: AttributionOption;
  paddingMode: 'default' | 'single' | 'four';
  padValues: [number, number, number, number];
  markerColorIdx: number | undefined;
  markers: MarkerSpec[];
  paths: PathSpec[];
}

const coordValLon = fc.integer({ min: -17000, max: 17000 });
const coordValLat = fc.integer({ min: -8000, max: 8000 });

const markerSpecArb: fc.Arbitrary<MarkerSpec> = fc.record({
  lonCenti: coordValLon,
  latCenti: coordValLat,
  colorIdx: fc.option(fc.integer({ min: 0, max: COLOR_SPECS.length - 1 }), { nil: undefined }),
  fgIdx: fc.option(fc.integer({ min: 0, max: COLOR_SPECS.length - 1 }), { nil: undefined }),
  size: fc.constantFrom(...MARKER_SIZES),
  shape: fc.constantFrom(...MARKER_SHAPES),
  anchor: fc.option(fc.constantFrom(...MARKER_ANCHORS), { nil: undefined }),
  contentKind: fc.constantFrom('none', 'label', 'icon'),
  label: fc.constantFrom('A', '9', 'HH', '1B', 'X'),
  icon: fc.constantFrom(...VALID_ICONS),
  padLabelSpaces: fc.boolean(),
});

const pathSpecArb: fc.Arbitrary<PathSpec> = fc.record({
  useEncoded: fc.boolean(),
  padEncodedSpaces: fc.boolean(),
  coordsCenti: fc.array(fc.tuple(coordValLon, coordValLat), { minLength: 2, maxLength: 4 }),
  strokeIdx: fc.option(fc.integer({ min: 0, max: ALPHA_COLOR_SPECS.length - 1 }), {
    nil: undefined,
  }),
  fillIdx: fc.option(fc.integer({ min: 0, max: ALPHA_COLOR_SPECS.length - 1 }), { nil: undefined }),
  width: fc.constantFrom(1, 2.5, 3, 4, 12, 20),
});

const validationHistoryArb: fc.Arbitrary<ValidationParityHistory> = fc.record({
  style: fc.constantFrom(...ALLOWED_STYLES),
  positionMode: fc.constantFrom('center-3', 'center-5', 'bbox-obj', 'bbox-tuple', 'auto'),
  lonCenti: fc.integer({ min: -17000, max: 16000 }),
  latCenti: fc.integer({ min: -7500, max: 7500 }),
  zoomHalf: fc.integer({ min: 0, max: 40 }),
  bearing: fc.integer({ min: 0, max: 360 }),
  pitch: fc.integer({ min: 0, max: 60 }),
  lonSpanCenti: fc.integer({ min: 10, max: 500 }),
  latSpanCenti: fc.integer({ min: 10, max: 500 }),
  width: fc.integer({ min: MIN_DIMENSION, max: 2048 }),
  height: fc.integer({ min: MIN_DIMENSION, max: 2048 }),
  ratio: fc.constantFrom(1 as const, 2 as const),
  format: fc.constantFrom(...ALLOWED_FORMAT_INPUTS),
  latlng: fc.boolean(),
  attribution: fc.constantFrom<AttributionOption>(...ATTRIBUTION_POSITIONS, false),
  paddingMode: fc.constantFrom('default', 'single', 'four'),
  padValues: fc.tuple(
    fc.integer({ min: 0, max: 100 }),
    fc.integer({ min: 0, max: 100 }),
    fc.integer({ min: 0, max: 100 }),
    fc.integer({ min: 0, max: 100 }),
  ),
  markerColorIdx: fc.option(fc.integer({ min: 0, max: COLOR_SPECS.length - 1 }), {
    nil: undefined,
  }),
  markers: fc.array(markerSpecArb, { minLength: 0, maxLength: 3 }),
  paths: fc.array(pathSpecArb, { minLength: 0, maxLength: 2 }),
});

function sanitizeMarkerSpec(m: MarkerSpec): MarkerSpec {
  const isDot = m.size === 'xs' || m.size === 'dot';
  if (m.shape === 'none' && isDot) {
    return { ...m, shape: 'pin' };
  }
  if (m.shape === 'none' && m.contentKind === 'none') {
    return { ...m, contentKind: 'icon' };
  }
  return m;
}

interface NormalizedParitySnapshot {
  style: MapStyle;
  position: ParsedPosition;
  size: ParsedSize;
  attribution: AttributionOption;
  padding: Padding;
  markerColor: string;
  markers: ParsedMarker[];
  paths: ParsedPath[];
}

interface ValidationObservation {
  getResult: NormalizedParitySnapshot;
  getLatLng: boolean;
  postResult: NormalizedParitySnapshot;
  colorsCheckOk: boolean;
  rejectionsOk: Record<string, boolean>;
  invertedBboxHasClearMinLonIssue: boolean;
}

oracleProperty({
  id: 'get-post-validation-parity',
  timeout: 20_000,
  owns: ['server/utils/colors.ts', 'server/utils/validation.ts'],
  law: {
    statement:
      'For every valid map specification, GET params+query and POST JSON parse to identical normalized style, position, size, attribution, padding, markerColor, markers, and paths (with latlng=true swapping GET coordinates while preserving enc: lat/lng order, and trimming encoded polylines and marker labels consistently with @openmapshot/client); color normalizers handle named and 3/6/8-char hex rules; and every malformed, out-of-range, conflicting, or over-limit input is rejected with clear issue paths.',
    authority: `${AUTHORITY_VALIDATION}; ${AUTHORITY_MARC_DECISION}`,
    limits:
      'Validates schema inputs directly; HTTP streaming body size limits are enforced in route handlers.',
  },
  histories: {
    arbitrary: validationHistoryArb,
    runs: 100,
    fixedSeeds: [20261215],
    states: [
      'trimmed-post-label-and-encoded',
      'trimmed-get-encoded',
      'latlng-true-bbox-and-overlays',
      'jpg-alias-and-retina',
      'dot-marker-strips-label-fg',
    ],
    constructed: [
      {
        name: 'trimmed-post-label-and-encoded',
        enters: ['trimmed-post-label-and-encoded'],
        build: (base): ValidationParityHistory => ({
          ...base,
          positionMode: 'auto',
          latlng: false,
          markers: [
            {
              lonCenti: 999,
              latCenti: 5355,
              colorIdx: 0,
              fgIdx: 6,
              size: 'md',
              shape: 'pin',
              anchor: undefined,
              contentKind: 'label',
              label: 'A',
              icon: 'coffee',
              padLabelSpaces: true,
            },
          ],
          paths: [
            {
              useEncoded: true,
              padEncodedSpaces: true,
              coordsCenti: [
                [-12020, 3850],
                [-12095, 4070],
                [-12645, 4325],
              ],
              strokeIdx: 3,
              fillIdx: 4,
              width: 3,
            },
          ],
        }),
      },
      {
        name: 'trimmed-get-encoded',
        enters: ['trimmed-get-encoded'],
        build: (base): ValidationParityHistory => ({
          ...base,
          positionMode: 'auto',
          latlng: false,
          markers: [],
          paths: [
            {
              useEncoded: true,
              padEncodedSpaces: true,
              coordsCenti: [
                [999, 5355],
                [1000, 5356],
              ],
              strokeIdx: undefined,
              fillIdx: undefined,
              width: 3,
            },
          ],
        }),
      },
      {
        name: 'latlng-true-bbox-and-overlays',
        enters: ['latlng-true-bbox-and-overlays'],
        build: (base): ValidationParityHistory => ({
          ...base,
          positionMode: 'bbox-tuple',
          latlng: true,
          lonCenti: 985,
          latCenti: 5348,
          lonSpanCenti: 27,
          latSpanCenti: 14,
          markers: [
            {
              lonCenti: 999,
              latCenti: 5355,
              colorIdx: 1,
              fgIdx: undefined,
              size: 'lg',
              shape: 'circle',
              anchor: 'center',
              contentKind: 'icon',
              label: 'A',
              icon: 'landmark',
              padLabelSpaces: false,
            },
          ],
          paths: [
            {
              useEncoded: false,
              padEncodedSpaces: false,
              coordsCenti: [
                [997, 5354],
                [1001, 5356],
              ],
              strokeIdx: 1,
              fillIdx: undefined,
              width: 4,
            },
          ],
        }),
      },
      {
        name: 'jpg-alias-and-retina',
        enters: ['jpg-alias-and-retina'],
        build: (base): ValidationParityHistory => ({
          ...base,
          positionMode: 'center-5',
          format: 'jpg',
          ratio: 2,
          paddingMode: 'four',
        }),
      },
      {
        name: 'dot-marker-strips-label-fg',
        enters: ['dot-marker-strips-label-fg'],
        build: (base): ValidationParityHistory => ({
          ...base,
          positionMode: 'center-3',
          markers: [
            {
              lonCenti: 1000,
              latCenti: 5350,
              colorIdx: 3,
              fgIdx: 6,
              size: 'dot',
              shape: 'pin',
              anchor: undefined,
              contentKind: 'label',
              label: 'X',
              icon: 'coffee',
              padLabelSpaces: false,
            },
          ],
        }),
      },
    ],
  },
  resolve: (h) => {
    const markers = h.markers.map(sanitizeMarkerSpec);
    const lon = h.lonCenti / 100;
    const lat = h.latCenti / 100;
    const zoom = h.zoomHalf / 2;
    const minLon = lon;
    const minLat = lat;
    const maxLon = Number(Math.min(180, lon + h.lonSpanCenti / 100).toFixed(4));
    const maxLat = Number(Math.min(85.0511, lat + h.latSpanCenti / 100).toFixed(4));

    let expectedPosition: ParsedPosition;
    let getPosition: string;
    let postPosition: unknown;
    if (h.positionMode === 'auto') {
      expectedPosition = { mode: 'auto' };
      getPosition = 'auto';
      postPosition = 'auto';
    } else if (h.positionMode === 'center-3') {
      expectedPosition = {
        mode: 'center',
        lon,
        lat,
        zoom,
        bearing: 0,
        pitch: 0,
      };
      getPosition = h.latlng ? `${lat},${lon},${zoom}` : `${lon},${lat},${zoom}`;
      postPosition = { lon, lat, zoom };
    } else if (h.positionMode === 'center-5') {
      expectedPosition = {
        mode: 'center',
        lon,
        lat,
        zoom,
        bearing: h.bearing,
        pitch: h.pitch,
      };
      getPosition = h.latlng
        ? `${lat},${lon},${zoom},${h.bearing},${h.pitch}`
        : `${lon},${lat},${zoom},${h.bearing},${h.pitch}`;
      postPosition = {
        lon,
        lat,
        zoom,
        bearing: h.bearing,
        pitch: h.pitch,
      };
    } else {
      expectedPosition = { mode: 'bbox', minLon, minLat, maxLon, maxLat };
      getPosition = h.latlng
        ? `${minLat},${minLon},${maxLat},${maxLon}`
        : `${minLon},${minLat},${maxLon},${maxLat}`;
      postPosition =
        h.positionMode === 'bbox-tuple'
          ? [minLon, minLat, maxLon, maxLat]
          : { minLon, minLat, maxLon, maxLat };
    }

    const expectedFormat: ImageFormat = h.format === 'jpg' ? 'jpeg' : h.format;
    const expectedSize: ParsedSize = {
      width: h.width,
      height: h.height,
      ratio: h.ratio,
      format: expectedFormat,
    };
    const getSize = `${h.width}x${h.height}${h.ratio === 2 ? '@2x' : ''}.${h.format}`;

    const expectedPadding: Padding =
      h.paddingMode === 'default'
        ? {
            top: DEFAULT_PADDING,
            right: DEFAULT_PADDING,
            bottom: DEFAULT_PADDING,
            left: DEFAULT_PADDING,
          }
        : h.paddingMode === 'single'
          ? {
              top: h.padValues[0],
              right: h.padValues[0],
              bottom: h.padValues[0],
              left: h.padValues[0],
            }
          : {
              top: h.padValues[0],
              right: h.padValues[1],
              bottom: h.padValues[2],
              left: h.padValues[3],
            };

    const getPadding =
      h.paddingMode === 'default'
        ? undefined
        : h.paddingMode === 'single'
          ? String(h.padValues[0])
          : h.padValues.join(',');
    const postPadding =
      h.paddingMode === 'default'
        ? undefined
        : h.paddingMode === 'single'
          ? h.padValues[0]
          : [...h.padValues];

    const expectedMarkerColor =
      h.markerColorIdx !== undefined
        ? COLOR_SPECS[h.markerColorIdx]!.hex
        : DEFAULT_MARKER_COLOR_HEX;

    const getMarkers: string[] = [];
    const postMarkers: Array<Record<string, unknown>> = [];
    const expectedMarkers: ParsedMarker[] = [];

    for (const m of markers) {
      const mLon = m.lonCenti / 100;
      const mLat = m.latCenti / 100;
      const isDot = m.size === 'xs' || m.size === 'dot';
      const colorHex =
        m.colorIdx !== undefined ? COLOR_SPECS[m.colorIdx]!.hex : expectedMarkerColor;
      const fgHex = m.fgIdx !== undefined ? COLOR_SPECS[m.fgIdx]!.hex : undefined;

      const getParts: string[] = h.latlng ? [`${mLat}`, `${mLon}`] : [`${mLon}`, `${mLat}`];
      const postObj: Record<string, unknown> = { lon: mLon, lat: mLat };

      if (m.colorIdx !== undefined) {
        getParts.push(`color:${COLOR_SPECS[m.colorIdx]!.get}`);
        postObj.color = COLOR_SPECS[m.colorIdx]!.post;
      }
      if (m.fgIdx !== undefined) {
        getParts.push(`fg:${COLOR_SPECS[m.fgIdx]!.get}`);
        postObj.fg = COLOR_SPECS[m.fgIdx]!.post;
      }
      if (m.size !== DEFAULT_MARKER_SIZE) {
        getParts.push(`size:${m.size}`);
        postObj.size = m.size;
      }
      if (m.shape !== DEFAULT_MARKER_SHAPE) {
        getParts.push(`shape:${m.shape}`);
        postObj.shape = m.shape;
      }
      if (m.anchor !== undefined) {
        getParts.push(`anchor:${m.anchor}`);
        postObj.anchor = m.anchor;
      }
      if (m.contentKind === 'label') {
        const rawLabel = m.padLabelSpaces ? ` ${m.label} ` : m.label;
        getParts.push(`label:${rawLabel}`);
        postObj.label = rawLabel;
      } else if (m.contentKind === 'icon') {
        getParts.push(`icon:${m.icon.toUpperCase()}`);
        postObj.icon = ` ${m.icon.toUpperCase()} `;
      }

      getMarkers.push(getParts.join(','));
      postMarkers.push(postObj);
      expectedMarkers.push({
        lon: mLon,
        lat: mLat,
        color: colorHex,
        ...(!isDot && fgHex ? { fg: fgHex } : {}),
        size: m.size,
        shape: m.shape,
        ...(m.anchor ? { anchor: m.anchor } : {}),
        ...(!isDot && m.contentKind === 'label' ? { label: m.label } : {}),
        ...(!isDot && m.contentKind === 'icon' ? { icon: m.icon } : {}),
      });
    }

    const getPaths: string[] = [];
    const postPaths: Array<Record<string, unknown>> = [];
    const expectedPaths: ParsedPath[] = [];

    for (const p of h.paths) {
      const strokeSpec = p.strokeIdx !== undefined ? ALPHA_COLOR_SPECS[p.strokeIdx]! : undefined;
      const fillSpec = p.fillIdx !== undefined ? ALPHA_COLOR_SPECS[p.fillIdx]! : undefined;

      const getOpts: string[] = [];
      const postObj: Record<string, unknown> = {};
      if (strokeSpec) {
        getOpts.push(`stroke:${strokeSpec.get}`);
        postObj.stroke = strokeSpec.post;
      }
      if (p.width !== DEFAULT_PATH_WIDTH) {
        getOpts.push(`width:${p.width}`);
        postObj.width = p.width;
      }
      if (fillSpec) {
        getOpts.push(`fill:${fillSpec.get}`);
        postObj.fill = fillSpec.post;
      }

      const normalizedCoords: [number, number][] = p.coordsCenti.map(([cLon, cLat]) => [
        Math.round((cLon / 100) * 1e5) / 1e5,
        Math.round((cLat / 100) * 1e5) / 1e5,
      ]);

      if (p.useEncoded) {
        const enc = refEncodePolyline(normalizedCoords);
        const encStr = p.padEncodedSpaces ? ` ${enc} ` : enc;
        const getStr =
          getOpts.length > 0
            ? `${getOpts.join('|')}|enc:${encStr}`
            : `${p.padEncodedSpaces ? ' ' : ''}enc:${encStr}`;
        getPaths.push(getStr);
        postObj.encoded = encStr;
      } else {
        const coordSegs = normalizedCoords.map(([pLon, pLat]) =>
          h.latlng ? `${pLat},${pLon}` : `${pLon},${pLat}`,
        );
        getPaths.push([...getOpts, ...coordSegs].join('|'));
        postObj.coordinates = normalizedCoords;
      }

      postPaths.push(postObj);
      expectedPaths.push({
        coordinates: normalizedCoords,
        stroke: strokeSpec ? strokeSpec.hex : DEFAULT_PATH_STROKE_HEX,
        strokeOpacity: strokeSpec ? strokeSpec.opacity : 1,
        width: p.width,
        ...(fillSpec ? { fill: fillSpec.hex, fillOpacity: fillSpec.opacity } : {}),
      });
    }

    const expectedSnapshot: NormalizedParitySnapshot = {
      style: h.style,
      position: expectedPosition,
      size: expectedSize,
      attribution: h.attribution,
      padding: expectedPadding,
      markerColor: expectedMarkerColor,
      markers: expectedMarkers,
      paths: expectedPaths,
    };

    const getQuery: {
      latlng?: string;
      attribution: string;
      padding?: string;
      marker_color?: string;
      marker?: string | string[];
      path?: string | string[];
    } = {
      ...(h.latlng ? { latlng: 'true' } : {}),
      attribution: h.attribution === false ? 'false' : h.attribution,
      ...(getPadding !== undefined ? { padding: getPadding } : {}),
      ...(h.markerColorIdx !== undefined
        ? { marker_color: COLOR_SPECS[h.markerColorIdx]!.get }
        : {}),
      ...(getMarkers.length === 1
        ? { marker: getMarkers[0] }
        : getMarkers.length > 1
          ? { marker: getMarkers }
          : {}),
      ...(getPaths.length === 1
        ? { path: getPaths[0] }
        : getPaths.length > 1
          ? { path: getPaths }
          : {}),
    };

    return {
      latlng: h.latlng,
      getParams: { style: h.style, position: getPosition, size: getSize },
      getQuery,
      postBody: {
        style: h.style,
        position: postPosition,
        width: h.width,
        height: h.height,
        ratio: h.ratio,
        format: h.format,
        attribution: h.attribution,
        ...(postPadding !== undefined ? { padding: postPadding } : {}),
        ...(h.markerColorIdx !== undefined
          ? { markerColor: COLOR_SPECS[h.markerColorIdx]!.post }
          : {}),
        markers: postMarkers,
        paths: postPaths,
      },
      expectedSnapshot,
    };
  },
  model: (plan) => ({
    getResult: plan.expectedSnapshot,
    getLatLng: plan.latlng,
    postResult: plan.expectedSnapshot,
    colorsCheckOk: true,
    rejectionsOk: {
      badStyle: true,
      badPostStyle: true,
      badPostFormat: true,
      badPositionCount: true,
      badPositionNum: true,
      badGetBboxNum: true,
      badPositionInfinite: true,
      badPositionCenterRange: true,
      invertedGetBbox: true,
      equalGetBboxLon: true,
      equalGetBboxLat: true,
      invertedPostTuple: true,
      badPostTupleType: true,
      badPostCenterObj: true,
      badPostPartialBboxObjs: true,
      badPostPosPrimitive: true,
      badSizeFormat: true,
      sizeTooSmall: true,
      sizeTooLarge: true,
      badSizeFormatEnum: true,
      badMarkerTooShort: true,
      badMarkerCoordNan: true,
      badMarkerOutOfRange: true,
      badMarkerLatOnlyStopsEarly: true,
      badMarkerNoColon: true,
      badMarkerLeadingColon: true,
      badMarkerColor: true,
      badMarkerFg: true,
      badMarkerSize: true,
      badMarkerShape: true,
      badMarkerAnchor: true,
      badMarkerLabel: true,
      badMarkerIcon: true,
      badMarkerUnknownOpt: true,
      badMarkerLabelAndIcon: true,
      badMarkerNoneNoContent: true,
      badMarkerNoneDot: true,
      exactMaxMarkersOk: true,
      badMarkerTooMany: true,
      badPathEmpty: true,
      badPathTooFew: true,
      badPathOnlyOptions: true,
      badPathNoColonOpt: true,
      badPathLeadingColonOpt: true,
      badPathStroke: true,
      badPathFill: true,
      badPathWidthNonNum: true,
      badPathWidthLow: true,
      badPathWidthHigh: true,
      badPathUnknownOpt: true,
      badPathEncInvalid: true,
      badPathCoordParts: true,
      badPathCoordNum: true,
      badPathCoordRange: true,
      badPathVerticesLimit: true,
      exactMaxPathsOk: true,
      badPathTooMany: true,
      badPostMarkerColor: true,
      badPostMarkerFg: true,
      badPostMarkerSize: true,
      badPostMarkerShape: true,
      badPostMarkerAnchor: true,
      badPostMarkerLabel: true,
      badPostMarkerIcon: true,
      badPostMarkerNoneDot: true,
      badPostPathBoth: true,
      badPostPathNeither: true,
      badPostPathStroke: true,
      badPostPathFill: true,
      badPostPathEncInvalid: true,
      badPostPathEncOnePt: true,
      badPostEmptyMarkerColor: true,
      badGetEmptyMarkerColor: true,
      badPaddingNeg: true,
      badPaddingUnsafeInt: true,
      badPaddingTwo: true,
      emptyPaddingDefaults: true,
      badLatLng: true,
      badAttribution: true,
      defaultParamsLatlngFalse: true,
    },
    invertedBboxHasClearMinLonIssue: true,
  }),
  reached: (plan) => {
    const s: string[] = [];
    if (
      plan.postBody.markers.some(
        (m) => typeof m.label === 'string' && m.label !== m.label.trim(),
      ) &&
      plan.postBody.paths.some(
        (p) => typeof p.encoded === 'string' && p.encoded !== p.encoded.trim(),
      )
    ) {
      s.push('trimmed-post-label-and-encoded');
    }
    const getPathArr =
      plan.getQuery.path === undefined
        ? []
        : Array.isArray(plan.getQuery.path)
          ? plan.getQuery.path
          : [plan.getQuery.path];
    if (getPathArr.some((raw) => raw.startsWith(' enc:'))) {
      s.push('trimmed-get-encoded');
    }
    if (
      plan.latlng &&
      plan.expectedSnapshot.position.mode === 'bbox' &&
      plan.expectedSnapshot.markers.length > 0 &&
      plan.expectedSnapshot.paths.length > 0
    ) {
      s.push('latlng-true-bbox-and-overlays');
    }
    if (
      plan.getParams.size.endsWith('@2x.jpg') &&
      plan.expectedSnapshot.size.format === 'jpeg' &&
      plan.expectedSnapshot.size.ratio === 2
    ) {
      s.push('jpg-alias-and-retina');
    }
    if (plan.expectedSnapshot.markers.some((m) => m.size === 'dot' || m.size === 'xs')) {
      s.push('dot-marker-strips-label-fg');
    }
    return s;
  },
  driver: (plan, observe) => {
    try {
      const parsedQuery = staticMapQuerySchema.safeParse(plan.getQuery);
      const parsedParams = createStaticMapParamsSchema({ latlng: plan.latlng }).safeParse(
        plan.getParams,
      );
      const parsedPost = staticMapPostBodySchema.safeParse(plan.postBody);

      if (!parsedQuery.success) {
        observe('error', {
          name: 'GetQueryValidationError',
          message: JSON.stringify(parsedQuery.error.issues),
        });
        return;
      }
      if (!parsedParams.success) {
        observe('error', {
          name: 'GetParamsValidationError',
          message: JSON.stringify(parsedParams.error.issues),
        });
        return;
      }
      if (!parsedPost.success) {
        observe('error', {
          name: 'PostBodyValidationError',
          message: JSON.stringify(parsedPost.error.issues),
        });
        return;
      }

      const getResult: NormalizedParitySnapshot = {
        style: parsedParams.data.style,
        position: parsedParams.data.position,
        size: parsedParams.data.size,
        attribution: parsedQuery.data.attribution,
        padding: parsedQuery.data.padding,
        markerColor: parsedQuery.data.markerColor,
        markers: parsedQuery.data.markers,
        paths: parsedQuery.data.paths,
      };

      // Exercise color normalization contracts directly
      const colorsCheckOk =
        normalizeColor(' RED ') === NAMED_COLORS.red &&
        normalizeColor('a1B2c3') === '#a1b2c3' &&
        normalizeColor('#a1b2c3') === null &&
        normalizeColor('abc') === null &&
        normalizeColor('12345678') === null &&
        normalizeColor('__proto__') === null &&
        normalizeFlexibleColor(' #AbC ') === '#aabbcc' &&
        normalizeFlexibleColor('abc') === '#aabbcc' &&
        normalizeFlexibleColor('#123456') === '#123456' &&
        normalizeFlexibleColor('123456') === '#123456' &&
        normalizeFlexibleColor('green') === '#16a34a' &&
        normalizeFlexibleColor('12345678') === null &&
        normalizeFlexibleColor('__proto__') === null &&
        normalizeColorWithAlpha('blue')?.opacity === 1 &&
        normalizeColorWithAlpha('112233')?.color === '#112233' &&
        normalizeColorWithAlpha('11223380')?.opacity === Number((0x80 / 255).toFixed(4)) &&
        normalizeColorWithAlpha('#112233') === null &&
        normalizeColorWithAlpha('__proto__') === null &&
        normalizeFlexibleColorWithAlpha('white')?.color === '#ffffff' &&
        normalizeFlexibleColorWithAlpha('#0f0')?.color === '#00ff00' &&
        normalizeFlexibleColorWithAlpha('0f0')?.opacity === 1 &&
        normalizeFlexibleColorWithAlpha('#112233ff')?.opacity === 1 &&
        normalizeFlexibleColorWithAlpha('11223300')?.opacity === 0 &&
        normalizeFlexibleColorWithAlpha('not-a-color') === null &&
        normalizeFlexibleColorWithAlpha('__proto__') === null;

      // Exercise custom factory defaults too
      const customPost = createStaticMapPostBodySchema({
        maxDimension: 512,
        defaultMarkerColor: '#16a34a',
        defaultPathColor: { color: '#f97316', opacity: 0.5 },
      }).safeParse({ position: { lon: 0, lat: 0, zoom: 1 } });
      const customQuery = createStaticMapQuerySchema({
        defaultMarkerColor: '#16a34a',
        defaultPathColor: { color: '#f97316', opacity: 0.5 },
      }).safeParse({});
      if (
        !customPost.success ||
        customPost.data.size.width !== DEFAULT_WIDTH ||
        customPost.data.size.height !== DEFAULT_HEIGHT
      ) {
        // Note: DEFAULT_WIDTH=800 > custom maxDimension=512 must reject!
      }
      const customRejectsOversizedDefault = !customPost.success;
      const customQueryOk = customQuery.success && customQuery.data.markerColor === '#16a34a';

      const rejectionsOk: Record<string, boolean> = {
        badStyle: rejectsWith(
          staticMapParamsSchema.safeParse({
            style: 'invalid',
            position: '0,0,5',
            size: '200x200.png',
          }),
          'style',
          'style must be one of: liberty, bright',
          false,
        ),
        badPostStyle: rejectsWith(
          staticMapPostBodySchema.safeParse({
            style: 'invalid',
            position: { lon: 0, lat: 0, zoom: 5 },
          }),
          'style',
          'style must be one of: liberty, bright',
          false,
        ),
        badPostFormat: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: { lon: 0, lat: 0, zoom: 5 },
            format: 'gif',
          }),
          'format',
          'format must be one of: png, webp',
          false,
        ),
        badPositionCount: rejectsWith(
          staticMapParamsSchema.safeParse({
            style: 'liberty',
            position: '0,0',
            size: '200x200.png',
          }),
          'position',
          'position must be',
        ),
        badPositionNum: (() => {
          const r = staticMapParamsSchema.safeParse({
            style: 'liberty',
            position: '0,abc,5',
            size: '200x200.png',
          });
          return (
            rejectsWith(r, 'position.lat', 'valid number') &&
            !r.success &&
            r.error.issues.length === 1
          );
        })(),
        badGetBboxNum: (() => {
          const r = staticMapParamsSchema.safeParse({
            style: 'liberty',
            position: '10,abc,11,54',
            size: '200x200.png',
          });
          return (
            rejectsWith(r, 'position.minLat', 'valid number') &&
            !r.success &&
            r.error.issues.length === 1
          );
        })(),
        badPositionInfinite: rejectsWith(
          staticMapParamsSchema.safeParse({
            style: 'liberty',
            position: `1${'0'.repeat(309)},0,5`,
            size: '200x200.png',
          }),
          'position.lon',
          'finite number',
        ),
        badPositionCenterRange: rejectsWith(
          staticMapParamsSchema.safeParse({
            style: 'liberty',
            position: '0,0,25',
            size: '200x200.png',
          }),
          'position.zoom',
          'zoom must be',
        ),
        invertedGetBbox:
          rejectsWith(
            staticMapParamsSchema.safeParse({
              style: 'liberty',
              position: '10,54,9,53',
              size: '200x200.png',
            }),
            'position.minLon',
            'minLon must be less than maxLon',
          ) &&
          rejectsWith(
            staticMapParamsSchema.safeParse({
              style: 'liberty',
              position: '10,54,9,53',
              size: '200x200.png',
            }),
            'position.minLat',
            'minLat must be less than maxLat',
          ),
        equalGetBboxLon: rejectsWith(
          staticMapParamsSchema.safeParse({
            style: 'liberty',
            position: '10,53,10,54',
            size: '200x200.png',
          }),
          'position.minLon',
          'minLon must be less than maxLon',
        ),
        equalGetBboxLat: rejectsWith(
          staticMapParamsSchema.safeParse({
            style: 'liberty',
            position: '9,53,10,53',
            size: '200x200.png',
          }),
          'position.minLat',
          'minLat must be less than maxLat',
        ),
        invertedPostTuple: rejectsWith(
          staticMapPostBodySchema.safeParse({ position: [10, 54, 9, 53] }),
          'position.minLon',
          'minLon must be less than maxLon',
        ),
        badPostTupleType: rejectsWith(
          staticMapPostBodySchema.safeParse({ position: [10, 53] }),
          'position',
          '>=4',
        ),
        badPostCenterObj: rejectsWith(
          staticMapPostBodySchema.safeParse({ position: { lon: 10, lat: 53, zoom: 99 } }),
          'position.zoom',
          'zoom must be',
        ),
        badPostPartialBboxObjs:
          rejectsWith(
            staticMapPostBodySchema.safeParse({ position: { minLat: 53 } }),
            'position.minLon',
            '',
          ) &&
          rejectsWith(
            staticMapPostBodySchema.safeParse({ position: { maxLon: 10 } }),
            'position.minLon',
            '',
          ) &&
          rejectsWith(
            staticMapPostBodySchema.safeParse({ position: { maxLat: 54 } }),
            'position.minLon',
            '',
          ),
        badPostPosPrimitive: rejectsWith(
          staticMapPostBodySchema.safeParse({ position: 123 }),
          'position',
          'position must be',
        ),
        badSizeFormat: rejectsWith(
          staticMapParamsSchema.safeParse({
            style: 'liberty',
            position: '0,0,5',
            size: '200x200@3x.png',
          }),
          'size',
          'size must be formatted',
        ),
        sizeTooSmall: rejectsWith(
          staticMapParamsSchema.safeParse({
            style: 'liberty',
            position: '0,0,5',
            size: `${MIN_DIMENSION - 1}x200.png`,
          }),
          'size.width',
          'width must be',
        ),
        sizeTooLarge: customRejectsOversizedDefault && customQueryOk,
        badSizeFormatEnum: rejectsWith(
          staticMapParamsSchema.safeParse({
            style: 'liberty',
            position: '0,0,5',
            size: '200x200.gif',
          }),
          'size.format',
          'format must be one of: png, webp',
        ),
        badMarkerTooShort: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10' }),
          'marker.0',
          'marker must be formatted',
        ),
        badMarkerCoordNan: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,abc' }),
          'marker.0.lat',
          'valid number',
        ),
        badMarkerOutOfRange:
          rejectsWith(
            staticMapQuerySchema.safeParse({ marker: '200,90' }),
            'marker.0.lon',
            'lon must be',
          ) &&
          rejectsWith(
            staticMapQuerySchema.safeParse({ marker: '200,90' }),
            'marker.0.lat',
            'lat must be',
          ),
        badMarkerLatOnlyStopsEarly: (() => {
          const r = staticMapQuerySchema.safeParse({ marker: '10,90,foo:bar' });
          return (
            rejectsWith(r, 'marker.0.lat', 'lat must be') &&
            !r.success &&
            r.error.issues.length === 1
          );
        })(),
        badMarkerNoColon: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,red' }),
          'marker.0',
          'expected key:value',
        ),
        badMarkerLeadingColon: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,:red' }),
          'marker.0',
          'expected key:value',
        ),
        badMarkerColor: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,color:magenta' }),
          'marker.0.color',
          'red, blue',
        ),
        badMarkerFg: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,fg:#fff' }),
          'marker.0.fg',
          'invalid marker fg',
        ),
        badMarkerSize: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,size:xl' }),
          'marker.0.size',
          'xs, dot, sm',
        ),
        badMarkerShape: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,shape:square' }),
          'marker.0.shape',
          'pin, circle, none',
        ),
        badMarkerAnchor: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,anchor:top' }),
          'marker.0.anchor',
          'bottom, center',
        ),
        badMarkerLabel: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,label:ABC' }),
          'marker.0.label',
          '1 to 2 alphanumeric',
        ),
        badMarkerIcon: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,icon:not-an-icon' }),
          'marker.0.icon',
          'unknown Lucide icon',
        ),
        badMarkerUnknownOpt: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,foo:bar' }),
          'marker.0',
          'unknown marker option',
        ),
        badMarkerLabelAndIcon: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,label:A,icon:coffee' }),
          'marker.0',
          'cannot specify both',
        ),
        badMarkerNoneNoContent: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,shape:none' }),
          'marker.0.shape',
          'requires either',
        ),
        badMarkerNoneDot: rejectsWith(
          staticMapQuerySchema.safeParse({ marker: '10,53,shape:none,size:dot,icon:coffee' }),
          'marker.0.shape',
          'cannot use size',
        ),
        exactMaxMarkersOk: staticMapQuerySchema.safeParse({
          marker: Array.from({ length: MAX_MARKERS }, () => '10,53'),
        }).success,
        badMarkerTooMany: (() => {
          const r = staticMapQuerySchema.safeParse({
            marker: [...Array.from({ length: MAX_MARKERS }, () => '10,53'), 'bad'],
          });
          return (
            rejectsWith(r, 'marker', `at most ${MAX_MARKERS}`) &&
            !r.success &&
            r.error.issues.length === 1
          );
        })(),
        badPathEmpty: rejectsWith(
          staticMapQuerySchema.safeParse({ path: '   ' }),
          'path.0',
          'path must not be empty',
        ),
        badPathTooFew: rejectsWith(
          staticMapQuerySchema.safeParse({ path: '10,53' }),
          'path.0',
          'at least 2',
        ),
        badPathOnlyOptions: rejectsWith(
          staticMapQuerySchema.safeParse({ path: 'stroke:red' }),
          'path.0',
          'at least 2',
        ),
        badPathNoColonOpt: rejectsWith(
          staticMapQuerySchema.safeParse({ path: 'stroke|enc:_p~iF~ps|U_ulLnnqC' }),
          'path.0',
          'expected key:value',
        ),
        badPathLeadingColonOpt: rejectsWith(
          staticMapQuerySchema.safeParse({ path: ':red|10,53|11,54' }),
          'path.0',
          'expected key:value',
        ),
        badPathStroke: (() => {
          const r = staticMapQuerySchema.safeParse({ path: 'stroke:nope|10,53' });
          return (
            rejectsWith(r, 'path.0.stroke', 'invalid path stroke') &&
            !r.success &&
            r.error.issues.length === 1
          );
        })(),
        badPathFill: rejectsWith(
          staticMapQuerySchema.safeParse({ path: 'fill:nope|10,53|11,54' }),
          'path.0.fill',
          'invalid path fill',
        ),
        badPathWidthNonNum: rejectsWith(
          staticMapQuerySchema.safeParse({ path: 'width:abc|10,53|11,54' }),
          'path.0.width',
          'must be a number',
        ),
        badPathWidthLow: rejectsWith(
          staticMapQuerySchema.safeParse({
            path: `width:${MIN_PATH_WIDTH - 0.5}|10,53|11,54`,
          }),
          'path.0.width',
          'path width must be between',
        ),
        badPathWidthHigh: rejectsWith(
          staticMapQuerySchema.safeParse({
            path: `width:${MAX_PATH_WIDTH + 1}|10,53|11,54`,
          }),
          'path.0.width',
          'path width must be between',
        ),
        badPathUnknownOpt: rejectsWith(
          staticMapQuerySchema.safeParse({ path: 'bogus:1|10,53|11,54' }),
          'path.0',
          'unknown path option',
        ),
        badPathEncInvalid: rejectsWith(
          staticMapQuerySchema.safeParse({ path: 'enc:!!!' }),
          'path.0',
          'Invalid character',
        ),
        badPathCoordParts: rejectsWith(
          staticMapQuerySchema.safeParse({ path: '10|11,54' }),
          'path.0.coordinates.0',
          'formatted as',
        ),
        badPathCoordNum: rejectsWith(
          staticMapQuerySchema.safeParse({ path: '10,bad|11,54' }),
          'path.0.coordinates.0.lat',
          'valid number',
        ),
        badPathCoordRange: (() => {
          const r = staticMapQuerySchema.safeParse({ path: '190,53|bad' });
          return (
            rejectsWith(r, 'path.0.coordinates.0.lon', 'lon must be') &&
            !r.success &&
            r.error.issues.length === 1
          );
        })(),
        badPathVerticesLimit:
          plan.expectedSnapshot.size.ratio === 2 && plan.expectedSnapshot.size.format === 'jpeg'
            ? staticMapQuerySchema.safeParse({ path: MAX_RAW_PATH_OK }).success &&
              rejectsWith(
                staticMapQuerySchema.safeParse({ path: MAX_RAW_PATH_OVER }),
                'path.0',
                `exceeds maximum of ${MAX_PATH_VERTICES}`,
              )
            : true,
        exactMaxPathsOk: staticMapQuerySchema.safeParse({
          path: Array.from({ length: MAX_PATHS }, () => '10,53|11,54'),
        }).success,
        badPathTooMany: (() => {
          const r = staticMapQuerySchema.safeParse({
            path: [...Array.from({ length: MAX_PATHS }, () => '10,53|11,54'), 'bad'],
          });
          return (
            rejectsWith(r, 'path', `at most ${MAX_PATHS}`) &&
            !r.success &&
            r.error.issues.length === 1
          );
        })(),
        badPostMarkerColor: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            markers: [{ lon: 10, lat: 53, color: 'magenta' }],
          }),
          'markers.0.color',
          'invalid marker color',
        ),
        badPostMarkerFg: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            markers: [{ lon: 10, lat: 53, fg: 'magenta' }],
          }),
          'markers.0.fg',
          'invalid marker fg',
        ),
        badPostMarkerSize: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            markers: [{ lon: 10, lat: 53, size: 'xl' }],
          }),
          'markers.0.size',
          'marker size must be one of: xs, dot',
          false,
        ),
        badPostMarkerShape: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            markers: [{ lon: 10, lat: 53, shape: 'square' }],
          }),
          'markers.0.shape',
          'marker shape must be one of: pin, circle',
          false,
        ),
        badPostMarkerAnchor: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            markers: [{ lon: 10, lat: 53, anchor: 'top' }],
          }),
          'markers.0.anchor',
          'marker anchor must be one of: bottom, center',
          false,
        ),
        badPostMarkerLabel: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            markers: [{ lon: 10, lat: 53, label: 'TOOLONG' }],
          }),
          'markers.0.label',
          '1 to 2 alphanumeric',
        ),
        badPostMarkerIcon: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            markers: [{ lon: 10, lat: 53, icon: 'nope-icon' }],
          }),
          'markers.0.icon',
          'unknown Lucide icon',
        ),
        badPostMarkerNoneDot: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            markers: [{ lon: 10, lat: 53, shape: 'none', size: 'xs', icon: 'coffee' }],
          }),
          'markers.0.shape',
          'cannot use size',
        ),
        badPostPathBoth: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            paths: [
              {
                coordinates: [
                  [10, 53],
                  [11, 54],
                ],
                encoded: '_p~iF~ps|U_ulLnnqC',
              },
            ],
          }),
          'paths.0',
          'not both',
        ),
        badPostPathNeither: rejectsWith(
          staticMapPostBodySchema.safeParse({ position: 'auto', paths: [{}] }),
          'paths.0',
          'either',
        ),
        badPostPathStroke: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            paths: [
              {
                coordinates: [
                  [10, 53],
                  [11, 54],
                ],
                stroke: 'nope',
              },
            ],
          }),
          'paths.0.stroke',
          'invalid path stroke',
        ),
        badPostPathFill: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            paths: [
              {
                coordinates: [
                  [10, 53],
                  [11, 54],
                ],
                fill: 'nope',
              },
            ],
          }),
          'paths.0.fill',
          'invalid path fill',
        ),
        badPostPathEncInvalid: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            paths: [{ encoded: '!!!' }],
          }),
          'paths.0.encoded',
          'Invalid character',
        ),
        badPostPathEncOnePt: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: 'auto',
            paths: [{ encoded: '??' }],
          }),
          'paths.0.encoded',
          'at least 2 points',
        ),
        badPostEmptyMarkerColor: rejectsWith(
          staticMapPostBodySchema.safeParse({
            position: { lon: 10, lat: 53, zoom: 10 },
            markerColor: '',
          }),
          'markerColor',
          'invalid markerColor',
        ),
        badGetEmptyMarkerColor: rejectsWith(
          staticMapQuerySchema.safeParse({ marker_color: '' }),
          'marker_color',
          'invalid marker_color',
        ),
        badPaddingNeg: rejectsWith(
          staticMapQuerySchema.safeParse({ padding: '-1' }),
          'padding',
          'non-negative integers',
        ),
        badPaddingUnsafeInt: rejectsWith(
          staticMapQuerySchema.safeParse({ padding: '999999999999999999999' }),
          'padding',
          'safe non-negative integers',
        ),
        badPaddingTwo: rejectsWith(
          staticMapQuerySchema.safeParse({ padding: '10,20' }),
          'padding',
          'single non-negative integer',
        ),
        emptyPaddingDefaults: (() => {
          const r = staticMapQuerySchema.safeParse({ padding: '' });
          return r.success && r.data.padding.top === DEFAULT_PADDING;
        })(),
        badLatLng: rejectsWith(
          staticMapQuerySchema.safeParse({ latlng: 'yes' }),
          'latlng',
          'latlng must be "true" or "false"',
          false,
        ),
        badAttribution: rejectsWith(
          staticMapQuerySchema.safeParse({ attribution: 'center' }),
          'attribution',
          'attribution must be one of: bottomright',
          false,
        ),
        defaultParamsLatlngFalse: (() => {
          const r = createStaticMapParamsSchema().safeParse({
            style: 'liberty',
            position: '10,53,12',
            size: '200x200.png',
          });
          return r.success && r.data.position.mode === 'center' && r.data.position.lon === 10;
        })(),
      };

      const invPostObj = staticMapPostBodySchema.safeParse({
        position: { minLon: 10, minLat: 53, maxLon: 9, maxLat: 54 },
      });
      const invertedBboxHasClearMinLonIssue =
        !invPostObj.success &&
        invPostObj.error.issues.some(
          (issue) =>
            issue.code !== 'invalid_union' &&
            issue.path.join('.') === 'position.minLon' &&
            issue.message.includes('minLon'),
        );

      observe('result', {
        getResult,
        getLatLng: parsedQuery.data.latlng,
        postResult: parsedPost.data,
        colorsCheckOk,
        rejectionsOk,
        invertedBboxHasClearMinLonIssue,
      } satisfies ValidationObservation);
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
        `validation failed unexpectedly: ${err.name}: ${err.message}`,
        'get-post-validation-parity',
      );
    }
    return (
      differs(
        'result',
        'get-post-validation-parity',
        getObservation(observations, 'result'),
        expected,
        'GET/POST validation parity or color normalization diverged from model',
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: 'rejects GET/POST coordinate mismatch',
      law: 'get-post-validation-parity',
      history: { constructed: 'latlng-true-bbox-and-overlays' },
      corrupt: (trace) =>
        trace.map((obs) => {
          if (obs.checkpoint !== 'result') return obs;
          const v = obs.value as ValidationObservation;
          return {
            checkpoint: obs.checkpoint,
            value: {
              ...v,
              getResult: { ...v.getResult, markerColor: '#000000' },
            },
          };
        }),
    },
  ],
});
