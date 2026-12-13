export const MapStyle = {
  LIBERTY: 'liberty',
  BRIGHT: 'bright',
  POSITRON: 'positron',
  DARK: 'dark',
  FIORD: 'fiord',
} as const;

export type MapStyleName = (typeof MapStyle)[keyof typeof MapStyle];

export const IMAGE_FORMATS = ['png', 'webp', 'jpeg', 'avif'] as const;

export type ImageFormat = (typeof IMAGE_FORMATS)[number];

export type Position = readonly [lon: number, lat: number];

export interface StaticMapOptions {
  /** OpenFreeMap style name (default: 'liberty') */
  style?: MapStyleName;
  /** Output width in logical pixels, 64..1280 (default: 800) */
  width?: number;
  /** Output height in logical pixels, 64..1280 (default: 600) */
  height?: number;
  /** Render at 2x retina pixel density (@2x) (default: false) */
  hiDPI?: boolean;
  /** Output image format (default: 'png') */
  format?: ImageFormat;
  /** Camera bearing in degrees, 0..360 (default: 0) */
  bearing?: number;
  /** Camera pitch in degrees, 0..60 (default: 0) */
  pitch?: number;
}

export interface CenteredOptions extends StaticMapOptions {
  /** Base URL of your openmapshot instance (e.g. "https://maps.example.com") */
  baseUrl: string;
}

export interface OpenMapShotClientOptions {
  /** Base URL of your openmapshot instance (e.g. "https://maps.example.com") */
  baseUrl: string;
  /** Default OpenFreeMap style when omitted in centered() calls */
  defaultStyle?: MapStyleName;
  /** Default image format when omitted in centered() calls */
  defaultFormat?: ImageFormat;
}

export interface OpenMapShotClient {
  readonly baseUrl: string;
  centered: (center: Position, zoom: number, options?: StaticMapOptions) => string;
}

const ALLOWED_STYLES = new Set<string>(Object.values(MapStyle));
const ALLOWED_FORMATS = new Set<string>(IMAGE_FORMATS);

const DEFAULT_STYLE: MapStyleName = MapStyle.LIBERTY;
const DEFAULT_FORMAT: ImageFormat = 'png';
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

/**
 * Build a centered static map image URL for an openmapshot server.
 */
export function centered(center: Position, zoom: number, options: CenteredOptions): string {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const [lon, lat] = center;

  const style = options.style ?? DEFAULT_STYLE;
  const width = options.width ?? DEFAULT_WIDTH;
  const height = options.height ?? DEFAULT_HEIGHT;
  const hiDPI = options.hiDPI ?? false;
  const format = options.format ?? DEFAULT_FORMAT;
  const bearing = options.bearing ?? 0;
  const pitch = options.pitch ?? 0;

  assertStyle(style);
  assertFormat(format);
  assertRange('lon', lon, -180, 180);
  assertRange('lat', lat, -85.0511, 85.0511);
  assertRange('zoom', zoom, 0, 20);
  assertRange('bearing', bearing, 0, 360);
  assertRange('pitch', pitch, 0, 60);
  assertIntRange('width', width, 64, 1280);
  assertIntRange('height', height, 64, 1280);

  const positionSegment =
    bearing === 0 && pitch === 0
      ? `${lon},${lat},${zoom}`
      : `${lon},${lat},${zoom},${bearing},${pitch}`;

  const scaleSuffix = hiDPI ? '@2x' : '';
  const sizeSegment = `${width}x${height}${scaleSuffix}.${format}`;

  return `${baseUrl}/v1/static/${style}/${positionSegment}/${sizeSegment}`;
}

/**
 * Create an openmapshot client bound to a specific server domain.
 */
export function createOpenMapShot(options: OpenMapShotClientOptions): OpenMapShotClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const defaultStyle = options.defaultStyle ?? DEFAULT_STYLE;
  const defaultFormat = options.defaultFormat ?? DEFAULT_FORMAT;

  assertStyle(defaultStyle);
  assertFormat(defaultFormat);

  return {
    baseUrl,
    centered(center: Position, zoom: number, callOptions: StaticMapOptions = {}): string {
      return centered(center, zoom, {
        ...callOptions,
        baseUrl,
        style: callOptions.style ?? defaultStyle,
        format: callOptions.format ?? defaultFormat,
      });
    },
  };
}
