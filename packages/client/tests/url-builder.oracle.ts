/**
 * This oracle owns the URL builder contract of `@openmapshot/client` (`centered`, `bounded`,
 * `automatic`, and `createOpenMapShot`) and its polyline/simplification helpers (`encodePolyline`,
 * `simplifyPath`), checked on the URL string or error each public call returns. It owns
 * `src/index.ts` and `src/polyline.ts`.
 *
 * ```ts
 * centered([9.9937, 53.5511], 13, { baseUrl: 'https://maps.example.com' })
 * // → 'https://maps.example.com/v1/static/liberty/9.9937,53.5511,13/800x600.png'
 *
 * centered([1e-7, 0], 10, { baseUrl: 'https://maps.example.com' })
 * // → plain decimal coordinates (no scientific notation), accepted by GET /v1/static
 *
 * automatic({
 *   baseUrl: 'https://maps.example.com',
 *   latlng: true,
 *   paths: [{ coordinates: [[53.55, 9.99], [53.56, 10.0]], encode: false, simplifyTolerance: 0.0001 }],
 * })
 * // → ?latlng=true with raw coordinates still in lat,lon order (parses back to [[9.99, 53.55], [10, 53.56]])
 *
 * automatic({ baseUrl: 'https://maps.example.com' })
 * // → throws RangeError when neither markers nor paths are provided
 *
 * createOpenMapShot({ baseUrl: 'https://maps.example.com', defaultStyle: 'fiord' }).centered([0, 0], 5)
 * // → identical to centered([0, 0], 5, { baseUrl: 'https://maps.example.com', style: 'fiord' })
 * ```
 *
 * Two subtle failures hide behind the obvious string-template implementation. First, JavaScript
 * interpolates non-zero numbers smaller than `1e-6` in scientific notation (`1e-7`), which the
 * server's decimal parser rejects with `400`. Second, simplifying a raw (`encode: false`) path
 * converts points internally to `[lon, lat]`; serializing those simplified points back without
 * restoring `[lat, lon]` when `latlng: true` either fails validation or silently moves the path
 * to swapped coordinates.
 *
 * Five moving parts govern the URL builder: canonical URL layout and default omission, server
 * grammar compatibility (plain decimal formatting, `latlng` coordinate order, Ramer-Douglas-Peucker
 * simplification, and Google Encoded Polyline round-trip), eager validation (`TypeError` for
 * malformed `baseUrl` or `padding` shape, `RangeError` for out-of-range values and caps), the
 * 8,192-byte GET URL budget with progressive simplification, and bound-client default merging.
 *
 * The five laws below hold over every valid or invalid call in their domain: canonical structure
 * and no-throw on valid inputs (README.md API table, packages/client/AGENTS.md, and Marc
 * Stammerjohann's decision on omitting `marker_color` without markers and trimming `path.encoded`),
 * server-compatible serialization and coordinate/simplification round-trip (packages/client/AGENTS.md
 * parity contract and JSDoc), eager `TypeError`/`RangeError` rejection with clear messages
 * (packages/client/AGENTS.md and Marc Stammerjohann's decisions rejecting overlay-free `automatic()`
 * and invalid `path.encoded`), the 8,192-byte GET budget with endpoint-preserving simplification
 * (packages/client/AGENTS.md and client tests), and exact equivalence between `createOpenMapShot`
 * and standalone helpers.
 *
 * The model parses and predicts URL structure, plain-decimal formatting, Google Encoded Polyline
 * coordinates, independent Ramer-Douglas-Peucker simplification, and expected error classes without
 * importing production runtime code. Constructed and enumerated histories drive boundary coordinates
 * (including sub-`1e-6` values, `-0`, and `±180`/`±85.0511`), `latlng: true` simplified raw paths,
 * closed/horizontal/vertical/exact-tolerance segments, exact 8,192-byte URLs, and every validation
 * rule.
 *
 * Limits: `simplifyPath(points, Number.NaN)` behavior is not constrained here because the contract
 * for non-finite tolerances passed directly to `simplifyPath` is undecided. Server-side existence
 * of specific Lucide icon names in `lucide-static` is owned by `@openmapshot/server`; the client
 * enforces only the `/^[a-z0-9-]+$/` icon-name syntax.
 */

import { differs, oracleProperty, pass, violation, type Observation } from '@tanstack/oracles';
import fc from 'fast-check';

import {
  automatic,
  bounded,
  centered,
  createOpenMapShot,
  simplifyPath,
  type AttributionOption,
  type AutomaticOptions,
  type BoundedOptions,
  type Bounds,
  type CenteredOptions,
  type CoordinatePair,
  type ImageFormat,
  type MapStyleName,
  type MarkerAnchor,
  type MarkerOption,
  type MarkerShape,
  type MarkerSize,
  type OpenMapShotClientOptions,
  type PaddingOption,
  type PathOption,
  type Position,
} from '../src/index';

// ---------------------------------------------------------------------------
// Independent reference constants & model helpers (no production runtime code)
// ---------------------------------------------------------------------------

const REF_STYLES = ['liberty', 'bright', 'positron', 'dark', 'fiord'] as const;
const REF_FORMATS = ['png', 'webp', 'jpeg', 'jpg', 'avif'] as const;
const REF_ATTRIBUTIONS: readonly AttributionOption[] = [
  'bottomright',
  'bottomleft',
  'topleft',
  'topright',
  false,
];
const REF_NAMED_COLORS = ['red', 'blue', 'green', 'orange', 'purple', 'black', 'white'] as const;
const REF_HEX6_COLORS = ['2563eb', 'ef4444', '16A34A', '000000', 'ffffff', 'facc15'] as const;
const REF_HEX8_COLORS = ['16a34a33', 'ef4444cc', '2563EB80'] as const;
const REF_VALID_ICONS = ['landmark', 'coffee', 'heart', 'map-pin', 'star'] as const;
const REF_VALID_LABELS = ['A', '1', 'Z9', 'ab'] as const;
// Includes standard Google example, exact ±180/±85.0511 bounds, and '?' (byte 0) / '~' (byte 63) / '_' (byte 32).
const REF_VALID_ENCODED_POLYLINES = [
  '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
  '_p~iF~ps|U_ulLnnqC',
  'o~yeIod~{@o}@o}@',
  '????', // [[0,0],[0,0]] exercises byte === 0 ('?')
  'jpbfO~fsia@wafm_@_ogtcA', // [[-180,-85.0511],[180,85.0511]] exercises exact ±180/±85.0511 & '~' & '_'
] as const;

const SERVER_DECIMAL_RE = /^-?(?:\d+\.?\d*|\.\d+)$/;
const SERVER_INTEGER_RE = /^\d+$/;
const SERVER_SIZE_RE = /^(\d+)x(\d+)(@2x)?\.([a-z]+)$/i;
const REF_MAX_LAT = 85.0511;
const REF_MAX_URL_BYTES = 8192;
const REF_DEFAULT_PADDING = 40;

const AUTHORITY_MAIN =
  'README.md (API table), packages/client/AGENTS.md (API & Parity Conventions), packages/client/tests/index.test.ts';
const AUTHORITY_MARC_DECISION = 'Decision by Marc Stammerjohann (GitHub marcjulian), 2026-12-15';

