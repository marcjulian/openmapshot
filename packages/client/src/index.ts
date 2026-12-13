export const MapStyle = {
  LIBERTY: 'liberty',
  BRIGHT: 'bright',
  POSITRON: 'positron',
  DARK: 'dark',
  FIORD: 'fiord',
} as const;

export type MapStyleName = (typeof MapStyle)[keyof typeof MapStyle];

export const IMAGE_FORMATS = ['png', 'webp', 'jpeg', 'jpg', 'avif'] as const;

export type ImageFormat = (typeof IMAGE_FORMATS)[number];

export const ATTRIBUTION_POSITIONS = ['bottomright', 'bottomleft', 'topleft', 'topright'] as const;

export type AttributionPosition = (typeof ATTRIBUTION_POSITIONS)[number];
export type AttributionOption = AttributionPosition | false;

export type Position = readonly [first: number, second: number];

export interface StaticMapOptions {
  /** OpenFreeMap style name (default: 'liberty') */
  style?: MapStyleName;
  /** Output width in logical pixels, 64..maxDimension (default: 800) */
  width?: number;
  /** Output height in logical pixels, 64..maxDimension (default: 600) */
  height?: number;
  /** Render at 2x retina pixel density (@2x) (default: false) */
  hiDPI?: boolean;
  /** Output image format (default: 'png') */
  format?: ImageFormat;
  /** Camera bearing in degrees, 0..360 (default: 0) */
  bearing?: number;
  /** Camera pitch in degrees, 0..60 (default: 0) */
  pitch?: number;
  /** Interpret coordinate pairs as [lat, lon] instead of [lon, lat] (default: false) */
  latlng?: boolean;
  /** Position of the OpenFreeMap © OpenStreetMap attribution badge, or false to disable */
  attribution?: AttributionOption;
}

export interface CenteredOptions extends StaticMapOptions {
  /** Base URL of your openmapshot instance (e.g. "https://maps.example.com") */
  baseUrl: string;
  /** Maximum allowed logical width/height in px (default: 2048) */
  maxDimension?: number;
}

export interface OpenMapShotClientOptions {
  /** Base URL of your openmapshot instance (e.g. "https://maps.example.com") */
  baseUrl: string;
  /** Default OpenFreeMap style when omitted in URL builder calls */
  defaultStyle?: MapStyleName;
  /** Default image format when omitted in URL builder calls */
  defaultFormat?: ImageFormat;
  /** Default attribution badge placement (default: 'bottomright') */
  defaultAttribution?: AttributionOption;
  /** Maximum allowed logical width/height in px (default: 2048) */
  maxDimension?: number;
}

export interface OpenMapShotClient {
  readonly baseUrl: string;
  centered: (position: Position, zoom: number, options?: StaticMapOptions) => string;
}

const ALLOWED_STYLES = new Set<string>(Object.values(MapStyle));
const ALLOWED_FORMATS = new Set<string>(IMAGE_FORMATS);
const ALLOWED_ATTRIBUTION = new Set<string>(ATTRIBUTION_POSITIONS);

const MIN_DIMENSION = 64;
const DEFAULT_MAX_DIMENSION = 2048;
const DEFAULT_STYLE: MapStyleName = MapStyle.LIBERTY;
const DEFAULT_FORMAT: ImageFormat = 'png';
const DEFAULT_ATTRIBUTION: AttributionOption = 'bottomright';
const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 600;

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) {
    throw new TypeError('baseUrl must be a non-empty http(s) URL');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new TypeError(`Invalid baseUrl: "${baseUrl}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TypeError(`baseUrl must use http or https protocol, got "${parsed.protocol}"`);
  }

  if (parsed.search || parsed.hash) {
    throw new TypeError('baseUrl must not contain query parameters or a hash fragment');
  }

  const pathname = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${pathname}`;
}

function assertRange(name: string, value: number, min: number, max: number): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} must be a finite number between ${min} and ${max}, got ${value}`);
  }
}

function assertIntRange(name: string, value: number, min: number, max: number): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer between ${min} and ${max}, got ${value}`);
  }
}