function refNormalizeBaseUrl(raw: string): string {
  const parsed = new URL(raw.trim());
  const pathname = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${pathname}`;
}

/** Independent recursive Ramer-Douglas-Peucker reference model. */
function refPointToSegmentDistSq(
  p: readonly [number, number],
  a: readonly [number, number],
  b: readonly [number, number],
): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const px = p[0] - a[0];
    const py = p[1] - a[1];
    return px * px + py * py;
  }
  const rawT = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq;
  const t = Math.max(0, Math.min(1, rawT));
  const projX = a[0] + t * dx;
  const projY = a[1] + t * dy;
  const ex = p[0] - projX;
  const ey = p[1] - projY;
  return ex * ex + ey * ey;
}

function refSimplifyPath(
  points: readonly (readonly [number, number])[],
  tolerance: number,
): [number, number][] {
  if (points.length <= 2 || tolerance <= 0) {
    return points.map(([x, y]) => [x, y]);
  }
  const tolSq = tolerance * tolerance;
  const first = points[0]!;
  const last = points.at(-1)!;
  let maxDistSq = 0;
  let splitIdx = -1;
  for (let i = 1; i < points.length - 1; i++) {
    const d = refPointToSegmentDistSq(points[i]!, first, last);
    if (d > maxDistSq) {
      maxDistSq = d;
      splitIdx = i;
    }
  }
  if (maxDistSq > tolSq && splitIdx !== -1) {
    const left = refSimplifyPath(points.slice(0, splitIdx + 1), tolerance);
    const right = refSimplifyPath(points.slice(splitIdx), tolerance);
    return [...left.slice(0, -1), ...right];
  }
  return [
    [first[0], first[1]],
    [last[0], last[1]],
  ];
}

/** Independent Google Encoded Polyline encoder used only for constructing exact boundary test strings. */
function refEncodeSigned(val: number): string {
  let v = val < 0 ? ~(val << 1) : val << 1;
  let out = '';
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  out += String.fromCharCode(v + 63);
  return out;
}

function refEncodePolyline(pts: readonly (readonly [number, number])[]): string {
  let pLat = 0;
  let pLon = 0;
  let out = '';
  for (const [lon, lat] of pts) {
    const la = Math.round(lat * 1e5);
    const lo = Math.round(lon * 1e5);
    out += refEncodeSigned(la - pLat);
    out += refEncodeSigned(lo - pLon);
    pLat = la;
    pLon = lo;
  }
  return out;
}

/** Independent Google Encoded Polyline decoder (lat/lng order, precision 1e5 -> [lon, lat]). */
function refDecodePolyline(
  encoded: string,
): { ok: true; coords: [number, number][] } | { ok: false; error: string } {
  if (!encoded) {
    return { ok: false, error: 'empty polyline' };
  }
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;

    do {
      if (index >= encoded.length) {
        return { ok: false, error: 'truncated latitude' };
      }
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) {
        return { ok: false, error: 'invalid polyline character' };
      }
      result |= (byte & 0x1f) << shift;
      shift += 5;
      if (shift > 35) {
        return { ok: false, error: 'latitude overflow' };
      }
    } while (byte >= 0x20);

    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;

    do {
      if (index >= encoded.length) {
        return { ok: false, error: 'truncated longitude' };
      }
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) {
        return { ok: false, error: 'invalid polyline character' };
      }
      result |= (byte & 0x1f) << shift;
      shift += 5;
      if (shift > 35) {
        return { ok: false, error: 'longitude overflow' };
      }
    } while (byte >= 0x20);

    lon += result & 1 ? ~(result >> 1) : result >> 1;

    const decodedLat = lat / 1e5;
    const decodedLon = lon / 1e5;
    if (
      !Number.isFinite(decodedLon) ||
      !Number.isFinite(decodedLat) ||
      decodedLon < -180 ||
      decodedLon > 180 ||
      decodedLat < -REF_MAX_LAT ||
      decodedLat > REF_MAX_LAT
    ) {
      return { ok: false, error: `out of bounds [${decodedLon}, ${decodedLat}]` };
    }
    coords.push([decodedLon, decodedLat]);
  }

  return { ok: true, coords };
}

interface ParsedServerUrl {
  baseUrl: string;
  style: string;
  position:
    | { mode: 'center'; lon: number; lat: number; zoom: number; bearing: number; pitch: number }
    | { mode: 'bbox'; minLon: number; minLat: number; maxLon: number; maxLat: number }
    | { mode: 'auto' };
  size: { width: number; height: number; ratio: 1 | 2; format: string };
  latlng: boolean;
  attribution: AttributionOption;
  padding: { top: number; right: number; bottom: number; left: number };
  markerColor?: string;
  markers: Array<{
    lon: number;
    lat: number;
    color?: string;
    fg?: string;
    size?: string;
    shape?: string;
    anchor?: string;
    label?: string;
    icon?: string;
  }>;
  paths: Array<{
    coordinates: [number, number][];
    isEncoded: boolean;
    stroke?: string;
    width?: number;
    fill?: string;
  }>;
}

function parseServerGetUrl(
  urlStr: string,
): { ok: true; data: ParsedServerUrl } | { ok: false; error: string } {
  let u: URL;
  try {
    u = new URL(urlStr);
  } catch {
    return { ok: false, error: 'invalid URL' };
  }

  const markerIdx = u.pathname.indexOf('/v1/static/');
  if (markerIdx === -1) {
    return { ok: false, error: 'missing /v1/static/ path segment' };
  }

  const baseUrl = `${u.origin}${u.pathname.slice(0, markerIdx)}`;
  const segments = u.pathname.slice(markerIdx + '/v1/static/'.length).split('/');
  if (segments.length !== 3) {
    return { ok: false, error: `expected 3 path segments, got ${segments.length}` };
  }

  const style = decodeURIComponent(segments[0]!);
  const posRaw = decodeURIComponent(segments[1]!);
  const sizeRaw = decodeURIComponent(segments[2]!);

  if (!(REF_STYLES as readonly string[]).includes(style)) {
    return { ok: false, error: `invalid style "${style}"` };
  }

  const sizeMatch = SERVER_SIZE_RE.exec(sizeRaw);
  if (!sizeMatch) {
    return { ok: false, error: `invalid size "${sizeRaw}"` };
  }
  const width = Number(sizeMatch[1]);
  const height = Number(sizeMatch[2]);
  const ratio: 1 | 2 = sizeMatch[3] ? 2 : 1;
  const format = sizeMatch[4]!.toLowerCase();
  if (!(REF_FORMATS as readonly string[]).includes(format)) {
    return { ok: false, error: `invalid format "${format}"` };
  }

  const latlngParam = u.searchParams.get('latlng');
  if (latlngParam !== null && latlngParam !== 'true' && latlngParam !== 'false') {
    return { ok: false, error: `invalid latlng "${latlngParam}"` };
  }
  const latlng = latlngParam === 'true';

  const attrParam = u.searchParams.get('attribution');
  let attribution: AttributionOption = 'bottomright';
  if (attrParam !== null) {
    if (attrParam === 'false') {
      attribution = false;
    } else if (
      attrParam === 'bottomright' ||
      attrParam === 'bottomleft' ||
      attrParam === 'topleft' ||
      attrParam === 'topright'
    ) {
      attribution = attrParam;
    } else {
      return { ok: false, error: `invalid attribution "${attrParam}"` };
    }
  }

  const padParam = u.searchParams.get('padding');
  let padding = { top: 40, right: 40, bottom: 40, left: 40 };
  if (padParam !== null) {
    const parts = padParam.split(',');
    if (parts.length !== 1 && parts.length !== 4) {
      return { ok: false, error: `invalid padding "${padParam}"` };
    }
    const nums: number[] = [];
    for (const p of parts) {
      if (!SERVER_INTEGER_RE.test(p)) {
        return { ok: false, error: `non-integer padding "${p}"` };
      }
      nums.push(Number(p));
    }
    padding =
      nums.length === 1
        ? { top: nums[0]!, right: nums[0]!, bottom: nums[0]!, left: nums[0]! }
        : { top: nums[0]!, right: nums[1]!, bottom: nums[2]!, left: nums[3]! };
  }

  const markerColor = u.searchParams.get('marker_color') ?? undefined;

  let position: ParsedServerUrl['position'];
  if (posRaw === 'auto') {
    position = { mode: 'auto' };
  } else {
    const parts = posRaw.split(',');
    for (const p of parts) {
      if (!SERVER_DECIMAL_RE.test(p)) {
        return { ok: false, error: `position number "${p}" rejected by server decimal grammar` };
      }
    }
    const nums = parts.map(Number);
    if (nums.length === 4) {
      const minLon = latlng ? nums[1]! : nums[0]!;
      const minLat = latlng ? nums[0]! : nums[1]!;
      const maxLon = latlng ? nums[3]! : nums[2]!;
      const maxLat = latlng ? nums[2]! : nums[3]!;
      if (
        minLon < -180 ||
        minLon > 180 ||
        maxLon < -180 ||
        maxLon > 180 ||
        minLat < -REF_MAX_LAT ||
        minLat > REF_MAX_LAT ||
        maxLat < -REF_MAX_LAT ||
        maxLat > REF_MAX_LAT ||
        minLon >= maxLon ||
        minLat >= maxLat
      ) {
        return { ok: false, error: `invalid bbox coordinates "${posRaw}"` };
      }
      position = { mode: 'bbox', minLon, minLat, maxLon, maxLat };
    } else if (nums.length === 3 || nums.length === 5) {
      const lon = latlng ? nums[1]! : nums[0]!;
      const lat = latlng ? nums[0]! : nums[1]!;
      const zoom = nums[2]!;
      const bearing = nums[3] ?? 0;
      const pitch = nums[4] ?? 0;
      if (
        lon < -180 ||
        lon > 180 ||
        lat < -REF_MAX_LAT ||
        lat > REF_MAX_LAT ||
        zoom < 0 ||
        zoom > 20 ||
        bearing < 0 ||
        bearing > 360 ||
        pitch < 0 ||
        pitch > 60
      ) {
        return { ok: false, error: `out-of-range center position "${posRaw}"` };
      }
      position = { mode: 'center', lon, lat, zoom, bearing, pitch };
    } else {
      return { ok: false, error: `invalid position "${posRaw}"` };
    }
  }

  const rawMarkerParams = u.searchParams.getAll('marker');
  const markers: ParsedServerUrl['markers'] = [];
  for (const raw of rawMarkerParams) {
    const parts = raw.split(',');
    if (parts.length < 2) {
      return { ok: false, error: `malformed marker "${raw}"` };
    }
    if (!SERVER_DECIMAL_RE.test(parts[0]!) || !SERVER_DECIMAL_RE.test(parts[1]!)) {
      return {
        ok: false,
        error: `marker coordinate "${parts[0]},${parts[1]}" rejected by server decimal grammar`,
      };
    }
    const n0 = Number(parts[0]);
    const n1 = Number(parts[1]);
    const lon = latlng ? n1 : n0;
    const lat = latlng ? n0 : n1;
    if (lon < -180 || lon > 180 || lat < -REF_MAX_LAT || lat > REF_MAX_LAT) {
      return { ok: false, error: `out-of-range marker coord [${lon}, ${lat}]` };
    }
    const parsedMarker: ParsedServerUrl['markers'][number] = { lon, lat };
    for (let i = 2; i < parts.length; i++) {
      const tok = parts[i]!;
      const colon = tok.indexOf(':');
      if (colon <= 0) {
        return { ok: false, error: `invalid marker token "${tok}"` };
      }
      const key = tok.slice(0, colon);
      const val = tok.slice(colon + 1);
      if (key === 'color') parsedMarker.color = val;
      else if (key === 'fg') parsedMarker.fg = val;
      else if (key === 'size') parsedMarker.size = val;
      else if (key === 'shape') parsedMarker.shape = val;
      else if (key === 'anchor') parsedMarker.anchor = val;
      else if (key === 'label') parsedMarker.label = val;
      else if (key === 'icon') parsedMarker.icon = val;
      else return { ok: false, error: `unknown marker key "${key}"` };
    }
    markers.push(parsedMarker);
  }

  const rawPathParams = u.searchParams.getAll('path');
  const paths: ParsedServerUrl['paths'] = [];
  for (const raw of rawPathParams) {
    let encodedPolyline: string | null = null;
    let optionTokens: string[] = [];
    let coordTokens: string[] = [];

    if (raw.startsWith('enc:')) {
      encodedPolyline = raw.slice(4);
    } else {
      const encIdx = raw.indexOf('|enc:');
      if (encIdx !== -1) {
        optionTokens = raw.slice(0, encIdx).split('|');
        encodedPolyline = raw.slice(encIdx + 5);
      } else {
        const segs = raw.split('|');
        let start = 0;
        while (start < segs.length && segs[start]!.includes(':')) {
          start++;
        }
        optionTokens = segs.slice(0, start);
        coordTokens = segs.slice(start);
      }
    }

    let stroke: string | undefined;
    let widthVal: number | undefined;
    let fill: string | undefined;
    for (const tok of optionTokens) {
      const colon = tok.indexOf(':');
      if (colon <= 0) return { ok: false, error: `invalid path token "${tok}"` };
      const key = tok.slice(0, colon);
      const val = tok.slice(colon + 1);
      if (key === 'stroke') stroke = val;
      else if (key === 'fill') fill = val;
      else if (key === 'width') {
        if (!SERVER_DECIMAL_RE.test(val)) {
          return { ok: false, error: `path width "${val}" rejected by server decimal grammar` };
        }
        widthVal = Number(val);
      } else {
        return { ok: false, error: `unknown path key "${key}"` };
      }
    }

    let coordinates: [number, number][];
    if (encodedPolyline !== null) {
      const dec = refDecodePolyline(encodedPolyline);
      if (!dec.ok) {
        return { ok: false, error: `invalid encoded polyline: ${dec.error}` };
      }
      coordinates = dec.coords;
    } else {
      coordinates = [];
      for (const ct of coordTokens) {
        const pair = ct.split(',');
        if (pair.length !== 2) {
          return { ok: false, error: `malformed path coord "${ct}"` };
        }
        if (!SERVER_DECIMAL_RE.test(pair[0]!) || !SERVER_DECIMAL_RE.test(pair[1]!)) {
          return { ok: false, error: `path coord "${ct}" rejected by server decimal grammar` };
        }
        const a = Number(pair[0]);
        const b = Number(pair[1]);
        const lon = latlng ? b : a;
        const lat = latlng ? a : b;
        if (lon < -180 || lon > 180 || lat < -REF_MAX_LAT || lat > REF_MAX_LAT) {
          return {
            ok: false,
            error: `out-of-range path coord [${lon}, ${lat}] (latlng=${latlng})`,
          };
        }
        coordinates.push([lon, lat]);
      }
    }

    if (coordinates.length < 2) {
      return { ok: false, error: 'path has fewer than 2 coordinates' };
    }

    paths.push({
      coordinates,
      isEncoded: encodedPolyline !== null,
      stroke,
      width: widthVal,
      fill,
    });
  }

  if (position.mode === 'auto' && markers.length === 0 && paths.length === 0) {
    return { ok: false, error: 'auto mode requires at least one marker or path' };
  }

  return {
    ok: true,
    data: {
      baseUrl,
      style,
      position,
      size: { width, height, ratio, format },
      latlng,
      attribution,
      padding,
      markerColor,
      markers,
      paths,
    },
  };
}

// ---------------------------------------------------------------------------
// Shared reversible history grammar for valid requests (Laws 1 & 2)
// ---------------------------------------------------------------------------

interface CoordHistory {
  kind: 'dec' | 'tiny' | 'edge';
  val: number;
}

const coordHistoryArb: fc.Arbitrary<CoordHistory> = fc.record({
  kind: fc.constantFrom('dec', 'dec', 'dec', 'tiny', 'edge'),
  val: fc.integer({ min: -18000, max: 18000 }),
});

function resolveLon(c: CoordHistory): number {
  if (c.kind === 'tiny') {
    const n = (Math.abs(c.val) % 900) + 1;
    return (c.val < 0 ? -n : n) * 1e-9;
  }
  if (c.kind === 'edge') {
    const edges = [-180, -0, 0, 1e-7, -1e-7, 180] as const;
    return edges[Math.abs(c.val) % edges.length]!;
  }
  return c.val / 100;
}

function resolveLat(c: CoordHistory): number {
  if (c.kind === 'tiny') {
    const n = (Math.abs(c.val) % 900) + 1;
    return (c.val < 0 ? -n : n) * 1e-9;
  }
  if (c.kind === 'edge') {
    const edges = [-REF_MAX_LAT, -0, 0, 1e-7, -1e-7, REF_MAX_LAT] as const;
    return edges[Math.abs(c.val) % edges.length]!;
  }
  return Math.max(-REF_MAX_LAT, Math.min(REF_MAX_LAT, (c.val / 18000) * REF_MAX_LAT));
}

interface ValidMarkerHistory {
  lon: CoordHistory;
  lat: CoordHistory;
  colorKind: 'none' | 'named' | 'hex' | 'paddedHex';
  colorIdx: number;
  fgKind: 'none' | 'named' | 'hex';
  fgIdx: number;
  size: MarkerSize | 'omit';
  shape: MarkerShape | 'omit';
  anchor: MarkerAnchor | 'omit';
  decoration: 'none' | 'label' | 'icon' | 'paddedIcon';
  decorationIdx: number;
}

interface ValidPathHistory {
  kind: 'coords' | 'encoded' | 'paddedEncoded';
  points: readonly (readonly [CoordHistory, CoordHistory])[];
  encodedIdx: number;
  encodeMode: 'omit' | 'true' | 'false';
  simplifyMode: 'omit' | 'zero' | 'small' | 'medium';
  strokeKind: 'none' | 'named' | 'hex6' | 'hex8';
  strokeIdx: number;
  width: number; // 0 means omit, 1..20 means explicit
  fillKind: 'none' | 'named' | 'hex6' | 'hex8';
  fillIdx: number;
}

interface ValidRequestHistory {
  mode: 'centered' | 'bounded' | 'automatic';
  baseUrlVariant: 'plain' | 'trailingSlashes' | 'subpath' | 'httpPort' | 'whitespace';
  style: MapStyleName | 'omit';
  format: ImageFormat | 'omit';
  width: number;
  height: number;
  hiDPI: 'omit' | 'false' | 'true';
  latlng: 'omit' | 'false' | 'true';
  attribution: AttributionOption | 'omit';
  paddingKind:
    | 'omit'
    | 'single'
    | 'tuple'
    | 'defaultTuple'
    | 'asymTuple0'
    | 'asymTuple1'
    | 'asymTuple3';
  pad0: number;
  pad1: number;
  pad2: number;
  pad3: number;
  lon: CoordHistory;
  lat: CoordHistory;
  zoomMilli: number; // 0..20000, or -1 for 1e-7
  bearingDeci: number; // 0..3600, or -1 for 1e-7
  pitchDeci: number; // 0..600, or -1 for 1e-7
  spanLonPct: number; // 1..100
  spanLatPct: number; // 1..100
  markerColorKind: 'omit' | 'named' | 'hex';
  markerColorIdx: number;
  markers: readonly ValidMarkerHistory[];
  paths: readonly ValidPathHistory[];
  extraPathRepeat: 0 | 20;
  rdpEdgeSuite: boolean;
}

interface ResolvedValidRequest {
  mode: 'centered' | 'bounded' | 'automatic';
  baseUrl: string;
  normalizedBaseUrl: string;
  style?: MapStyleName;
  expectedStyle: MapStyleName;
  format?: ImageFormat;
  expectedFormat: ImageFormat;
  width: number;
  height: number;
  hiDPI?: boolean;
  expectedHiDPI: boolean;
  latlng?: boolean;
  expectedLatlng: boolean;
  attribution?: AttributionOption;
  expectedAttribution: AttributionOption;
  padding?: PaddingOption;
  expectedPadding: { top: number; right: number; bottom: number; left: number };
  expectedPaddingParam: string | null;
  center?: { lon: number; lat: number; zoom: number; bearing: number; pitch: number };
  bounds?: { minLon: number; minLat: number; maxLon: number; maxLat: number };
  markerColor?: string;
  normalizedMarkerColor?: string;
  markers: MarkerOption[];
  expectedMarkers: Array<{
    lon: number;
    lat: number;
    color?: string;
    fg?: string;
    size?: MarkerSize;
    shape?: MarkerShape;
    anchor?: MarkerAnchor;
    label?: string;
    icon?: string;
  }>;
  paths: PathOption[];
  expectedPaths: Array<{
    kind: 'coords' | 'encoded';
    lonLatCoords: [number, number][];
    trimmedEncoded?: string;
    encode: boolean;
    simplifyTolerance: number;
    stroke?: string;
    width?: number;
    fill?: string;
  }>;
  rdpEdgeSuite: boolean;
}

const validMarkerArb: fc.Arbitrary<ValidMarkerHistory> = fc.record({
  lon: coordHistoryArb,
  lat: coordHistoryArb,
  colorKind: fc.constantFrom('none', 'named', 'hex', 'paddedHex'),
  colorIdx: fc.integer({ min: 0, max: 5 }),
  fgKind: fc.constantFrom('none', 'named', 'hex'),
  fgIdx: fc.integer({ min: 0, max: 5 }),
  size: fc.constantFrom('omit', 'xs', 'dot', 'sm', 'md', 'lg'),
  shape: fc.constantFrom('omit', 'pin', 'circle', 'none'),
  anchor: fc.constantFrom('omit', 'bottom', 'center'),
  decoration: fc.constantFrom('none', 'label', 'icon', 'paddedIcon'),
  decorationIdx: fc.integer({ min: 0, max: 3 }),
});

const validPathArb: fc.Arbitrary<ValidPathHistory> = fc.record({
  kind: fc.constantFrom('coords', 'coords', 'coords', 'encoded', 'paddedEncoded'),
  points: fc.array(fc.tuple(coordHistoryArb, coordHistoryArb), { minLength: 2, maxLength: 5 }),
  encodedIdx: fc.integer({ min: 0, max: REF_VALID_ENCODED_POLYLINES.length - 1 }),
  encodeMode: fc.constantFrom('omit', 'true', 'false'),
  simplifyMode: fc.constantFrom('omit', 'zero', 'small', 'medium'),
  strokeKind: fc.constantFrom('none', 'named', 'hex6', 'hex8'),
  strokeIdx: fc.integer({ min: 0, max: 2 }),
  width: fc.integer({ min: 0, max: 20 }),
  fillKind: fc.constantFrom('none', 'named', 'hex6', 'hex8'),
  fillIdx: fc.integer({ min: 0, max: 2 }),
});

const validRequestArb: fc.Arbitrary<ValidRequestHistory> = fc.record({
  mode: fc.constantFrom('centered', 'bounded', 'automatic'),
  baseUrlVariant: fc.constantFrom('plain', 'trailingSlashes', 'subpath', 'httpPort', 'whitespace'),
  style: fc.constantFrom('omit', ...REF_STYLES),
  format: fc.constantFrom('omit', ...REF_FORMATS),
  width: fc.integer({ min: 120, max: 2048 }),
  height: fc.integer({ min: 120, max: 2048 }),
  hiDPI: fc.constantFrom('omit', 'false', 'true'),
  latlng: fc.constantFrom('omit', 'false', 'true'),
  attribution: fc.constantFrom<'omit' | AttributionOption>('omit', ...REF_ATTRIBUTIONS),
  paddingKind: fc.constantFrom(
    'omit',
    'single',
    'tuple',
    'defaultTuple',
    'asymTuple0',
    'asymTuple1',
    'asymTuple3',
  ),
  pad0: fc.integer({ min: 0, max: 55 }),
  pad1: fc.integer({ min: 0, max: 55 }),
  pad2: fc.integer({ min: 0, max: 55 }),
  pad3: fc.integer({ min: 0, max: 55 }),
  lon: coordHistoryArb,
  lat: coordHistoryArb,
  zoomMilli: fc.integer({ min: -1, max: 20000 }),
  bearingDeci: fc.integer({ min: -1, max: 3600 }),
  pitchDeci: fc.integer({ min: -1, max: 600 }),
  spanLonPct: fc.integer({ min: 1, max: 100 }),
  spanLatPct: fc.integer({ min: 1, max: 100 }),
  markerColorKind: fc.constantFrom('omit', 'named', 'hex'),
  markerColorIdx: fc.integer({ min: 0, max: 5 }),
  markers: fc.array(validMarkerArb, { minLength: 0, maxLength: 3 }),
  paths: fc.array(validPathArb, { minLength: 0, maxLength: 2 }),
  extraPathRepeat: fc.constantFrom(0, 0, 0, 0, 20),
  rdpEdgeSuite: fc.constantFrom(false, false, false, true),
});

function pickBaseUrl(variant: ValidRequestHistory['baseUrlVariant']): string {
  switch (variant) {
    case 'plain':
      return 'https://maps.example.com';
    case 'trailingSlashes':
      return 'https://maps.example.com///';
    case 'subpath':
      return 'https://maps.example.com/static-maps/';
    case 'httpPort':
      return 'http://localhost:3000';
    case 'whitespace':
      return '  https://maps.example.com/maps/  ';
  }
}

function resolveColor(
  kind: 'none' | 'named' | 'hex' | 'paddedHex' | 'hex6' | 'hex8',
  idx: number,
): { raw?: string; normalized?: string } {
  if (kind === 'none') return {};
  if (kind === 'named') {
    const c = REF_NAMED_COLORS[idx % REF_NAMED_COLORS.length]!;
    return { raw: c, normalized: c };
  }
  if (kind === 'hex' || kind === 'hex6') {
    const c = REF_HEX6_COLORS[idx % REF_HEX6_COLORS.length]!;
    return { raw: c, normalized: c.toLowerCase() };
  }
  if (kind === 'paddedHex') {
    const c = REF_HEX6_COLORS[idx % REF_HEX6_COLORS.length]!;
    return { raw: ` ${c} `, normalized: c.toLowerCase() };
  }
  const c = REF_HEX8_COLORS[idx % REF_HEX8_COLORS.length]!;
  return { raw: c, normalized: c.toLowerCase() };
}

function resolveValidRequest(h: ValidRequestHistory): ResolvedValidRequest {
  const baseUrl = pickBaseUrl(h.baseUrlVariant);
  const normalizedBaseUrl = refNormalizeBaseUrl(baseUrl);
  const style = h.style === 'omit' ? undefined : h.style;
  const expectedStyle: MapStyleName = style ?? 'liberty';
  const format = h.format === 'omit' ? undefined : h.format;
  const expectedFormat: ImageFormat = format ?? 'png';
  const hiDPI = h.hiDPI === 'omit' ? undefined : h.hiDPI === 'true';
  const expectedHiDPI = hiDPI ?? false;
  const latlng = h.latlng === 'omit' ? undefined : h.latlng === 'true';
  const expectedLatlng = latlng ?? false;
  const attribution = h.attribution === 'omit' ? undefined : h.attribution;
  const expectedAttribution: AttributionOption = attribution ?? 'bottomright';

  const maxPadX = Math.floor((h.width - 2) / 2);
  const maxPadY = Math.floor((h.height - 2) / 2);
  const clampPadX = (v: number) => Math.min(v, maxPadX);
  const clampPadY = (v: number) => Math.min(v, maxPadY);

  let padding: PaddingOption | undefined;
  let expectedPadding = {
    top: REF_DEFAULT_PADDING,
    right: REF_DEFAULT_PADDING,
    bottom: REF_DEFAULT_PADDING,
    left: REF_DEFAULT_PADDING,
  };
  let expectedPaddingParam: string | null = null;

  if (h.mode !== 'centered') {
    if (h.paddingKind === 'single') {
      const p = Math.min(h.pad0, maxPadX, maxPadY);
      padding = p;
      expectedPadding = { top: p, right: p, bottom: p, left: p };
      expectedPaddingParam = p === REF_DEFAULT_PADDING ? null : String(p);
    } else if (
      h.paddingKind === 'tuple' ||
      h.paddingKind === 'asymTuple0' ||
      h.paddingKind === 'asymTuple1' ||
      h.paddingKind === 'asymTuple3'
    ) {
      let t = clampPadY(h.pad0);
      let r = clampPadX(h.pad1);
      let b = clampPadY(h.pad2);
      let l = clampPadX(h.pad3);
      if (h.paddingKind === 'asymTuple0') {
        t = 20;
        r = 10;
        b = 10;
        l = 10;
      } else if (h.paddingKind === 'asymTuple1') {
        t = 10;
        r = 20;
        b = 10;
        l = 10;
      } else if (h.paddingKind === 'asymTuple3') {
        t = 10;
        r = 10;
        b = 10;
        l = 20;
      }
      padding = [t, r, b, l];
      expectedPadding = { top: t, right: r, bottom: b, left: l };
      if (t === r && r === b && b === l) {
        expectedPaddingParam = t === REF_DEFAULT_PADDING ? null : String(t);
      } else {
        expectedPaddingParam = `${t},${r},${b},${l}`;
      }
    } else if (h.paddingKind === 'defaultTuple') {
      padding = [40, 40, 40, 40];
      expectedPadding = { top: 40, right: 40, bottom: 40, left: 40 };
      expectedPaddingParam = null;
    }
  }

  const rawMarkers = [...h.markers];
  const hasAnyPaths = h.paths.length > 0 || h.extraPathRepeat === 20 || h.rdpEdgeSuite;
  if (h.mode === 'automatic' && rawMarkers.length === 0 && !hasAnyPaths) {
    rawMarkers.push({
      lon: h.lon,
      lat: h.lat,
      colorKind: 'none',
      colorIdx: 0,
      fgKind: 'none',
      fgIdx: 0,
      size: 'omit',
      shape: 'omit',
      anchor: 'omit',
      decoration: 'none',
      decorationIdx: 0,
    });
  }

  const markers: MarkerOption[] = [];
  const expectedMarkers: ResolvedValidRequest['expectedMarkers'] = [];

  for (const m of rawMarkers) {
    const size = m.size === 'omit' ? undefined : m.size;
    const isDot = size === 'xs' || size === 'dot';
    const shape = m.shape === 'omit' ? undefined : isDot && m.shape === 'none' ? 'circle' : m.shape;
    const anchor = m.anchor === 'omit' ? undefined : m.anchor;

    const color = resolveColor(m.colorKind, m.colorIdx);
    const fg = resolveColor(m.fgKind, m.fgIdx);

    let label: string | undefined;
    let iconRaw: string | undefined;
    let iconNorm: string | undefined;
    if (m.decoration === 'label') {
      label = REF_VALID_LABELS[m.decorationIdx % REF_VALID_LABELS.length]!;
    } else if (m.decoration === 'icon') {
      iconNorm = REF_VALID_ICONS[m.decorationIdx % REF_VALID_ICONS.length]!;
      iconRaw = iconNorm;
    } else if (m.decoration === 'paddedIcon') {
      iconNorm = REF_VALID_ICONS[m.decorationIdx % REF_VALID_ICONS.length]!;
      iconRaw = ` ${iconNorm.toUpperCase()} `;
    } else if (shape === 'none') {
      iconNorm = REF_VALID_ICONS[m.decorationIdx % REF_VALID_ICONS.length]!;
      iconRaw = iconNorm;
    }

    const mLon = resolveLon(m.lon);
    const mLat = resolveLat(m.lat);
    const pos: Position = expectedLatlng ? [mLat, mLon] : [mLon, mLat];
    markers.push({
      position: pos,
      ...(color.raw !== undefined ? { color: color.raw } : {}),
      ...(fg.raw !== undefined ? { fg: fg.raw } : {}),
      ...(size !== undefined ? { size } : {}),
      ...(shape !== undefined ? { shape } : {}),
      ...(anchor !== undefined ? { anchor } : {}),
      ...(label !== undefined ? { label } : {}),
      ...(iconRaw !== undefined ? { icon: iconRaw } : {}),
    });

    expectedMarkers.push({
      lon: Object.is(mLon, -0) ? 0 : mLon,
      lat: Object.is(mLat, -0) ? 0 : mLat,
      ...(color.normalized !== undefined ? { color: color.normalized } : {}),
      ...(fg.normalized !== undefined ? { fg: fg.normalized } : {}),
      ...(size !== undefined ? { size } : {}),
      ...(shape !== undefined && shape !== 'pin' ? { shape } : {}),
      ...(anchor !== undefined ? { anchor } : {}),
      ...(label !== undefined ? { label } : {}),
      ...(iconNorm !== undefined ? { icon: iconNorm } : {}),
    });
  }

  const paths: PathOption[] = [];
  const expectedPaths: ResolvedValidRequest['expectedPaths'] = [];

  if (h.extraPathRepeat === 20) {
    // Exactly 20 valid paths (tests MAX_PATHS boundary `>` vs `>=`)
    for (let k = 0; k < 20; k++) {
      const pts: [number, number][] = [
        [k * 0.1, 10],
        [k * 0.1 + 0.05, 10.05],
      ];
      paths.push({
        coordinates: pts.map(([lo, la]): Position => (expectedLatlng ? [la, lo] : [lo, la])),
        simplifyTolerance: 0,
      });
      expectedPaths.push({
        kind: 'coords',
        lonLatCoords: pts,
        encode: true,
        simplifyTolerance: 0,
      });
    }
  } else if (h.rdpEdgeSuite) {
    // Rich geometric edge suite exercising squaredSegmentDistance & simplifyPath branches:
    // 1. Closed ring (lenSq === 0)
    // 2. Fold-back U-turns along the extended line (t < 0 and t > 1, where clamping changes keep/drop)
    // 3. Exact IEEE-754 power-of-two tolerance boundary (dist === 0.25, dropped under >)
    // 4. Tied max distance where first-max (>) vs last-max (>=) produces different vertices
    const suite: Array<{ pts: [number, number][]; tol: number; encode: boolean }> = [
      {
        pts: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
        tol: 0.1,
        encode: false,
      },
      {
        pts: [
          [0, 0],
          [-1, 0], // t < 0 along extended line: clamped dist = 1 > 0.5, unclamped = 0
          [0.5, 0.1], // 0 < t < 1 inside tol
          [2, 0], // t > 1 along extended line: clamped dist = 1 > 0.5, unclamped = 0
          [1, 0],
        ],
        tol: 0.5,
        encode: false,
      },
      {
        pts: [
          [5, 0],
          [5.25, 1], // exact binary float distance === 0.25 (dropped under >)
          [5, 2],
        ],
        tol: 0.25,
        encode: false,
      },
      {
        pts: [
          [0, 0],
          [1, 1], // tied max distance = 1 with [1.9, 1]
          [1.9, 1],
          [3, 0],
        ],
        tol: 0.5,
        encode: false,
      },
    ];
    for (const item of suite) {
      paths.push({
        coordinates: item.pts.map(([lo, la]): Position => (expectedLatlng ? [la, lo] : [lo, la])),
        encode: item.encode,
        simplifyTolerance: item.tol,
      });
      expectedPaths.push({
        kind: 'coords',
        lonLatCoords: item.pts,
        encode: item.encode,
        simplifyTolerance: item.tol,
      });
    }
  } else {
    for (const p of h.paths) {
      const stroke = resolveColor(p.strokeKind, p.strokeIdx);
      const fill = resolveColor(p.fillKind, p.fillIdx);
      const widthVal = p.width === 0 ? undefined : p.width;

      if (p.kind === 'encoded' || p.kind === 'paddedEncoded') {
        const baseEnc =
          REF_VALID_ENCODED_POLYLINES[p.encodedIdx % REF_VALID_ENCODED_POLYLINES.length]!;
        const rawEnc = p.kind === 'paddedEncoded' ? `  ${baseEnc}  ` : baseEnc;
        const decoded = refDecodePolyline(baseEnc);
        paths.push({
          encoded: rawEnc,
          ...(stroke.raw !== undefined ? { stroke: stroke.raw } : {}),
          ...(widthVal !== undefined ? { width: widthVal } : {}),
          ...(fill.raw !== undefined ? { fill: fill.raw } : {}),
        });
        expectedPaths.push({
          kind: 'encoded',
          lonLatCoords: decoded.ok ? decoded.coords : [],
          trimmedEncoded: baseEnc,
          encode: true,
          simplifyTolerance: 0,
          ...(stroke.normalized !== undefined ? { stroke: stroke.normalized } : {}),
          ...(widthVal !== undefined ? { width: widthVal } : {}),
          ...(fill.normalized !== undefined ? { fill: fill.normalized } : {}),
        });
      } else {
        const lonLatCoords: [number, number][] = p.points.map(([loC, laC]) => {
          const lo = resolveLon(loC);
          const la = resolveLat(laC);
          return [Object.is(lo, -0) ? 0 : lo, Object.is(la, -0) ? 0 : la];
        });
        const inputCoords: Position[] = lonLatCoords.map(([lo, la]) =>
          expectedLatlng ? [la, lo] : [lo, la],
        );
        const encodeOpt = p.encodeMode === 'omit' ? undefined : p.encodeMode === 'true';
        const expectedEncode = encodeOpt ?? true;
        const tolOpt =
          p.simplifyMode === 'omit'
            ? undefined
            : p.simplifyMode === 'zero'
              ? 0
              : p.simplifyMode === 'small'
                ? 0.0001
                : 0.01;
        paths.push({
          coordinates: inputCoords,
          ...(encodeOpt !== undefined ? { encode: encodeOpt } : {}),
          ...(tolOpt !== undefined ? { simplifyTolerance: tolOpt } : {}),
          ...(stroke.raw !== undefined ? { stroke: stroke.raw } : {}),
          ...(widthVal !== undefined ? { width: widthVal } : {}),
          ...(fill.raw !== undefined ? { fill: fill.raw } : {}),
        });
        expectedPaths.push({
          kind: 'coords',
          lonLatCoords,
          encode: expectedEncode,
          simplifyTolerance: tolOpt ?? 0,
          ...(stroke.normalized !== undefined ? { stroke: stroke.normalized } : {}),
          ...(widthVal !== undefined ? { width: widthVal } : {}),
          ...(fill.normalized !== undefined ? { fill: fill.normalized } : {}),
        });
      }
    }
  }

  const mc = h.markerColorKind === 'omit' ? {} : resolveColor(h.markerColorKind, h.markerColorIdx);

  let center: ResolvedValidRequest['center'];
  let bounds: ResolvedValidRequest['bounds'];
  const baseLon = resolveLon(h.lon);
  const baseLat = resolveLat(h.lat);
  if (h.mode === 'centered') {
    const zoom = h.zoomMilli < 0 ? 1e-7 : h.zoomMilli / 1000;
    const bearing = h.bearingDeci < 0 ? 1e-7 : h.bearingDeci / 10;
    const pitch = h.pitchDeci < 0 ? 1e-7 : h.pitchDeci / 10;
    center = {
      lon: Object.is(baseLon, -0) ? 0 : baseLon,
      lat: Object.is(baseLat, -0) ? 0 : baseLat,
      zoom,
      bearing,
      pitch,
    };
  } else if (h.mode === 'bounded') {
    const minLon = Math.min(baseLon, 179);
    const maxLon = Math.min(180, minLon + Math.max(0.01, (180 - minLon) * (h.spanLonPct / 100)));
    const minLat = Math.min(baseLat, REF_MAX_LAT - 1);
    const maxLat = Math.min(
      REF_MAX_LAT,
      minLat + Math.max(0.01, (REF_MAX_LAT - minLat) * (h.spanLatPct / 100)),
    );
    bounds = {
      minLon: Object.is(minLon, -0) ? 0 : minLon,
      minLat: Object.is(minLat, -0) ? 0 : minLat,
      maxLon: Object.is(maxLon, -0) ? 0 : maxLon,
      maxLat: Object.is(maxLat, -0) ? 0 : maxLat,
    };
  }

  return {
    mode: h.mode,
    baseUrl,
    normalizedBaseUrl,
    style,
    expectedStyle,
    format,
    expectedFormat,
    width: h.width,
    height: h.height,
    hiDPI,
    expectedHiDPI,
    latlng,
    expectedLatlng,
    attribution,
    expectedAttribution,
    padding,
    expectedPadding,
    expectedPaddingParam,
    center,
    bounds,
    markerColor: mc.raw,
    normalizedMarkerColor: mc.normalized,
    markers,
    expectedMarkers,
    paths,
    expectedPaths,
    rdpEdgeSuite: h.rdpEdgeSuite,
  };
}

function invokeValidRequest(
  plan: ResolvedValidRequest,
): { ok: true; url: string } | { ok: false; errorName: string; errorMessage: string } {
  const shared = {
    baseUrl: plan.baseUrl,
    ...(plan.style !== undefined ? { style: plan.style } : {}),
    ...(plan.format !== undefined ? { format: plan.format } : {}),
    width: plan.width,
    height: plan.height,
    ...(plan.hiDPI !== undefined ? { hiDPI: plan.hiDPI } : {}),
    ...(plan.latlng !== undefined ? { latlng: plan.latlng } : {}),
    ...(plan.attribution !== undefined ? { attribution: plan.attribution } : {}),
    ...(plan.markerColor !== undefined ? { markerColor: plan.markerColor } : {}),
    ...(plan.markers.length > 0 ? { markers: plan.markers } : {}),
    ...(plan.paths.length > 0 ? { paths: plan.paths } : {}),
  };

  try {
    let url: string;
    if (plan.mode === 'centered') {
      const c = plan.center!;
      const pos: Position = plan.expectedLatlng ? [c.lat, c.lon] : [c.lon, c.lat];
      const opts: CenteredOptions = { ...shared, bearing: c.bearing, pitch: c.pitch };
      url = centered(pos, c.zoom, opts);
    } else if (plan.mode === 'bounded') {
      const b = plan.bounds!;
      const bTuple: Bounds = plan.expectedLatlng
        ? [b.minLat, b.minLon, b.maxLat, b.maxLon]
        : [b.minLon, b.minLat, b.maxLon, b.maxLat];
      const opts: BoundedOptions = {
        ...shared,
        ...(plan.padding !== undefined ? { padding: plan.padding } : {}),
      };
      url = bounded(bTuple, opts);
    } else {
      const opts: AutomaticOptions = {
        ...shared,
        ...(plan.padding !== undefined ? { padding: plan.padding } : {}),
      };
      url = automatic(opts);
    }
    return { ok: true, url };
  } catch (err) {
    return {
      ok: false,
      errorName: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

function getObservation<T>(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): T | undefined {
  const found = observations.find((o) => o.checkpoint === checkpoint);
  return found?.value as T | undefined;
}

function approxEq(a: number, b: number, tol: number): boolean {
  return Math.abs(a - b) <= tol;
}

function isTiny(v: number): boolean {
  return v !== 0 && Math.abs(v) < 1e-6;
}

// ---------------------------------------------------------------------------
// Law 1: No throw and canonical URL structure on valid input
// ---------------------------------------------------------------------------

oracleProperty({
  id: 'canonical-url-structure',
  timeout: 15_000,
  work: { ratio: 1.0 },
  owns: ['src/index.ts#centered', 'src/index.ts#bounded', 'src/index.ts#automatic'],
  law: {
    statement:
      'For every valid baseUrl and valid option set for centered, bounded, or automatic within the 8,192-byte budget, the call returns without throwing and produces {normalizedBaseUrl}/v1/static/{style}/{position}/{width}x{height}[@2x].{format} with normalized tokens, expected raw-vs-encoded path representation, trimmed pre-encoded polylines, and default values omitted (attribution=bottomright, padding=40, latlng=false, shape=pin, bearing=0&&pitch=0, and marker_color when no markers are passed).',
    authority: `${AUTHORITY_MAIN}; ${AUTHORITY_MARC_DECISION}: omit marker_color when no markers are present, and trim path.encoded`,
    limits:
      'Assumes the serialized URL fits within 8,192 bytes (budget enforcement is checked in url-budget-and-simplification).',
  },
  histories: {
    arbitrary: validRequestArb,
    runs: 100,
    fixedSeeds: [20261215],
    states: [
      'centered-default-camera',
      'bounded-default-padding',
      'asymmetric-padding-tuples',
      'automatic-with-overlays',
      'marker-color-without-markers',
      'padded-encoded-polyline',
      'max-paths-and-zero-tolerance',
    ],
    constructed: [
      {
        name: 'centered-default-camera',
        enters: ['centered-default-camera'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'centered',
          bearingDeci: 0,
          pitchDeci: 0,
          attribution: 'bottomright',
          hiDPI: 'omit',
          latlng: 'omit',
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
        }),
      },
      {
        name: 'bounded-default-padding',
        enters: ['bounded-default-padding'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'bounded',
          paddingKind: 'defaultTuple',
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
        }),
      },
      {
        name: 'asymmetric-padding-tuples',
        enters: ['asymmetric-padding-tuples'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'bounded',
          paddingKind: 'asymTuple3',
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
        }),
      },
      {
        name: 'automatic-with-overlays',
        enters: ['automatic-with-overlays'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'automatic',
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
          markers: [
            {
              lon: { kind: 'dec', val: 999 },
              lat: { kind: 'dec', val: 11334 },
              colorKind: 'paddedHex',
              colorIdx: 0,
              fgKind: 'none',
              fgIdx: 0,
              size: 'md',
              shape: 'pin',
              anchor: 'omit',
              decoration: 'paddedIcon',
              decorationIdx: 0,
            },
          ],
        }),
      },
      {
        name: 'marker-color-without-markers',
        enters: ['marker-color-without-markers'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'centered',
          markerColorKind: 'named',
          markerColorIdx: 1,
          markers: [],
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
        }),
      },
      {
        name: 'padded-encoded-polyline',
        enters: ['padded-encoded-polyline'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'automatic',
          markers: [],
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
          paths: [
            {
              kind: 'paddedEncoded',
              points: [
                [
                  { kind: 'dec', val: 999 },
                  { kind: 'dec', val: 11334 },
                ],
                [
                  { kind: 'dec', val: 1000 },
                  { kind: 'dec', val: 11336 },
                ],
              ],
              encodedIdx: 4,
              encodeMode: 'omit',
              simplifyMode: 'omit',
              strokeKind: 'named',
              strokeIdx: 0,
              width: 3,
              fillKind: 'none',
              fillIdx: 0,
            },
          ],
        }),
      },
      {
        name: 'max-paths-and-zero-tolerance',
        enters: ['max-paths-and-zero-tolerance'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'automatic',
          markers: [],
          paths: [],
          extraPathRepeat: 20,
          rdpEdgeSuite: false,
        }),
      },
    ],
  },
  resolve: resolveValidRequest,
  model: (plan) => {
    const scaleSuffix = plan.expectedHiDPI ? '@2x' : '';
    const sizeSegment = `${plan.width}x${plan.height}${scaleSuffix}.${plan.expectedFormat}`;
    let expectedPositionPartCount = 0;
    let expectedPositionLiteral: string | undefined;
    if (plan.mode === 'automatic') {
      expectedPositionLiteral = 'auto';
    } else if (plan.mode === 'bounded') {
      expectedPositionPartCount = 4;
    } else {
      const c = plan.center!;
      expectedPositionPartCount = c.bearing === 0 && c.pitch === 0 ? 3 : 5;
    }

    const expectedHasLatlng = plan.expectedLatlng;
    const expectedAttributionParam =
      plan.expectedAttribution === 'bottomright' ? null : String(plan.expectedAttribution);
    const expectedPaddingParam = plan.mode === 'centered' ? null : plan.expectedPaddingParam;
    const expectedMarkerColorParam =
      plan.markers.length > 0 && plan.normalizedMarkerColor !== undefined
        ? plan.normalizedMarkerColor
        : null;

    const expectedPathsMeta = plan.expectedPaths.map((p) => ({
      isEncoded: p.kind === 'encoded' ? true : p.encode,
      trimmedEncoded: p.kind === 'encoded' ? p.trimmedEncoded! : null,
    }));

    return {
      normalizedBaseUrl: plan.normalizedBaseUrl,
      style: plan.expectedStyle,
      sizeSegment,
      expectedPositionLiteral,
      expectedPositionPartCount,
      expectedHasLatlng,
      expectedAttributionParam,
      expectedPaddingParam,
      expectedMarkerColorParam,
      expectedMarkerCount: plan.markers.length,
      expectedPathCount: plan.paths.length,
      expectedPathsMeta,
    };
  },
  reached: (plan) => {
    const s: string[] = [];
    if (plan.mode === 'centered' && plan.center!.bearing === 0 && plan.center!.pitch === 0) {
      s.push('centered-default-camera');
    }
    if (plan.mode === 'bounded' && plan.expectedPaddingParam === null) {
      s.push('bounded-default-padding');
    }
    if (
      plan.mode === 'bounded' &&
      plan.expectedPaddingParam !== null &&
      plan.expectedPaddingParam.includes(',')
    ) {
      s.push('asymmetric-padding-tuples');
    }
    if (plan.mode === 'automatic' && (plan.markers.length > 0 || plan.paths.length > 0)) {
      s.push('automatic-with-overlays');
    }
    if (plan.markerColor !== undefined && plan.markers.length === 0) {
      s.push('marker-color-without-markers');
    }
    if (plan.paths.some((p) => p.encoded !== undefined && p.encoded !== p.encoded.trim())) {
      s.push('padded-encoded-polyline');
    }
    if (plan.paths.length === 20) {
      s.push('max-paths-and-zero-tolerance');
    }
    return s;
  },
  driver: (plan, observe) => {
    observe('result', invokeValidRequest(plan));
  },
  check: (_plan, observations, expected) => {
    const res = getObservation<ReturnType<typeof invokeValidRequest>>(observations, 'result');
    if (!res) {
      return violation('result', 'missing driver observation', 'canonical-url-structure');
    }
    if (!res.ok) {
      return violation(
        'result',
        `valid input threw ${res.errorName}: ${res.errorMessage}`,
        'canonical-url-structure',
        { actual: res, expected: { ok: true } },
      );
    }
    if (typeof res.url !== 'string') {
      return violation('result', 'returned non-string URL', 'canonical-url-structure');
    }

    let u: URL;
    try {
      u = new URL(res.url);
    } catch {
      return violation('result', `returned non-URL string "${res.url}"`, 'canonical-url-structure');
    }

    const prefix = `${expected.normalizedBaseUrl}/v1/static/${expected.style}/`;
    if (!res.url.startsWith(prefix)) {
      return violation(
        'result',
        'URL does not start with normalized baseUrl and style prefix',
        'canonical-url-structure',
        { actual: res.url, expected: prefix },
      );
    }

    const afterPrefix = u.pathname.slice(u.pathname.indexOf('/v1/static/') + '/v1/static/'.length);
    const segments = afterPrefix.split('/');
    if (segments.length !== 3) {
      return violation(
        'result',
        'URL path does not have 3 static segments',
        'canonical-url-structure',
        {
          actual: segments,
          expected: 3,
        },
      );
    }

    const positionSegment = decodeURIComponent(segments[1]!);
    const sizeSegment = decodeURIComponent(segments[2]!);

    const sizeCheck = differs(
      'result',
      'canonical-url-structure',
      sizeSegment,
      expected.sizeSegment,
      'size segment differs',
    );
    if (sizeCheck) return sizeCheck;

    if (expected.expectedPositionLiteral !== undefined) {
      const posCheck = differs(
        'result',
        'canonical-url-structure',
        positionSegment,
        expected.expectedPositionLiteral,
        'position segment differs',
      );
      if (posCheck) return posCheck;
    } else {
      const partCount = positionSegment.split(',').length;
      const countCheck = differs(
        'result',
        'canonical-url-structure',
        partCount,
        expected.expectedPositionPartCount,
        'position coordinate count differs (default bearing/pitch must be omitted)',
      );
      if (countCheck) return countCheck;
    }

    const queryDiff =
      differs(
        'result',
        'canonical-url-structure',
        u.searchParams.get('latlng'),
        expected.expectedHasLatlng ? 'true' : null,
        'latlng query parameter differs',
      ) ??
      differs(
        'result',
        'canonical-url-structure',
        u.searchParams.get('attribution'),
        expected.expectedAttributionParam,
        'attribution query parameter differs',
      ) ??
      differs(
        'result',
        'canonical-url-structure',
        u.searchParams.get('padding'),
        expected.expectedPaddingParam,
        'padding query parameter differs',
      ) ??
      differs(
        'result',
        'canonical-url-structure',
        u.searchParams.get('marker_color'),
        expected.expectedMarkerColorParam,
        'marker_color must match normalized value when markers are present and be omitted when no markers are present',
      );
    if (queryDiff) return queryDiff;

    const markerParams = u.searchParams.getAll('marker');
    const markerCountCheck = differs(
      'result',
      'canonical-url-structure',
      markerParams.length,
      expected.expectedMarkerCount,
      'marker count differs',
    );
    if (markerCountCheck) return markerCountCheck;

    for (const mp of markerParams) {
      if (mp.includes(',shape:pin')) {
        return violation(
          'result',
          `default marker shape:pin must be omitted, got "${mp}"`,
          'canonical-url-structure',
        );
      }
    }

    const pathParams = u.searchParams.getAll('path');
    const pathCountCheck = differs(
      'result',
      'canonical-url-structure',
      pathParams.length,
      expected.expectedPathCount,
      'path count differs',
    );
    if (pathCountCheck) return pathCountCheck;

    for (let i = 0; i < expected.expectedPathsMeta.length; i++) {
      const meta = expected.expectedPathsMeta[i]!;
      const rawPath = pathParams[i]!;
      const actualIsEncoded = rawPath.startsWith('enc:') || rawPath.includes('|enc:');
      const encModeCheck = differs(
        'result',
        'canonical-url-structure',
        actualIsEncoded,
        meta.isEncoded,
        `path[${i}] encoded-vs-raw format differs from encode option`,
      );
      if (encModeCheck) return encModeCheck;

      if (meta.trimmedEncoded !== null) {
        const actualEnc = rawPath.startsWith('enc:')
          ? rawPath.slice(4)
          : rawPath.slice(rawPath.indexOf('|enc:') + 5);
        const encCheck = differs(
          'result',
          'canonical-url-structure',
          actualEnc,
          meta.trimmedEncoded,
          'pre-encoded polyline must be trimmed in the serialized path parameter',
        );
        if (encCheck) return encCheck;
      }
    }

    return pass;
  },
  calibrations: [
    {
      name: 'rejects leaked default attribution=bottomright',
      law: 'canonical-url-structure',
      history: { constructed: 'centered-default-camera' },
      corrupt: (trace) =>
        trace.map((obs) => {
          if (obs.checkpoint !== 'result') return obs;
          const v = obs.value as { ok: true; url: string };
          const u = new URL(v.url);
          u.searchParams.set('attribution', 'bottomright');
          return { checkpoint: obs.checkpoint, value: { ok: true, url: u.toString() } };
        }),
    },
  ],
});

// ---------------------------------------------------------------------------
// Law 2: Server-compatible serialization, coordinate & RDP round-trip
// ---------------------------------------------------------------------------

oracleProperty({
  id: 'server-roundtrip-and-decimals',
  timeout: 15_000,
  owns: [
    'src/index.ts#centered',
    'src/index.ts#bounded',
    'src/index.ts#automatic',
    'src/polyline.ts#encodePolyline',
    'src/polyline.ts#simplifyPath',
  ],
  law: {
    statement:
      'For every valid request to centered, bounded, or automatic, every number emitted into the URL is formatted as a plain decimal accepted by the server GET grammar (never scientific notation), every raw or simplified path preserves latlng coordinate order and matches Ramer-Douglas-Peucker simplification for its tolerance, and parsing the URL back recovers the exact style, size, position, padding, attribution, markers, and paths (within 1e-5 degrees for encoded polylines). Also simplifyPath(points, 0) preserves all points unchanged.',
    authority: `${AUTHORITY_MAIN}, packages/client/src/index.ts JSDoc (latlng & PathOption), packages/client/tests/polyline.test.ts`,
    limits:
      'Encoded polylines quantize coordinates to 1e-5 degrees per the Google Encoded Polyline Algorithm. simplifyPath(points, Number.NaN) is left unspecified.',
  },
  histories: {
    arbitrary: validRequestArb,
    runs: 100,
    fixedSeeds: [20261215],
    states: [
      'centered-default-camera',
      'latlng-raw-simplified-path',
      'tiny-sub-micro-coordinates',
      'encoded-polyline-roundtrip',
      'antimeridian-polyline',
      'rdp-geometry-edges',
    ],
    constructed: [
      {
        name: 'centered-default-camera',
        enters: ['centered-default-camera'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'centered',
          bearingDeci: 0,
          pitchDeci: 0,
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
        }),
      },
      {
        name: 'latlng-raw-simplified-path',
        enters: ['latlng-raw-simplified-path'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'automatic',
          latlng: 'true',
          markers: [],
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
          paths: [
            {
              kind: 'coords',
              points: [
                [
                  { kind: 'dec', val: 13976 },
                  { kind: 'dec', val: 7552 },
                ],
                [
                  { kind: 'dec', val: 13977 },
                  { kind: 'dec', val: 7554 },
                ],
                [
                  { kind: 'dec', val: 13978 },
                  { kind: 'dec', val: 7556 },
                ],
              ],
              encodedIdx: 0,
              encodeMode: 'false',
              simplifyMode: 'small',
              strokeKind: 'named',
              strokeIdx: 1,
              width: 4,
              fillKind: 'none',
              fillIdx: 0,
            },
          ],
        }),
      },
      {
        name: 'tiny-sub-micro-coordinates',
        enters: ['tiny-sub-micro-coordinates'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'centered',
          lon: { kind: 'tiny', val: 100 },
          lat: { kind: 'tiny', val: -250 },
          zoomMilli: -1,
          bearingDeci: -1,
          pitchDeci: -1,
          latlng: 'false',
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
          markers: [
            {
              lon: { kind: 'tiny', val: -100 },
              lat: { kind: 'tiny', val: 50 },
              colorKind: 'none',
              colorIdx: 0,
              fgKind: 'none',
              fgIdx: 0,
              size: 'omit',
              shape: 'omit',
              anchor: 'omit',
              decoration: 'none',
              decorationIdx: 0,
            },
          ],
          paths: [
            {
              kind: 'coords',
              points: [
                [
                  { kind: 'tiny', val: 100 },
                  { kind: 'edge', val: 2 },
                ],
                [
                  { kind: 'dec', val: 100 },
                  { kind: 'dec', val: 200 },
                ],
              ],
              encodedIdx: 0,
              encodeMode: 'false',
              simplifyMode: 'omit',
              strokeKind: 'none',
              strokeIdx: 0,
              width: 0,
              fillKind: 'none',
              fillIdx: 0,
            },
          ],
        }),
      },
      {
        name: 'encoded-polyline-roundtrip',
        enters: ['encoded-polyline-roundtrip'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'automatic',
          latlng: 'true',
          markers: [],
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
          paths: [
            {
              kind: 'coords',
              points: [
                [
                  { kind: 'dec', val: -12020 },
                  { kind: 'dec', val: 8148 },
                ],
                [
                  { kind: 'dec', val: -12095 },
                  { kind: 'dec', val: 8613 },
                ],
                [
                  { kind: 'dec', val: -12645 },
                  { kind: 'dec', val: 9154 },
                ],
              ],
              encodedIdx: 0,
              encodeMode: 'true',
              simplifyMode: 'omit',
              strokeKind: 'hex6',
              strokeIdx: 0,
              width: 4,
              fillKind: 'hex8',
              fillIdx: 0,
            },
          ],
        }),
      },
      {
        name: 'antimeridian-polyline',
        enters: ['antimeridian-polyline'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'automatic',
          latlng: 'false',
          markers: [],
          extraPathRepeat: 0,
          rdpEdgeSuite: false,
          paths: [
            {
              kind: 'coords',
              points: [
                [
                  { kind: 'edge', val: 0 },
                  { kind: 'edge', val: 0 },
                ],
                [
                  { kind: 'edge', val: 5 },
                  { kind: 'edge', val: 5 },
                ],
                [
                  { kind: 'edge', val: 0 },
                  { kind: 'edge', val: 5 },
                ],
              ],
              encodedIdx: 0,
              encodeMode: 'true',
              simplifyMode: 'omit',
              strokeKind: 'none',
              strokeIdx: 0,
              width: 0,
              fillKind: 'none',
              fillIdx: 0,
            },
          ],
        }),
      },
      {
        name: 'rdp-geometry-edges',
        enters: ['rdp-geometry-edges'],
        build: (base): ValidRequestHistory => ({
          ...base,
          mode: 'automatic',
          latlng: 'false',
          markers: [],
          paths: [],
          extraPathRepeat: 0,
          rdpEdgeSuite: true,
        }),
      },
    ],
  },
  resolve: resolveValidRequest,
  model: (plan) => ({
    baseUrl: plan.normalizedBaseUrl,
    style: plan.expectedStyle,
    width: plan.width,
    height: plan.height,
    ratio: plan.expectedHiDPI ? 2 : 1,
    format: plan.expectedFormat,
    latlng: plan.expectedLatlng,
    attribution: plan.expectedAttribution,
    padding: plan.expectedPadding,
    center: plan.center,
    bounds: plan.bounds,
    markers: plan.expectedMarkers,
    paths: plan.expectedPaths.map((p) => ({
      ...p,
      expectedCoords:
        p.kind === 'coords' && p.simplifyTolerance > 0
          ? refSimplifyPath(p.lonLatCoords, p.simplifyTolerance)
          : p.lonLatCoords,
    })),
    zeroTolInput: [
      [0, 0],
      [1, 0],
      [2, 0],
    ] as [number, number][],
  }),
  reached: (plan) => {
    const s: string[] = [];
    if (plan.mode === 'centered' && plan.center!.bearing === 0 && plan.center!.pitch === 0) {
      s.push('centered-default-camera');
    }
    if (
      plan.expectedLatlng &&
      plan.expectedPaths.some((p) => p.kind === 'coords' && !p.encode && p.simplifyTolerance > 0)
    ) {
      s.push('latlng-raw-simplified-path');
    }
    if (
      (plan.center &&
        (isTiny(plan.center.lon) ||
          isTiny(plan.center.lat) ||
          isTiny(plan.center.zoom) ||
          isTiny(plan.center.bearing) ||
          isTiny(plan.center.pitch))) ||
      plan.expectedMarkers.some((m) => isTiny(m.lon) || isTiny(m.lat)) ||
      plan.expectedPaths.some(
        (p) => !p.encode && p.lonLatCoords.some(([lo, la]) => isTiny(lo) || isTiny(la)),
      )
    ) {
      s.push('tiny-sub-micro-coordinates');
    }
    if (
      plan.expectedPaths.some((p) => p.kind === 'coords' && p.encode && p.simplifyTolerance === 0)
    ) {
      s.push('encoded-polyline-roundtrip');
    }
    if (
      plan.expectedPaths.some(
        (p) =>
          p.kind === 'coords' &&
          p.encode &&
          p.lonLatCoords.some(([lo]) => lo === -180) &&
          p.lonLatCoords.some(([lo]) => lo === 180),
      )
    ) {
      s.push('antimeridian-polyline');
    }
    if (plan.rdpEdgeSuite) {
      s.push('rdp-geometry-edges');
    }
    return s;
  },
  driver: (plan, observe) => {
    observe('result', invokeValidRequest(plan));
    if (plan.rdpEdgeSuite) {
      const zeroTolPts: CoordinatePair[] = [
        [0, 0],
        [1, 0],
        [2, 0],
      ];
      observe('simplifyZero', simplifyPath(zeroTolPts, 0));
    }
  },
  check: (plan, observations, expected) => {
    const res = getObservation<ReturnType<typeof invokeValidRequest>>(observations, 'result');
    if (!res) {
      return violation('result', 'missing observation', 'server-roundtrip-and-decimals');
    }
    if (!res.ok) {
      return violation(
        'result',
        `valid input threw ${res.errorName}: ${res.errorMessage}`,
        'server-roundtrip-and-decimals',
        { actual: res, expected: { ok: true } },
      );
    }

    if (plan.rdpEdgeSuite) {
      const sz = getObservation<[number, number][]>(observations, 'simplifyZero');
      const szDiff = differs(
        'simplifyZero',
        'server-roundtrip-and-decimals',
        sz,
        expected.zeroTolInput,
        'simplifyPath(points, 0) must keep all collinear points unchanged',
      );
      if (szDiff) return szDiff;
    }

    const parsed = parseServerGetUrl(res.url);
    if (!parsed.ok) {
      return violation(
        'result',
        `server GET grammar rejected client URL: ${parsed.error}`,
        'server-roundtrip-and-decimals',
        { actual: { url: res.url, error: parsed.error }, expected: 'valid GET /v1/static URL' },
      );
    }

    const d = parsed.data;
    const basicDiff =
      differs(
        'result',
        'server-roundtrip-and-decimals',
        d.baseUrl,
        expected.baseUrl,
        'baseUrl differs',
      ) ??
      differs(
        'result',
        'server-roundtrip-and-decimals',
        d.style,
        expected.style,
        'style differs',
      ) ??
      differs(
        'result',
        'server-roundtrip-and-decimals',
        d.size,
        {
          width: expected.width,
          height: expected.height,
          ratio: expected.ratio,
          format: expected.format,
        },
        'size differs',
      ) ??
      differs(
        'result',
        'server-roundtrip-and-decimals',
        d.latlng,
        expected.latlng,
        'latlng differs',
      ) ??
      differs(
        'result',
        'server-roundtrip-and-decimals',
        d.attribution,
        expected.attribution,
        'attribution differs',
      ) ??
      differs(
        'result',
        'server-roundtrip-and-decimals',
        d.padding,
        expected.padding,
        'padding differs',
      );
    if (basicDiff) return basicDiff;

    if (expected.center) {
      if (d.position.mode !== 'center') {
        return violation(
          'result',
          'expected center position mode',
          'server-roundtrip-and-decimals',
        );
      }
      const c = expected.center;
      if (
        !approxEq(d.position.lon, c.lon, 1e-12) ||
        !approxEq(d.position.lat, c.lat, 1e-12) ||
        !approxEq(d.position.zoom, c.zoom, 1e-12) ||
        !approxEq(d.position.bearing, c.bearing, 1e-12) ||
        !approxEq(d.position.pitch, c.pitch, 1e-12)
      ) {
        return violation(
          'result',
          'center coordinates differ after round-trip',
          'server-roundtrip-and-decimals',
          {
            actual: d.position,
            expected: c,
          },
        );
      }
    } else if (expected.bounds) {
      if (d.position.mode !== 'bbox') {
        return violation('result', 'expected bbox position mode', 'server-roundtrip-and-decimals');
      }
      const b = expected.bounds;
      if (
        !approxEq(d.position.minLon, b.minLon, 1e-12) ||
        !approxEq(d.position.minLat, b.minLat, 1e-12) ||
        !approxEq(d.position.maxLon, b.maxLon, 1e-12) ||
        !approxEq(d.position.maxLat, b.maxLat, 1e-12)
      ) {
        return violation(
          'result',
          'bbox coordinates differ after round-trip',
          'server-roundtrip-and-decimals',
          {
            actual: d.position,
            expected: b,
          },
        );
      }
    } else if (d.position.mode !== 'auto') {
      return violation('result', 'expected auto position mode', 'server-roundtrip-and-decimals');
    }

    if (d.markers.length !== expected.markers.length) {
      return violation('result', 'marker count differs', 'server-roundtrip-and-decimals', {
        actual: d.markers.length,
        expected: expected.markers.length,
      });
    }
    for (let i = 0; i < expected.markers.length; i++) {
      const em = expected.markers[i]!;
      const am = d.markers[i]!;
      if (!approxEq(am.lon, em.lon, 1e-12) || !approxEq(am.lat, em.lat, 1e-12)) {
        return violation(
          'result',
          `marker[${i}] coordinates differ after round-trip`,
          'server-roundtrip-and-decimals',
          {
            actual: [am.lon, am.lat],
            expected: [em.lon, em.lat],
          },
        );
      }
      const metaDiff = differs(
        'result',
        'server-roundtrip-and-decimals',
        {
          color: am.color,
          fg: am.fg,
          size: am.size,
          shape: am.shape,
          anchor: am.anchor,
          label: am.label,
          icon: am.icon,
        },
        {
          color: em.color,
          fg: em.fg,
          size: em.size,
          shape: em.shape,
          anchor: em.anchor,
          label: em.label,
          icon: em.icon,
        },
        `marker[${i}] metadata differs`,
      );
      if (metaDiff) return metaDiff;
    }

    if (d.paths.length !== expected.paths.length) {
      return violation('result', 'path count differs', 'server-roundtrip-and-decimals', {
        actual: d.paths.length,
        expected: expected.paths.length,
      });
    }
    for (let i = 0; i < expected.paths.length; i++) {
      const ep = expected.paths[i]!;
      const ap = d.paths[i]!;
      const styleDiff = differs(
        'result',
        'server-roundtrip-and-decimals',
        { stroke: ap.stroke, width: ap.width, fill: ap.fill },
        { stroke: ep.stroke, width: ep.width, fill: ep.fill },
        `path[${i}] style differs`,
      );
      if (styleDiff) return styleDiff;

      const tol = ap.isEncoded ? 1e-5 : 1e-12;
      if (ap.coordinates.length !== ep.expectedCoords.length) {
        return violation(
          'result',
          `path[${i}] vertex count differs from expected RDP/round-trip`,
          'server-roundtrip-and-decimals',
          { actual: ap.coordinates, expected: ep.expectedCoords },
        );
      }
      for (let j = 0; j < ep.expectedCoords.length; j++) {
        const [el, ea] = ep.expectedCoords[j]!;
        const [al, aa] = ap.coordinates[j]!;
        if (!approxEq(al, el, tol) || !approxEq(aa, ea, tol)) {
          return violation(
            'result',
            `path[${i}].coordinates[${j}] differs from expected RDP/round-trip`,
            'server-roundtrip-and-decimals',
            { actual: [al, aa], expected: [el, ea] },
          );
        }
      }
    }

    return pass;
  },
  calibrations: [
    {
      name: 'rejects scientific notation coordinate in URL',
      law: 'server-roundtrip-and-decimals',
      history: { constructed: 'encoded-polyline-roundtrip' },
      corrupt: (trace) =>
        trace.map((obs) => {
          if (obs.checkpoint !== 'result') return obs;
          return {
            checkpoint: obs.checkpoint,
            value: {
              ok: true,
              url: 'https://maps.example.com/v1/static/liberty/1e-7,0,10/800x600.png',
            },
          };
        }),
    },
  ],
});

// ---------------------------------------------------------------------------
// Law 3: Eager validation errors (TypeError vs RangeError) — enumerated exhaustively
// ---------------------------------------------------------------------------

type InvalidCaseKind =
  | 'empty-baseUrl'
  | 'malformed-baseUrl'
  | 'ftp-baseUrl'
  | 'query-baseUrl'
  | 'hash-baseUrl'
  | 'bad-padding-tuple-len'
  | 'lon-nan'
  | 'lon-below-min'
  | 'lon-above-max'
  | 'lat-below-min'
  | 'lat-above-max'
  | 'zoom-below-min'
  | 'zoom-above-max'
  | 'bearing-below-min'
  | 'bearing-above-max'
  | 'pitch-below-min'
  | 'pitch-above-max'
  | 'bounded-minLon-oob'
  | 'bounded-minLat-oob'
  | 'bounded-maxLon-oob'
  | 'bounded-maxLat-oob'
  | 'bounded-equal-lon'
  | 'bounded-equal-lat'
  | 'width-below-min'
  | 'height-above-max'
  | 'non-integer-width'
  | 'standalone-bad-maxDimension'
  | 'padding-negative'
  | 'padding-tuple-bad-0'
  | 'padding-tuple-bad-1'
  | 'padding-tuple-bad-2'
  | 'padding-tuple-bad-3'
  | 'padding-equals-width'
  | 'padding-equals-height'
  | 'invalid-style'
  | 'invalid-format'
  | 'invalid-attribution'
  | 'invalid-marker-color-hash'
  | 'invalid-marker-fg'
  | 'marker-lon-oob'
  | 'marker-lat-oob'
  | 'invalid-marker-size'
  | 'invalid-marker-shape'
  | 'invalid-marker-anchor'
  | 'marker-none-without-decoration'
  | 'marker-none-with-xs'
  | 'marker-none-with-dot'
  | 'marker-label-and-icon'
  | 'marker-invalid-label'
  | 'marker-invalid-icon'
  | 'too-many-markers'
  | 'path-neither-coords-nor-encoded'
  | 'path-both-coords-and-encoded'
  | 'path-single-coord'
  | 'path-coord-lon-oob'
  | 'path-coord-lat-oob'
  | 'path-invalid-stroke'
  | 'path-invalid-fill'
  | 'path-width-below-min'
  | 'path-width-above-max'
  | 'path-negative-tolerance'
  | 'path-nan-tolerance'
  | 'path-empty-encoded'
  | 'path-encoded-char-below-63'
  | 'path-encoded-char-above-126'
  | 'path-encoded-lon-char-below-63'
  | 'path-encoded-lon-char-above-126'
  | 'path-truncated-lat-encoded'
  | 'path-truncated-lon-encoded'
  | 'path-overflow-lat-encoded'
  | 'path-overflow-lon-encoded'
  | 'path-single-point-encoded'
  | 'path-oob-lon-low-encoded'
  | 'path-oob-lon-high-encoded'
  | 'path-oob-lat-low-encoded'
  | 'path-oob-lat-high-encoded'
  | 'too-many-paths'
  | 'automatic-no-overlays'
  | 'client-bad-baseUrl'
  | 'client-bad-defaultStyle'
  | 'client-bad-defaultFormat'
  | 'client-bad-defaultAttribution'
  | 'client-bad-defaultMarkerColor'
  | 'client-bad-maxDimension';

const ENUMERATED_INVALID_CASES: readonly InvalidCaseKind[] = [
  'empty-baseUrl',
  'malformed-baseUrl',
  'ftp-baseUrl',
  'query-baseUrl',
  'hash-baseUrl',
  'bad-padding-tuple-len',
  'lon-nan',
  'lon-below-min',
  'lon-above-max',
  'lat-below-min',
  'lat-above-max',
  'zoom-below-min',
  'zoom-above-max',
  'bearing-below-min',
  'bearing-above-max',
  'pitch-below-min',
  'pitch-above-max',
  'bounded-minLon-oob',
  'bounded-minLat-oob',
  'bounded-maxLon-oob',
  'bounded-maxLat-oob',
  'bounded-equal-lon',
  'bounded-equal-lat',
  'width-below-min',
  'height-above-max',
  'non-integer-width',
  'standalone-bad-maxDimension',
  'padding-negative',
  'padding-tuple-bad-0',
  'padding-tuple-bad-1',
  'padding-tuple-bad-2',
  'padding-tuple-bad-3',
  'padding-equals-width',
  'padding-equals-height',
  'invalid-style',
  'invalid-format',
  'invalid-attribution',
  'invalid-marker-color-hash',
  'invalid-marker-fg',
  'marker-lon-oob',
  'marker-lat-oob',
  'invalid-marker-size',
  'invalid-marker-shape',
  'invalid-marker-anchor',
  'marker-none-without-decoration',
  'marker-none-with-xs',
  'marker-none-with-dot',
  'marker-label-and-icon',
  'marker-invalid-label',
  'marker-invalid-icon',
  'too-many-markers',
  'path-neither-coords-nor-encoded',
  'path-both-coords-and-encoded',
  'path-single-coord',
  'path-coord-lon-oob',
  'path-coord-lat-oob',
  'path-invalid-stroke',
  'path-invalid-fill',
  'path-width-below-min',
  'path-width-above-max',
  'path-negative-tolerance',
  'path-nan-tolerance',
  'path-empty-encoded',
  'path-encoded-char-below-63',
  'path-encoded-char-above-126',
  'path-encoded-lon-char-below-63',
  'path-encoded-lon-char-above-126',
  'path-truncated-lat-encoded',
  'path-truncated-lon-encoded',
  'path-overflow-lat-encoded',
  'path-overflow-lon-encoded',
  'path-single-point-encoded',
  'path-oob-lon-low-encoded',
  'path-oob-lon-high-encoded',
  'path-oob-lat-low-encoded',
  'path-oob-lat-high-encoded',
  'too-many-paths',
  'automatic-no-overlays',
  'client-bad-baseUrl',
  'client-bad-defaultStyle',
  'client-bad-defaultFormat',
  'client-bad-defaultAttribution',
  'client-bad-defaultMarkerColor',
  'client-bad-maxDimension',
];

function expectedErrorForInvalidKind(kind: InvalidCaseKind): {
  errorName: 'TypeError' | 'RangeError';
  messageHint?: string;
} {
  switch (kind) {
    case 'empty-baseUrl':
      return { errorName: 'TypeError', messageHint: 'non-empty' };
    case 'malformed-baseUrl':
    case 'ftp-baseUrl':
    case 'query-baseUrl':
    case 'hash-baseUrl':
    case 'bad-padding-tuple-len':
    case 'client-bad-baseUrl':
      return { errorName: 'TypeError' };
    case 'path-empty-encoded':
      return { errorName: 'RangeError', messageHint: 'empty' };
    case 'path-truncated-lat-encoded':
      return { errorName: 'RangeError', messageHint: 'truncated' };
    case 'path-truncated-lon-encoded':
      return { errorName: 'RangeError', messageHint: 'truncated' };
    case 'path-encoded-char-below-63':
    case 'path-encoded-char-above-126':
    case 'path-encoded-lon-char-below-63':
    case 'path-encoded-lon-char-above-126':
      return { errorName: 'RangeError', messageHint: 'invalid polyline character' };
    case 'path-overflow-lat-encoded':
    case 'path-overflow-lon-encoded':
      return { errorName: 'RangeError', messageHint: 'overflowed' };
    default:
      return { errorName: 'RangeError' };
  }
}

function runInvalidCase(
  kind: InvalidCaseKind,
): { threw: false; url: string } | { threw: true; errorName: string; errorMessage: string } {
  const base = { baseUrl: 'https://maps.example.com' };
  try {
    let url = '';
    switch (kind) {
      case 'empty-baseUrl':
        url = centered([0, 0], 5, { baseUrl: '   ' });
        break;
      case 'malformed-baseUrl':
        url = centered([0, 0], 5, { baseUrl: 'not-a-url' });
        break;
      case 'ftp-baseUrl':
        url = centered([0, 0], 5, { baseUrl: 'ftp://maps.example.com' });
        break;
      case 'query-baseUrl':
        url = centered([0, 0], 5, { baseUrl: 'https://maps.example.com?a=1' });
        break;
      case 'hash-baseUrl':
        url = centered([0, 0], 5, { baseUrl: 'https://maps.example.com#top' });
        break;
      case 'bad-padding-tuple-len':
        url = bounded([0, 0, 1, 1], { ...base, padding: [10, 20] as unknown as PaddingOption });
        break;
      case 'lon-nan':
        url = centered([Number.NaN, 0], 5, base);
        break;
      case 'lon-below-min':
        url = centered([-180.1, 0], 5, base);
        break;
      case 'lon-above-max':
        url = centered([180.1, 0], 5, base);
        break;
      case 'lat-below-min':
        url = centered([0, -85.06], 5, base);
        break;
      case 'lat-above-max':
        url = centered([0, 85.06], 5, base);
        break;
      case 'zoom-below-min':
        url = centered([0, 0], -0.1, base);
        break;
      case 'zoom-above-max':
        url = centered([0, 0], 20.1, base);
        break;
      case 'bearing-below-min':
        url = centered([0, 0], 5, { ...base, bearing: -1 });
        break;
      case 'bearing-above-max':
        url = centered([0, 0], 5, { ...base, bearing: 360.1 });
        break;
      case 'pitch-below-min':
        url = centered([0, 0], 5, { ...base, pitch: -1 });
        break;
      case 'pitch-above-max':
        url = centered([0, 0], 5, { ...base, pitch: 60.1 });
        break;
      case 'bounded-minLon-oob':
        url = bounded([-181, 0, 1, 1], base);
        break;
      case 'bounded-minLat-oob':
        url = bounded([0, -86, 1, 1], base);
        break;
      case 'bounded-maxLon-oob':
        url = bounded([0, 0, 181, 1], base);
        break;
      case 'bounded-maxLat-oob':
        url = bounded([0, 0, 1, 86], base);
        break;
      case 'bounded-equal-lon':
        url = bounded([10, 0, 10, 1], base);
        break;
      case 'bounded-equal-lat':
        url = bounded([0, 10, 1, 10], base);
        break;
      case 'width-below-min':
        url = centered([0, 0], 5, { ...base, width: 63 });
        break;
      case 'height-above-max':
        url = centered([0, 0], 5, { ...base, height: 2049 });
        break;
      case 'non-integer-width':
        url = centered([0, 0], 5, { ...base, width: 400.5 });
        break;
      case 'standalone-bad-maxDimension':
        url = centered([0, 0], 5, { ...base, width: 64, height: 64, maxDimension: 100.5 });
        break;
      case 'padding-negative':
        url = bounded([0, 0, 1, 1], { ...base, padding: -1 });
        break;
      case 'padding-tuple-bad-0':
        url = bounded([0, 0, 1, 1], { ...base, padding: [-1, 0, 0, 0] });
        break;
      case 'padding-tuple-bad-1':
        url = bounded([0, 0, 1, 1], { ...base, padding: [0, -1, 0, 0] });
        break;
      case 'padding-tuple-bad-2':
        url = bounded([0, 0, 1, 1], { ...base, padding: [0, 0, -1, 0] });
        break;
      case 'padding-tuple-bad-3':
        url = bounded([0, 0, 1, 1], { ...base, padding: [0, 0, 0, -1] });
        break;
      case 'padding-equals-width':
        url = bounded([0, 0, 1, 1], {
          ...base,
          width: 200,
          height: 200,
          padding: [0, 100, 0, 100],
        });
        break;
      case 'padding-equals-height':
        url = bounded([0, 0, 1, 1], {
          ...base,
          width: 200,
          height: 200,
          padding: [100, 0, 100, 0],
        });
        break;
      case 'invalid-style':
        url = centered([0, 0], 5, { ...base, style: 'satellite' as MapStyleName });
        break;
      case 'invalid-format':
        url = centered([0, 0], 5, { ...base, format: 'gif' as ImageFormat });
        break;
      case 'invalid-attribution':
        url = centered([0, 0], 5, { ...base, attribution: 'middle' as AttributionOption });
        break;
      case 'invalid-marker-color-hash':
        url = centered([0, 0], 5, { ...base, markers: [{ position: [0, 0], color: '#ef4444' }] });
        break;
      case 'invalid-marker-fg':
        url = centered([0, 0], 5, { ...base, markers: [{ position: [0, 0], fg: '12345' }] });
        break;
      case 'marker-lon-oob':
        url = centered([0, 0], 5, { ...base, markers: [{ position: [181, 0] }] });
        break;
      case 'marker-lat-oob':
        url = centered([0, 0], 5, { ...base, markers: [{ position: [0, 86] }] });
        break;
      case 'invalid-marker-size':
        url = centered([0, 0], 5, {
          ...base,
          markers: [{ position: [0, 0], size: 'xl' as MarkerSize }],
        });
        break;
      case 'invalid-marker-shape':
        url = centered([0, 0], 5, {
          ...base,
          markers: [{ position: [0, 0], shape: 'square' as MarkerShape }],
        });
        break;
      case 'invalid-marker-anchor':
        url = centered([0, 0], 5, {
          ...base,
          markers: [{ position: [0, 0], anchor: 'top' as MarkerAnchor }],
        });
        break;
      case 'marker-none-without-decoration':
        url = centered([0, 0], 5, { ...base, markers: [{ position: [0, 0], shape: 'none' }] });
        break;
      case 'marker-none-with-xs':
        url = centered([0, 0], 5, {
          ...base,
          markers: [{ position: [0, 0], shape: 'none', size: 'xs', icon: 'heart' }],
        });
        break;
      case 'marker-none-with-dot':
        url = centered([0, 0], 5, {
          ...base,
          markers: [{ position: [0, 0], shape: 'none', size: 'dot', icon: 'heart' }],
        });
        break;
      case 'marker-label-and-icon':
        url = centered([0, 0], 5, {
          ...base,
          markers: [{ position: [0, 0], label: 'A', icon: 'heart' }],
        });
        break;
      case 'marker-invalid-label':
        url = centered([0, 0], 5, { ...base, markers: [{ position: [0, 0], label: 'ABC' }] });
        break;
      case 'marker-invalid-icon':
        url = centered([0, 0], 5, { ...base, markers: [{ position: [0, 0], icon: '../bad' }] });
        break;
      case 'too-many-markers':
        url = centered([0, 0], 5, {
          ...base,
          markers: Array.from({ length: 51 }, () => ({ position: [0, 0] as const })),
        });
        break;
      case 'path-neither-coords-nor-encoded':
        url = centered([0, 0], 5, { ...base, paths: [{}] });
        break;
      case 'path-both-coords-and-encoded':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              coordinates: [
                [0, 0],
                [1, 1],
              ],
              encoded: '_p~iF~ps|U_ulLnnqC',
            },
          ],
        });
        break;
      case 'path-single-coord':
        url = centered([0, 0], 5, { ...base, paths: [{ coordinates: [[0, 0]] }] });
        break;
      case 'path-coord-lon-oob':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              coordinates: [
                [181, 0],
                [1, 1],
              ],
            },
          ],
        });
        break;
      case 'path-coord-lat-oob':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              coordinates: [
                [0, 86],
                [1, 1],
              ],
            },
          ],
        });
        break;
      case 'path-invalid-stroke':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              coordinates: [
                [0, 0],
                [1, 1],
              ],
              stroke: '#2563eb',
            },
          ],
        });
        break;
      case 'path-invalid-fill':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              coordinates: [
                [0, 0],
                [1, 1],
              ],
              fill: '12345',
            },
          ],
        });
        break;
      case 'path-width-below-min':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              coordinates: [
                [0, 0],
                [1, 1],
              ],
              width: 0.5,
            },
          ],
        });
        break;
      case 'path-width-above-max':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              coordinates: [
                [0, 0],
                [1, 1],
              ],
              width: 21,
            },
          ],
        });
        break;
      case 'path-negative-tolerance':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              coordinates: [
                [0, 0],
                [1, 1],
              ],
              simplifyTolerance: -0.01,
            },
          ],
        });
        break;
      case 'path-nan-tolerance':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              coordinates: [
                [0, 0],
                [1, 1],
              ],
              simplifyTolerance: Number.NaN,
            },
          ],
        });
        break;
      case 'path-empty-encoded':
        url = centered([0, 0], 5, { ...base, paths: [{ encoded: '   ' }] });
        break;
      case 'path-encoded-char-below-63':
        url = centered([0, 0], 5, { ...base, paths: [{ encoded: '!???' }] });
        break;
      case 'path-encoded-char-above-126':
        url = centered([0, 0], 5, { ...base, paths: [{ encoded: '\x7f???' }] });
        break;
      case 'path-encoded-lon-char-below-63':
        url = centered([0, 0], 5, { ...base, paths: [{ encoded: '?!??' }] });
        break;
      case 'path-encoded-lon-char-above-126':
        url = centered([0, 0], 5, { ...base, paths: [{ encoded: '?\x7f??' }] });
        break;
      case 'path-truncated-lat-encoded':
        url = centered([0, 0], 5, { ...base, paths: [{ encoded: '_p~i' }] });
        break;
      case 'path-truncated-lon-encoded':
        url = centered([0, 0], 5, { ...base, paths: [{ encoded: '_p~iF~ps' }] });
        break;
      case 'path-overflow-lat-encoded':
        url = centered([0, 0], 5, { ...base, paths: [{ encoded: '________' }] });
        break;
      case 'path-overflow-lon-encoded':
        url = centered([0, 0], 5, { ...base, paths: [{ encoded: '?________' }] });
        break;
      case 'path-single-point-encoded':
        url = centered([0, 0], 5, { ...base, paths: [{ encoded: '_p~iF~ps|U' }] });
        break;
      case 'path-oob-lon-low-encoded':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              encoded: refEncodePolyline([
                [-180.01, 0],
                [0, 0],
              ]),
            },
          ],
        });
        break;
      case 'path-oob-lon-high-encoded':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              encoded: refEncodePolyline([
                [180.01, 0],
                [0, 0],
              ]),
            },
          ],
        });
        break;
      case 'path-oob-lat-low-encoded':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              encoded: refEncodePolyline([
                [0, -85.06],
                [0, 0],
              ]),
            },
          ],
        });
        break;
      case 'path-oob-lat-high-encoded':
        url = centered([0, 0], 5, {
          ...base,
          paths: [
            {
              encoded: refEncodePolyline([
                [0, 85.06],
                [0, 0],
              ]),
            },
          ],
        });
        break;
      case 'too-many-paths':
        url = centered([0, 0], 5, {
          ...base,
          paths: Array.from({ length: 21 }, () => ({
            coordinates: [
              [0, 0],
              [1, 1],
            ] as const,
          })),
        });
        break;
      case 'automatic-no-overlays':
        url = automatic({ baseUrl: 'https://maps.example.com' });
        break;
      case 'client-bad-baseUrl':
        createOpenMapShot({ baseUrl: 'invalid' });
        break;
      case 'client-bad-defaultStyle':
        createOpenMapShot({
          baseUrl: 'https://maps.example.com',
          defaultStyle: 'bad' as MapStyleName,
        });
        break;
      case 'client-bad-defaultFormat':
        createOpenMapShot({
          baseUrl: 'https://maps.example.com',
          defaultFormat: 'bmp' as ImageFormat,
        });
        break;
      case 'client-bad-defaultAttribution':
        createOpenMapShot({
          baseUrl: 'https://maps.example.com',
          defaultAttribution: 'center' as AttributionOption,
        });
        break;
      case 'client-bad-defaultMarkerColor':
        createOpenMapShot({ baseUrl: 'https://maps.example.com', defaultMarkerColor: '#2563eb' });
        break;
      case 'client-bad-maxDimension':
        createOpenMapShot({ baseUrl: 'https://maps.example.com', maxDimension: 32 });
        break;
    }
    return { threw: false, url };
  } catch (err) {
    return {
      threw: true,
      errorName: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

oracleProperty({
  id: 'eager-validation-errors',
  timeout: 15_000,
  owns: [
    'src/index.ts#centered',
    'src/index.ts#bounded',
    'src/index.ts#automatic',
    'src/index.ts#createOpenMapShot',
  ],
  law: {
    statement:
      'For every invalid baseUrl or malformed padding type, the client throws TypeError with a clear non-empty message; for every out-of-range coordinate, inverted or degenerate bounds, invalid dimension, padding >= image size, unsupported enum/color/label/icon, conflicting options, automatic() with zero overlays, invalid/truncated/overflowed/single-point/out-of-bounds pre-encoded polyline, or marker/path cap overflow, the client throws RangeError with a clear non-empty message.',
    authority: `${AUTHORITY_MAIN}; ${AUTHORITY_MARC_DECISION}: automatic() rejects zero overlays and path.encoded validates polyline characters, decoding, and >= 2 points`,
    limits:
      'Does not check server-side Lucide icon existence in lucide-static beyond /^[a-z0-9-]+$/.',
  },
  histories: {
    enumerated: ENUMERATED_INVALID_CASES,
    states: [
      'type-error-case',
      'range-error-case',
      'automatic-no-overlays',
      'invalid-encoded-polyline',
      'single-point-encoded-polyline',
    ],
  },
  label: (kind) => kind,
  model: (kind) => expectedErrorForInvalidKind(kind),
  reached: (kind) => {
    const expected = expectedErrorForInvalidKind(kind);
    const s: string[] = [
      expected.errorName === 'TypeError' ? 'type-error-case' : 'range-error-case',
    ];
    if (kind === 'automatic-no-overlays') s.push('automatic-no-overlays');
    if (kind === 'path-encoded-char-below-63' || kind === 'path-truncated-lat-encoded') {
      s.push('invalid-encoded-polyline');
    }
    if (kind === 'path-single-point-encoded') s.push('single-point-encoded-polyline');
    return s;
  },
  driver: (kind, observe) => {
    observe('result', runInvalidCase(kind));
  },
  check: (kind, observations, expected) => {
    const res = getObservation<ReturnType<typeof runInvalidCase>>(observations, 'result');
    if (!res) {
      return violation('result', 'missing observation', 'eager-validation-errors');
    }
    if (!res.threw) {
      return violation(
        'result',
        `invalid input (${kind}) returned "${res.url}" instead of throwing ${expected.errorName}`,
        'eager-validation-errors',
        {
          actual: { threw: false, url: res.url },
          expected: { threw: true, errorName: expected.errorName },
        },
      );
    }
    const nameDiff = differs(
      'result',
      'eager-validation-errors',
      res.errorName,
      expected.errorName,
      `invalid input (${kind}) threw wrong error class`,
    );
    if (nameDiff) return nameDiff;

    if (!res.errorMessage || res.errorMessage.includes('undefined')) {
      return violation(
        'result',
        `invalid input (${kind}) produced malformed error message "${res.errorMessage}"`,
        'eager-validation-errors',
        { actual: res.errorMessage, expected: 'clear message without undefined' },
      );
    }
    if (expected.messageHint && !res.errorMessage.toLowerCase().includes(expected.messageHint)) {
      return violation(
        'result',
        `invalid input (${kind}) error message "${res.errorMessage}" missing expected detail "${expected.messageHint}"`,
        'eager-validation-errors',
        { actual: res.errorMessage, expected: expected.messageHint },
      );
    }
    return pass;
  },
  calibrations: [
    {
      name: 'rejects missing throw on invalid input',
      law: 'eager-validation-errors',
      history: { enumerated: 0 },
      corrupt: (trace) =>
        trace.map((obs) =>
          obs.checkpoint === 'result'
            ? {
                checkpoint: obs.checkpoint,
                value: {
                  threw: false,
                  url: 'https://maps.example.com/v1/static/liberty/0,0,5/800x600.png',
                },
              }
            : obs,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Law 4: 8 KB GET URL budget and progressive path simplification
// ---------------------------------------------------------------------------

interface BudgetHistory {
  kind:
    | 'exact-8192-raw-fits'
    | 'exact-8192-forced-encode-fits'
    | 'exact-8192-rdp-fits'
    | 'raw-exceeds-budget-fits-encoded'
    | 'encoded-exceeds-budget-needs-rdp'
    | 'raw-needs-encode-and-rdp'
    | 'unsimplifiable-overflow'
    | 'overflow-no-simplifiable-paths';
  extraPoints: number;
  amplitudeMilli: number;
  latlng: boolean;
  startLon: number;
  startLat: number;
}

const budgetHistoryArb: fc.Arbitrary<BudgetHistory> = fc.record({
  kind: fc.constantFrom(
    'exact-8192-raw-fits',
    'exact-8192-forced-encode-fits',
    'exact-8192-rdp-fits',
    'raw-exceeds-budget-fits-encoded',
    'encoded-exceeds-budget-needs-rdp',
    'raw-needs-encode-and-rdp',
    'unsimplifiable-overflow',
    'overflow-no-simplifiable-paths',
  ),
  extraPoints: fc.integer({ min: 0, max: 30 }),
  amplitudeMilli: fc.integer({ min: 5, max: 25 }),
  latlng: fc.boolean(),
  startLon: fc.integer({ min: -100, max: 100 }),
  startLat: fc.integer({ min: -50, max: 50 }),
});

interface ResolvedBudgetPlan {
  kind: BudgetHistory['kind'];
  latlng: boolean;
  expectMustBeEncoded: boolean;
  mustThrowRangeError: boolean;
  pointsLonLat?: [number, number][];
  options: AutomaticOptions;
}

function fillerMarkers(count: number, latlng: boolean): MarkerOption[] {
  return Array.from({ length: count }, (_, i) => ({
    position: latlng
      ? ([53.55 + i * 0.001, 9.99 + i * 0.001] as const)
      : ([9.99 + i * 0.001, 53.55 + i * 0.001] as const),
    color: '2563eb',
    fg: 'ffffff',
    size: 'lg',
    shape: 'circle',
    anchor: 'bottom',
    icon: 'landmark',
  }));
}

function resolveBudgetPlan(h: BudgetHistory): ResolvedBudgetPlan {
  const amp = h.amplitudeMilli / 1000;
  const markers = fillerMarkers(50, h.latlng);

  if (h.kind === 'exact-8192-raw-fits') {
    // Construct a baseUrl subpath padded so the serialized URL with 2 pre-encoded paths hits EXACTLY 8,192 bytes
    const stubOpts: AutomaticOptions = {
      baseUrl: 'https://maps.example.com',
      markers,
      paths: [{ encoded: '????' }],
    };
    const baseLen =
      `https://maps.example.com/v1/static/liberty/auto/800x600.png?${new URLSearchParams([
        ...markers.map((m): [string, string] => [
          'marker',
          `${m.position[0]},${m.position[1]},color:2563eb,fg:ffffff,size:lg,shape:circle,anchor:bottom,icon:landmark`,
        ]),
        ['path', 'enc:????'],
      ]).toString()}`.length;
    const padLen = Math.max(0, REF_MAX_URL_BYTES - baseLen - 1);
    const paddedBaseUrl =
      padLen > 0 ? `https://maps.example.com/${'a'.repeat(padLen)}` : 'https://maps.example.com';
    return {
      kind: h.kind,
      latlng: false,
      expectMustBeEncoded: true,
      mustThrowRangeError: false,
      pointsLonLat: [
        [0, 0],
        [0, 0],
      ],
      options: {
        ...stubOpts,
        baseUrl: paddedBaseUrl,
        latlng: false,
        markers: fillerMarkers(50, false),
      },
    };
  }

  if (h.kind === 'exact-8192-forced-encode-fits') {
    // Raw 12-point path exceeds 8,192 bytes when padded; forced-encoded polyline lands at EXACTLY 8,192 bytes
    const pts: [number, number][] = Array.from({ length: 12 }, (_, i) => [
      Number((10 + i * 0.1).toFixed(5)),
      Number((50 + (i % 2) * 0.1).toFixed(5)),
    ]);
    const enc = refEncodePolyline(pts);
    const encQuery = new URLSearchParams([['path', `enc:${enc}`]]).toString();
    const encLen = `https://maps.example.com/v1/static/liberty/auto/800x600.png?${encQuery}`.length;
    const padLen = REF_MAX_URL_BYTES - encLen - 1;
    return {
      kind: h.kind,
      latlng: false,
      expectMustBeEncoded: true,
      mustThrowRangeError: false,
      pointsLonLat: pts,
      options: {
        baseUrl: `https://maps.example.com/${'a'.repeat(padLen)}`,
        paths: [{ coordinates: pts, encode: false }],
      },
    };
  }

  if (h.kind === 'exact-8192-rdp-fits') {
    // Encoded 25-point near-collinear path exceeds 8,192 bytes; after RDP (tol 1e-5 -> 2 points) it lands at EXACTLY 8,192 bytes
    const pts: [number, number][] = Array.from({ length: 25 }, (_, i) => [
      Number((10 + i * 0.05).toFixed(5)),
      50,
    ]);
    const simplified = refSimplifyPath(pts, 1e-5);
    const simpEnc = refEncodePolyline(simplified);
    const simpQuery = new URLSearchParams([['path', `enc:${simpEnc}`]]).toString();
    const simpLen = `https://maps.example.com/v1/static/liberty/auto/800x600.png?${simpQuery}`
      .length;
    const padLen = REF_MAX_URL_BYTES - simpLen - 1;
    return {
      kind: h.kind,
      latlng: false,
      expectMustBeEncoded: true,
      mustThrowRangeError: false,
      pointsLonLat: pts,
      options: {
        baseUrl: `https://maps.example.com/${'a'.repeat(padLen)}`,
        paths: [{ coordinates: pts, encode: true }],
      },
    };
  }

  if (h.kind === 'raw-exceeds-budget-fits-encoded') {
    const n = 120 + h.extraPoints;
    const pointsLonLat: [number, number][] = Array.from({ length: n }, (_, i) => [
      Number((h.startLon + i * 0.0001).toFixed(5)),
      Number((h.startLat + Math.sin(i / 20) * amp).toFixed(5)),
    ]);
    const coords: Position[] = pointsLonLat.map(([lo, la]) => (h.latlng ? [la, lo] : [lo, la]));
    return {
      kind: h.kind,
      latlng: h.latlng,
      expectMustBeEncoded: true,
      mustThrowRangeError: false,
      pointsLonLat,
      options: {
        baseUrl: 'https://maps.example.com',
        latlng: h.latlng,
        markers,
        paths: [{ coordinates: coords, encode: false, stroke: '2563eb' }],
      },
    };
  }

  if (h.kind === 'encoded-exceeds-budget-needs-rdp' || h.kind === 'raw-needs-encode-and-rdp') {
    // 550 points with small jitter -> encoded ~2,200 bytes + 6,800 markers = ~9,000 bytes (> 8,192),
    // so the RDP tolerance loop MUST simplify it down below 8,192 bytes!
    const n = 550 + h.extraPoints;
    const pointsLonLat: [number, number][] = Array.from({ length: n }, (_, i) => [
      Number((h.startLon + i * 0.0001).toFixed(5)),
      Number((h.startLat + Math.sin(i / 80) * amp + (i % 2) * 0.0002).toFixed(5)),
    ]);
    const coords: Position[] = pointsLonLat.map(([lo, la]) => (h.latlng ? [la, lo] : [lo, la]));
    return {
      kind: h.kind,
      latlng: h.latlng,
      expectMustBeEncoded: true,
      mustThrowRangeError: false,
      pointsLonLat,
      options: {
        baseUrl: 'https://maps.example.com',
        latlng: h.latlng,
        markers,
        paths: [
          {
            coordinates: coords,
            encode: h.kind === 'encoded-exceeds-budget-needs-rdp',
            stroke: '2563eb',
          },
        ],
      },
    };
  }

  if (h.kind === 'overflow-no-simplifiable-paths') {
    // Lightweight pre-encoded path + long baseUrl subpath (> 8,192 bytes, hasSimplifiablePaths === false)
    return {
      kind: h.kind,
      latlng: false,
      expectMustBeEncoded: true,
      mustThrowRangeError: true,
      options: {
        baseUrl: `https://maps.example.com/${'a'.repeat(8150)}`,
        paths: [{ encoded: '????' }],
      },
    };
  }

  // Unsimplifiable overflow: 50 markers (~6,800 bytes) + 4 short 60-point ±20° zigzags (~2,500 bytes) > 8,192
  const makeZigZag = (offset: number): [number, number][] =>
    Array.from({ length: 60 }, (_, i) => [
      Number((h.startLon + offset + (i % 2 === 0 ? 0 : 20) + i * 0.001).toFixed(5)),
      Number((h.startLat + (i % 2 === 0 ? 0 : 20)).toFixed(5)),
    ]);
  const z0 = makeZigZag(0);
  const paths: PathOption[] = [0, 1, 2, 3].map((k) => {
    const pts = k === 0 ? z0 : makeZigZag(k * 0.5);
    return {
      coordinates: pts.map(([lo, la]): Position => (h.latlng ? [la, lo] : [lo, la])),
      encode: true,
    };
  });
  return {
    kind: h.kind,
    latlng: h.latlng,
    expectMustBeEncoded: true,
    mustThrowRangeError: true,
    pointsLonLat: z0,
    options: {
      baseUrl: 'https://maps.example.com',
      latlng: h.latlng,
      markers,
      paths,
    },
  };
}

oracleProperty({
  id: 'url-budget-and-simplification',
  timeout: 15_000,
  work: { ratio: 1.5 },
  owns: [
    'src/index.ts#centered',
    'src/index.ts#bounded',
    'src/index.ts#automatic',
    'src/polyline.ts#simplifyPath',
  ],
  law: {
    statement:
      'For every valid request with coordinate paths, the returned URL length never exceeds 8,192 characters — returning immediately when within budget, forcing polyline encoding when raw coordinates overflow, progressively applying Ramer-Douglas-Peucker simplification while preserving every path start and end vertex, and throwing RangeError if the URL still cannot fit within 8,192 characters.',
    authority: AUTHORITY_MAIN,
    limits: 'Uses synthetic sinusoidal, zigzag, and padded-budget tracks.',
  },
  histories: {
    arbitrary: budgetHistoryArb,
    runs: 20,
    fixedSeeds: [20261215],
    states: [
      'exact-8192-raw-fits',
      'exact-8192-forced-encode-fits',
      'exact-8192-rdp-fits',
      'forced-encode-under-budget',
      'rdp-simplified-under-budget',
      'raw-needs-encode-and-rdp',
      'budget-overflow-throws',
      'overflow-no-simplifiable-paths',
    ],
    constructed: [
      {
        name: 'exact-8192-raw-fits',
        enters: ['exact-8192-raw-fits'],
        build: (base): BudgetHistory => ({
          ...base,
          kind: 'exact-8192-raw-fits',
          latlng: false,
        }),
      },
      {
        name: 'exact-8192-forced-encode-fits',
        enters: ['exact-8192-forced-encode-fits'],
        build: (base): BudgetHistory => ({
          ...base,
          kind: 'exact-8192-forced-encode-fits',
          latlng: false,
        }),
      },
      {
        name: 'exact-8192-rdp-fits',
        enters: ['exact-8192-rdp-fits'],
        build: (base): BudgetHistory => ({
          ...base,
          kind: 'exact-8192-rdp-fits',
          latlng: false,
        }),
      },
      {
        name: 'forced-encode-under-budget',
        enters: ['forced-encode-under-budget'],
        build: (base): BudgetHistory => ({
          ...base,
          kind: 'raw-exceeds-budget-fits-encoded',
          extraPoints: 20,
        }),
      },
      {
        name: 'rdp-simplified-under-budget',
        enters: ['rdp-simplified-under-budget'],
        build: (base): BudgetHistory => ({
          ...base,
          kind: 'encoded-exceeds-budget-needs-rdp',
          extraPoints: 20,
        }),
      },
      {
        name: 'raw-needs-encode-and-rdp',
        enters: ['raw-needs-encode-and-rdp'],
        build: (base): BudgetHistory => ({
          ...base,
          kind: 'raw-needs-encode-and-rdp',
          extraPoints: 20,
        }),
      },
      {
        name: 'budget-overflow-throws',
        enters: ['budget-overflow-throws'],
        build: (base): BudgetHistory => ({
          ...base,
          kind: 'unsimplifiable-overflow',
        }),
      },
      {
        name: 'overflow-no-simplifiable-paths',
        enters: ['overflow-no-simplifiable-paths'],
        build: (base): BudgetHistory => ({
          ...base,
          kind: 'overflow-no-simplifiable-paths',
        }),
      },
    ],
  },
  resolve: resolveBudgetPlan,
  model: (plan) => ({
    mustThrowRangeError: plan.mustThrowRangeError,
    expectMustBeEncoded: plan.expectMustBeEncoded,
    firstPoint: plan.pointsLonLat?.[0],
    lastPoint: plan.pointsLonLat?.at(-1),
  }),
  reached: (plan) => {
    if (plan.kind === 'exact-8192-raw-fits') return ['exact-8192-raw-fits'];
    if (plan.kind === 'exact-8192-forced-encode-fits') return ['exact-8192-forced-encode-fits'];
    if (plan.kind === 'exact-8192-rdp-fits') return ['exact-8192-rdp-fits'];
    if (plan.kind === 'raw-exceeds-budget-fits-encoded') return ['forced-encode-under-budget'];
    if (plan.kind === 'encoded-exceeds-budget-needs-rdp') return ['rdp-simplified-under-budget'];
    if (plan.kind === 'raw-needs-encode-and-rdp') return ['raw-needs-encode-and-rdp'];
    if (plan.kind === 'overflow-no-simplifiable-paths') return ['overflow-no-simplifiable-paths'];
    return ['budget-overflow-throws'];
  },
  driver: (plan, observe) => {
    try {
      const url = automatic(plan.options);
      observe('result', { ok: true, url });
    } catch (err) {
      observe('result', {
        ok: false,
        errorName: err instanceof Error ? err.name : typeof err,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },
  check: (_plan, observations, expected) => {
    const res = getObservation<
      { ok: true; url: unknown } | { ok: false; errorName: string; errorMessage: string }
    >(observations, 'result');
    if (!res) {
      return violation('result', 'missing observation', 'url-budget-and-simplification');
    }

    if (expected.mustThrowRangeError) {
      if (res.ok) {
        return violation(
          'result',
          'expected RangeError for unsimplifiable overflow',
          'url-budget-and-simplification',
          { actual: res, expected: { ok: false, errorName: 'RangeError' } },
        );
      }
      return (
        differs(
          'result',
          'url-budget-and-simplification',
          res.errorName,
          'RangeError',
          'expected RangeError on overflow',
        ) ?? pass
      );
    }

    if (!res.ok) {
      return violation(
        'result',
        `budget-fitting track threw ${res.errorName}: ${res.errorMessage}`,
        'url-budget-and-simplification',
      );
    }

    if (typeof res.url !== 'string') {
      return violation(
        'result',
        `expected URL string, got ${typeof res.url}`,
        'url-budget-and-simplification',
      );
    }

    if (res.url.length > REF_MAX_URL_BYTES) {
      return violation(
        'result',
        `URL length ${res.url.length} exceeds ${REF_MAX_URL_BYTES}`,
        'url-budget-and-simplification',
        { actual: res.url.length, expected: `<= ${REF_MAX_URL_BYTES}` },
      );
    }

    const parsed = parseServerGetUrl(res.url);
    if (!parsed.ok) {
      return violation(
        'result',
        `auto-simplified URL rejected by server grammar: ${parsed.error}`,
        'url-budget-and-simplification',
      );
    }

    const path0 = parsed.data.paths[0]!;
    if (expected.expectMustBeEncoded && !path0.isEncoded) {
      return violation(
        'result',
        'over-budget raw path should have been forced to encoded polyline',
        'url-budget-and-simplification',
      );
    }

    if (expected.firstPoint && expected.lastPoint) {
      const firstAct = path0.coordinates[0]!;
      const lastAct = path0.coordinates.at(-1)!;
      if (
        !approxEq(firstAct[0], expected.firstPoint[0], 1e-5) ||
        !approxEq(firstAct[1], expected.firstPoint[1], 1e-5) ||
        !approxEq(lastAct[0], expected.lastPoint[0], 1e-5) ||
        !approxEq(lastAct[1], expected.lastPoint[1], 1e-5)
      ) {
        return violation(
          'result',
          'simplification did not preserve start and end vertices',
          'url-budget-and-simplification',
          { actual: [firstAct, lastAct], expected: [expected.firstPoint, expected.lastPoint] },
        );
      }
    }

    return pass;
  },
  calibrations: [
    {
      name: 'rejects URL exceeding 8192 bytes',
      law: 'url-budget-and-simplification',
      history: { constructed: 'forced-encode-under-budget' },
      corrupt: (trace) =>
        trace.map((obs) =>
          obs.checkpoint === 'result'
            ? {
                checkpoint: obs.checkpoint,
                value: {
                  ok: true,
                  url: `https://maps.example.com/v1/static/liberty/auto/800x600.png?path=${'a'.repeat(8200)}`,
                },
              }
            : obs,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Law 5: Bound client equivalence with standalone helpers
// ---------------------------------------------------------------------------

interface ClientEquivalenceHistory {
  baseUrlVariant: ValidRequestHistory['baseUrlVariant'];
  defaultStyle: MapStyleName | 'omit';
  defaultFormat: ImageFormat | 'omit';
  defaultAttribution: AttributionOption | 'omit';
  defaultMarkerColor: 'omit' | 'red' | '2563eb';
  maxDimension: 2048 | 4096;
  mode: 'centered' | 'bounded' | 'automatic';
  overrideStyle: MapStyleName | 'omit';
  overrideFormat: ImageFormat | 'omit';
  overrideAttribution: AttributionOption | 'omit';
  overrideMarkerColor: 'omit' | 'green';
  hasMarker: boolean;
  width: number;
  height: number;
}

const clientEquivArb: fc.Arbitrary<ClientEquivalenceHistory> = fc.record({
  baseUrlVariant: fc.constantFrom('plain', 'trailingSlashes', 'subpath', 'httpPort', 'whitespace'),
  defaultStyle: fc.constantFrom('omit', ...REF_STYLES),
  defaultFormat: fc.constantFrom('omit', ...REF_FORMATS),
  defaultAttribution: fc.constantFrom<'omit' | AttributionOption>('omit', ...REF_ATTRIBUTIONS),
  defaultMarkerColor: fc.constantFrom('omit', 'red', '2563eb'),
  maxDimension: fc.constantFrom(2048, 4096),
  mode: fc.constantFrom('centered', 'bounded', 'automatic'),
  overrideStyle: fc.constantFrom('omit', ...REF_STYLES),
  overrideFormat: fc.constantFrom('omit', ...REF_FORMATS),
  overrideAttribution: fc.constantFrom<'omit' | AttributionOption>('omit', ...REF_ATTRIBUTIONS),
  overrideMarkerColor: fc.constantFrom('omit', 'green'),
  hasMarker: fc.boolean(),
  width: fc.integer({ min: 120, max: 3000 }),
  height: fc.integer({ min: 120, max: 3000 }),
});

oracleProperty({
  id: 'bound-client-equivalence',
  timeout: 15_000,
  owns: ['src/index.ts#createOpenMapShot'],
  law: {
    statement:
      'For every valid createOpenMapShot configuration and every valid call to client.centered, client.bounded, or client.automatic, client.baseUrl equals the normalized baseUrl and the returned URL is identical to calling the matching standalone helper with the merged defaults (applying defaultMarkerColor only when markers are present).',
    authority:
      'packages/client/README.md (Bound Client & Standalone Helpers), packages/client/tests/index.test.ts',
    limits:
      'Uses valid dimensions within the configured maxDimension and valid overlays for automatic().',
  },
  histories: {
    arbitrary: clientEquivArb,
    runs: 100,
    fixedSeeds: [20261215],
    states: [
      'bound-default-applied',
      'bound-per-call-override',
      'bound-bare-omits-default-marker-color',
    ],
    constructed: [
      {
        name: 'bound-default-applied',
        enters: ['bound-default-applied'],
        build: (base): ClientEquivalenceHistory => ({
          ...base,
          defaultStyle: 'fiord',
          defaultFormat: 'avif',
          defaultAttribution: 'bottomleft',
          overrideStyle: 'omit',
          overrideFormat: 'omit',
          overrideAttribution: 'omit',
        }),
      },
      {
        name: 'bound-per-call-override',
        enters: ['bound-per-call-override'],
        build: (base): ClientEquivalenceHistory => ({
          ...base,
          defaultStyle: 'fiord',
          defaultMarkerColor: '2563eb',
          overrideStyle: 'dark',
          overrideMarkerColor: 'green',
          hasMarker: true,
        }),
      },
      {
        name: 'bound-bare-omits-default-marker-color',
        enters: ['bound-bare-omits-default-marker-color'],
        build: (base): ClientEquivalenceHistory => ({
          ...base,
          mode: 'centered',
          defaultMarkerColor: '2563eb',
          overrideMarkerColor: 'omit',
          hasMarker: false,
        }),
      },
    ],
  },
  model: (h) => ({
    expectedBaseUrl: refNormalizeBaseUrl(pickBaseUrl(h.baseUrlVariant)),
  }),
  reached: (h) => {
    const s: string[] = [];
    if (h.defaultStyle !== 'omit' && h.overrideStyle === 'omit') s.push('bound-default-applied');
    if (h.defaultStyle !== 'omit' && h.overrideStyle !== 'omit') s.push('bound-per-call-override');
    if (
      h.mode !== 'automatic' &&
      h.defaultMarkerColor !== 'omit' &&
      !h.hasMarker &&
      h.overrideMarkerColor === 'omit'
    ) {
      s.push('bound-bare-omits-default-marker-color');
    }
    return s;
  },
  driver: (h, observe) => {
    const baseUrl = pickBaseUrl(h.baseUrlVariant);
    const width = Math.min(h.width, h.maxDimension);
    const height = Math.min(h.height, h.maxDimension);
    const includeMarker = h.hasMarker || h.mode === 'automatic';
    const markers: MarkerOption[] | undefined = includeMarker
      ? [{ position: [9.9937, 53.5511] }]
      : undefined;

    const clientOpts: OpenMapShotClientOptions = {
      baseUrl,
      maxDimension: h.maxDimension,
      ...(h.defaultStyle !== 'omit' ? { defaultStyle: h.defaultStyle } : {}),
      ...(h.defaultFormat !== 'omit' ? { defaultFormat: h.defaultFormat } : {}),
      ...(h.defaultAttribution !== 'omit' ? { defaultAttribution: h.defaultAttribution } : {}),
      ...(h.defaultMarkerColor !== 'omit' ? { defaultMarkerColor: h.defaultMarkerColor } : {}),
    };

    const callOpts = {
      width,
      height,
      ...(h.overrideStyle !== 'omit' ? { style: h.overrideStyle } : {}),
      ...(h.overrideFormat !== 'omit' ? { format: h.overrideFormat } : {}),
      ...(h.overrideAttribution !== 'omit' ? { attribution: h.overrideAttribution } : {}),
      ...(h.overrideMarkerColor !== 'omit' ? { markerColor: h.overrideMarkerColor } : {}),
      ...(markers !== undefined ? { markers } : {}),
    };

    const mergedMarkerColor =
      h.overrideMarkerColor !== 'omit'
        ? h.overrideMarkerColor
        : includeMarker && h.defaultMarkerColor !== 'omit'
          ? h.defaultMarkerColor
          : undefined;

    const standaloneOpts = {
      baseUrl,
      maxDimension: h.maxDimension,
      width,
      height,
      style:
        h.overrideStyle !== 'omit'
          ? h.overrideStyle
          : h.defaultStyle !== 'omit'
            ? h.defaultStyle
            : 'liberty',
      format:
        h.overrideFormat !== 'omit'
          ? h.overrideFormat
          : h.defaultFormat !== 'omit'
            ? h.defaultFormat
            : 'png',
      attribution:
        h.overrideAttribution !== 'omit'
          ? h.overrideAttribution
          : h.defaultAttribution !== 'omit'
            ? h.defaultAttribution
            : 'bottomright',
      ...(mergedMarkerColor !== undefined ? { markerColor: mergedMarkerColor } : {}),
      ...(markers !== undefined ? { markers } : {}),
    };

    try {
      const client = createOpenMapShot(clientOpts);
      let boundUrl: string;
      let standaloneUrl: string;
      if (h.mode === 'centered') {
        boundUrl = client.centered([9.9937, 53.5511], 13, callOpts);
        standaloneUrl = centered([9.9937, 53.5511], 13, standaloneOpts);
      } else if (h.mode === 'bounded') {
        boundUrl = client.bounded([9.85, 53.48, 10.12, 53.62], callOpts);
        standaloneUrl = bounded([9.85, 53.48, 10.12, 53.62], standaloneOpts);
      } else {
        boundUrl = client.automatic(callOpts);
        standaloneUrl = automatic(standaloneOpts);
      }
      observe('result', { ok: true, clientBaseUrl: client.baseUrl, boundUrl, standaloneUrl });
    } catch (err) {
      observe('result', {
        ok: false,
        errorName: err instanceof Error ? err.name : typeof err,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },
  check: (_h, observations, expected) => {
    const res = getObservation<
      | { ok: true; clientBaseUrl: string; boundUrl: string; standaloneUrl: string }
      | { ok: false; errorName: string; errorMessage: string }
    >(observations, 'result');
    if (!res) {
      return violation('result', 'missing observation', 'bound-client-equivalence');
    }
    if (!res.ok) {
      return violation(
        'result',
        `bound client threw ${res.errorName}: ${res.errorMessage}`,
        'bound-client-equivalence',
      );
    }
    return (
      differs(
        'result',
        'bound-client-equivalence',
        res.clientBaseUrl,
        expected.expectedBaseUrl,
        'client.baseUrl differs from normalized baseUrl',
      ) ??
      differs(
        'result',
        'bound-client-equivalence',
        res.boundUrl,
        res.standaloneUrl,
        'bound client URL differs from standalone helper URL',
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: 'rejects mismatch between bound client and standalone URL',
      law: 'bound-client-equivalence',
      history: { constructed: 'bound-default-applied' },
      corrupt: (trace) =>
        trace.map((obs) => {
          if (obs.checkpoint !== 'result') return obs;
          const v = obs.value as {
            ok: true;
            clientBaseUrl: string;
            boundUrl: string;
            standaloneUrl: string;
          };
          return {
            checkpoint: obs.checkpoint,
            value: { ...v, boundUrl: `${v.boundUrl}&extra=1` },
          };
        }),
    },
  ],
});