function assertStyle(style: string): asserts style is MapStyleName {
  if (!ALLOWED_STYLES.has(style)) {
    throw new RangeError(
      `style must be one of: ${Array.from(ALLOWED_STYLES).join(', ')}, got "${style}"`,
    );
  }
}

function assertFormat(format: string): asserts format is ImageFormat {
  if (!ALLOWED_FORMATS.has(format)) {
    throw new RangeError(
      `format must be one of: ${Array.from(ALLOWED_FORMATS).join(', ')}, got "${format}"`,
    );
  }
}

function assertAttribution(attribution: AttributionOption): void {
  if (attribution !== false && !ALLOWED_ATTRIBUTION.has(attribution)) {
    throw new RangeError(
      `attribution must be one of: ${[...ATTRIBUTION_POSITIONS, 'false'].join(', ')}, got "${String(attribution)}"`,
    );
  }
}

/**
 * Build a centered static map image URL for an openmapshot server.
 */
export function centered(position: Position, zoom: number, options: CenteredOptions): string {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const style = options.style ?? DEFAULT_STYLE;
  const width = options.width ?? DEFAULT_WIDTH;
  const height = options.height ?? DEFAULT_HEIGHT;
  const hiDPI = options.hiDPI ?? false;
  const format = options.format ?? DEFAULT_FORMAT;
  const bearing = options.bearing ?? 0;
  const pitch = options.pitch ?? 0;
  const latlng = options.latlng ?? false;
  const attribution = options.attribution ?? DEFAULT_ATTRIBUTION;
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;

  assertStyle(style);
  assertFormat(format);
  assertAttribution(attribution);
  assertIntRange('maxDimension', maxDimension, MIN_DIMENSION, Number.MAX_SAFE_INTEGER);

  const [first, second] = position;
  const lon = latlng ? second : first;
  const lat = latlng ? first : second;

  assertRange('lon', lon, -180, 180);
  assertRange('lat', lat, -85.0511, 85.0511);
  assertRange('zoom', zoom, 0, 20);
  assertRange('bearing', bearing, 0, 360);
  assertRange('pitch', pitch, 0, 60);
  assertIntRange('width', width, MIN_DIMENSION, maxDimension);
  assertIntRange('height', height, MIN_DIMENSION, maxDimension);

  const positionSegment =
    bearing === 0 && pitch === 0
      ? `${first},${second},${zoom}`
      : `${first},${second},${zoom},${bearing},${pitch}`;

  const scaleSuffix = hiDPI ? '@2x' : '';
  const sizeSegment = `${width}x${height}${scaleSuffix}.${format}`;

  const params = new URLSearchParams();
  if (latlng) {
    params.set('latlng', 'true');
  }
  if (attribution !== DEFAULT_ATTRIBUTION) {
    params.set('attribution', String(attribution));
  }

  const queryString = params.toString();
  const suffix = queryString ? `?${queryString}` : '';

  return `${baseUrl}/v1/static/${style}/${positionSegment}/${sizeSegment}${suffix}`;
}

/**
 * Create a typed openmapshot URL builder bound to your server domain.
 */
export function createOpenMapShot(options: OpenMapShotClientOptions): OpenMapShotClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const defaultStyle = options.defaultStyle ?? DEFAULT_STYLE;
  const defaultFormat = options.defaultFormat ?? DEFAULT_FORMAT;
  const defaultAttribution = options.defaultAttribution ?? DEFAULT_ATTRIBUTION;
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;

  assertStyle(defaultStyle);
  assertFormat(defaultFormat);
  assertAttribution(defaultAttribution);
  assertIntRange('maxDimension', maxDimension, MIN_DIMENSION, Number.MAX_SAFE_INTEGER);

  return {
    baseUrl,
    centered(position: Position, zoom: number, callOptions: StaticMapOptions = {}): string {
      return centered(position, zoom, {
        ...callOptions,
        baseUrl,
        maxDimension,
        style: callOptions.style ?? defaultStyle,
        format: callOptions.format ?? defaultFormat,
        attribution: callOptions.attribution ?? defaultAttribution,
      });
    },
  };
}
