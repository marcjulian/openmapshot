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

export const MARKER_SIZES = ['xs', 'dot', 'sm', 'md', 'lg'] as const;

export type MarkerSize = (typeof MARKER_SIZES)[number];

export const MARKER_NAMED_COLORS = [
  'red',
  'blue',
  'green',
  'orange',
  'purple',
  'black',
  'white',
] as const;

export type MarkerNamedColor = (typeof MARKER_NAMED_COLORS)[number];

export type Position = readonly [first: number, second: number];
export type Bounds = readonly [
  firstMin: number,
  secondMin: number,
  firstMax: number,
  secondMax: number,
];
export type PaddingOption =
  | number
  | readonly [top: number, right: number, bottom: number, left: number];

export interface MarkerOption {
  /** Marker coordinates ([lon, lat], or [lat, lon] when latlng is true) */
  position: Position;
  /** 6-char hex without '#' (e.g. '2563eb') or named color preset */
  color?: string;
  /** Pin size ('sm' | 'md' | 'lg') or dot ('xs' | 'dot') */
  size?: MarkerSize;
  /** Optional 1-2 alphanumeric characters (mutually exclusive with icon) */
  label?: string;
  /** Optional kebab-case Lucide icon name (mutually exclusive with label) */
  icon?: string;
}

export interface BaseStaticMapOptions {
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
  /** Interpret coordinate pairs as [lat, lon] instead of [lon, lat] (default: false) */
  latlng?: boolean;
  /** Position of the OpenFreeMap © OpenStreetMap attribution badge, or false to disable */
  attribution?: AttributionOption;
  /** Default color for markers that omit color (6-char hex without '#' or named color) */
  markerColor?: string;
  /** Optional list of markers (max 50) */
  markers?: readonly MarkerOption[];
}

export interface StaticMapOptions extends BaseStaticMapOptions {
  /** Camera bearing in degrees, 0..360 (default: 0) */
  bearing?: number;
  /** Camera pitch in degrees, 0..60 (default: 0) */
  pitch?: number;
}

export interface BoundedStaticMapOptions extends BaseStaticMapOptions {
  /** CSS-style pixel padding around bounds: single value or [top, right, bottom, left] (default: 40) */
  padding?: PaddingOption;
}

export interface AutomaticStaticMapOptions extends BaseStaticMapOptions {
  /** CSS-style pixel padding around overlays: single value or [top, right, bottom, left] (default: 40) */
  padding?: PaddingOption;
}

export interface StandaloneBaseOptions {
  /** Base URL of your openmapshot instance (e.g. "https://maps.example.com") */
  baseUrl: string;
  /** Maximum allowed logical width/height in px (default: 2048) */
  maxDimension?: number;
}

export interface CenteredOptions extends StaticMapOptions, StandaloneBaseOptions {}
export interface BoundedOptions extends BoundedStaticMapOptions, StandaloneBaseOptions {}
export interface AutomaticOptions extends AutomaticStaticMapOptions, StandaloneBaseOptions {}

export interface OpenMapShotClientOptions {
  /** Base URL of your openmapshot instance (e.g. "https://maps.example.com") */
  baseUrl: string;
  /** Default OpenFreeMap style when omitted in URL builder calls */
  defaultStyle?: MapStyleName;
  /** Default image format when omitted in URL builder calls */
  defaultFormat?: ImageFormat;
  /** Default attribution badge placement (default: 'bottomright') */
  defaultAttribution?: AttributionOption;
  /** Default color for markers that omit color (6-char hex without '#' or named color) */
  defaultMarkerColor?: string;
  /** Maximum allowed logical width/height in px (default: 2048) */
  maxDimension?: number;
}

export interface OpenMapShotClient {
  readonly baseUrl: string;
  centered: (position: Position, zoom: number, options?: StaticMapOptions) => string;
  bounded: (bounds: Bounds, options?: BoundedStaticMapOptions) => string;
  automatic: (options?: AutomaticStaticMapOptions) => string;
}

const ALLOWED_STYLES = new Set<string>(Object.values(MapStyle));
const ALLOWED_FORMATS = new Set<string>(IMAGE_FORMATS);
const ALLOWED_ATTRIBUTION = new Set<string>(ATTRIBUTION_POSITIONS);
const ALLOWED_MARKER_SIZES = new Set<string>(MARKER_SIZES);
const ALLOWED_MARKER_COLORS = new Set<string>(MARKER_NAMED_COLORS);

const HEX_COLOR_PATTERN = /^[0-9a-f]{6}$/i;
const LABEL_PATTERN = /^[a-zA-Z0-9]{1,2}$/;
const ICON_NAME_PATTERN = /^[a-z0-9-]+$/;

const MIN_DIMENSION = 64;
const DEFAULT_MAX_DIMENSION = 2048;
const DEFAULT_STYLE: MapStyleName = MapStyle.LIBERTY;
const DEFAULT_FORMAT: ImageFormat = 'png';
const DEFAULT_ATTRIBUTION: AttributionOption = 'bottomright';
const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 600;
const DEFAULT_PADDING = 40;
const MAX_MARKERS = 50;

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

function normalizeMarkerColor(field: string, color: string): string {
  const normalized = color.trim().toLowerCase();
  if (!ALLOWED_MARKER_COLORS.has(normalized) && !HEX_COLOR_PATTERN.test(normalized)) {
    throw new RangeError(
      `${field} must be a 6-char hex without "#" or one of: ${MARKER_NAMED_COLORS.join(', ')}`,
    );
  }
  return normalized;
}

function serializeMarkers(markers: readonly MarkerOption[] | undefined, latlng: boolean): string[] {
  if (!markers || markers.length === 0) {
    return [];
  }

  if (markers.length > MAX_MARKERS) {
    throw new RangeError(`at most ${MAX_MARKERS} markers are allowed, got ${markers.length}`);
  }

  return markers.map((marker, idx) => {
    const [first, second] = marker.position;
    const lon = latlng ? second : first;
    const lat = latlng ? first : second;

    assertRange(`markers[${idx}].lon`, lon, -180, 180);
    assertRange(`markers[${idx}].lat`, lat, -85.0511, 85.0511);

    if (marker.label !== undefined && marker.icon !== undefined) {
      throw new RangeError(`markers[${idx}] cannot specify both "label" and "icon"`);
    }

    const parts: string[] = [`${first}`, `${second}`];

    if (marker.color !== undefined) {
      parts.push(`color:${normalizeMarkerColor(`markers[${idx}].color`, marker.color)}`);
    }

    if (marker.size !== undefined) {
      if (!ALLOWED_MARKER_SIZES.has(marker.size)) {
        throw new RangeError(
          `markers[${idx}].size must be one of: ${MARKER_SIZES.join(', ')}, got "${String(marker.size)}"`,
        );
      }
      parts.push(`size:${marker.size}`);
    }

    if (marker.label !== undefined) {
      if (!LABEL_PATTERN.test(marker.label)) {
        throw new RangeError(`markers[${idx}].label must be 1 to 2 alphanumeric characters`);
      }
      parts.push(`label:${marker.label}`);
    }

    if (marker.icon !== undefined) {
      const iconName = marker.icon.trim().toLowerCase();
      if (!ICON_NAME_PATTERN.test(iconName)) {
        throw new RangeError(
          `markers[${idx}].icon must be a kebab-case Lucide icon name (/^[a-z0-9-]+$/)`,
        );
      }
      parts.push(`icon:${iconName}`);
    }

    return parts.join(',');
  });
}

function normalizePadding(
  padding: PaddingOption | undefined,
  width: number,
  height: number,
): string | null {
  let top: number;
  let right: number;
  let bottom: number;
  let left: number;

  if (padding === undefined) {
    top = DEFAULT_PADDING;
    right = DEFAULT_PADDING;
    bottom = DEFAULT_PADDING;
    left = DEFAULT_PADDING;
  } else if (typeof padding === 'number') {
    assertIntRange('padding', padding, 0, Number.MAX_SAFE_INTEGER);
    top = padding;
    right = padding;
    bottom = padding;
    left = padding;
  } else if (Array.isArray(padding) && padding.length === 4) {
    const [t, r, b, l] = padding;
    assertIntRange('padding[0]', t, 0, Number.MAX_SAFE_INTEGER);
    assertIntRange('padding[1]', r, 0, Number.MAX_SAFE_INTEGER);
    assertIntRange('padding[2]', b, 0, Number.MAX_SAFE_INTEGER);
    assertIntRange('padding[3]', l, 0, Number.MAX_SAFE_INTEGER);
    top = t;
    right = r;
    bottom = b;
    left = l;
  } else {
    throw new TypeError('padding must be a non-negative integer or [top, right, bottom, left]');
  }

  if (left + right >= width || top + bottom >= height) {
    throw new RangeError(
      `padding (${top},${right},${bottom},${left}) must be smaller than image dimensions (${width}x${height})`,
    );
  }

  if (
    top === DEFAULT_PADDING &&
    right === DEFAULT_PADDING &&
    bottom === DEFAULT_PADDING &&
    left === DEFAULT_PADDING
  ) {
    return null;
  }

  if (top === right && right === bottom && bottom === left) {
    return String(top);
  }

  return `${top},${right},${bottom},${left}`;
}

function buildStaticUrl(params: {
  baseUrl: string;
  style: MapStyleName;
  positionSegment: string;
  width: number;
  height: number;
  hiDPI: boolean;
  format: ImageFormat;
  latlng: boolean;
  attribution: AttributionOption;
  paddingParam?: string | null;
  markerColorParam?: string;
  markerParams: string[];
}): string {
  const scaleSuffix = params.hiDPI ? '@2x' : '';
  const sizeSegment = `${params.width}x${params.height}${scaleSuffix}.${params.format}`;

  const search = new URLSearchParams();
  if (params.latlng) {
    search.set('latlng', 'true');
  }
  if (params.attribution !== DEFAULT_ATTRIBUTION) {
    search.set('attribution', String(params.attribution));
  }
  if (params.paddingParam !== undefined && params.paddingParam !== null) {
    search.set('padding', params.paddingParam);
  }
  if (params.markerColorParam !== undefined) {
    search.set('marker_color', params.markerColorParam);
  }
  for (const marker of params.markerParams) {
    search.append('marker', marker);
  }

  const queryString = search.toString();
  const suffix = queryString ? `?${queryString}` : '';

  return `${params.baseUrl}/v1/static/${params.style}/${params.positionSegment}/${sizeSegment}${suffix}`;
}

function validateCommonOptions(options: BaseStaticMapOptions & StandaloneBaseOptions) {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const style = options.style ?? DEFAULT_STYLE;
  const width = options.width ?? DEFAULT_WIDTH;
  const height = options.height ?? DEFAULT_HEIGHT;
  const hiDPI = options.hiDPI ?? false;
  const format = options.format ?? DEFAULT_FORMAT;
  const latlng = options.latlng ?? false;
  const attribution = options.attribution ?? DEFAULT_ATTRIBUTION;
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;

  assertStyle(style);
  assertFormat(format);
  assertAttribution(attribution);
  assertIntRange('maxDimension', maxDimension, MIN_DIMENSION, Number.MAX_SAFE_INTEGER);
  assertIntRange('width', width, MIN_DIMENSION, maxDimension);
  assertIntRange('height', height, MIN_DIMENSION, maxDimension);

  const markerColorParam =
    options.markerColor !== undefined
      ? normalizeMarkerColor('markerColor', options.markerColor)
      : undefined;
  const markerParams = serializeMarkers(options.markers, latlng);

  return {
    baseUrl,
    style,
    width,
    height,
    hiDPI,
    format,
    latlng,
    attribution,
    markerColorParam,
    markerParams,
  };
}

/**
 * Build a centered static map image URL for an openmapshot server.
 */
export function centered(position: Position, zoom: number, options: CenteredOptions): string {
  const common = validateCommonOptions(options);
  const bearing = options.bearing ?? 0;
  const pitch = options.pitch ?? 0;

  const [first, second] = position;
  const lon = common.latlng ? second : first;
  const lat = common.latlng ? first : second;

  assertRange('lon', lon, -180, 180);
  assertRange('lat', lat, -85.0511, 85.0511);
  assertRange('zoom', zoom, 0, 20);
  assertRange('bearing', bearing, 0, 360);
  assertRange('pitch', pitch, 0, 60);

  const positionSegment =
    bearing === 0 && pitch === 0
      ? `${first},${second},${zoom}`
      : `${first},${second},${zoom},${bearing},${pitch}`;

  return buildStaticUrl({ ...common, positionSegment });
}

/**
 * Build a bounding-box static map image URL for an openmapshot server.
 */
export function bounded(bounds: Bounds, options: BoundedOptions): string {
  const common = validateCommonOptions(options);
  const paddingParam = normalizePadding(options.padding, common.width, common.height);

  const [a, b, c, d] = bounds;
  const minLon = common.latlng ? b : a;
  const minLat = common.latlng ? a : b;
  const maxLon = common.latlng ? d : c;
  const maxLat = common.latlng ? c : d;

  assertRange('minLon', minLon, -180, 180);
  assertRange('minLat', minLat, -85.0511, 85.0511);
  assertRange('maxLon', maxLon, -180, 180);
  assertRange('maxLat', maxLat, -85.0511, 85.0511);

  if (minLon >= maxLon) {
    throw new RangeError(`minLon (${minLon}) must be less than maxLon (${maxLon})`);
  }
  if (minLat >= maxLat) {
    throw new RangeError(`minLat (${minLat}) must be less than maxLat (${maxLat})`);
  }

  return buildStaticUrl({
    ...common,
    positionSegment: `${a},${b},${c},${d}`,
    paddingParam,
  });
}

/**
 * Build an auto-fitted static map image URL for an openmapshot server.
 */
export function automatic(options: AutomaticOptions): string {
  const common = validateCommonOptions(options);
  const paddingParam = normalizePadding(options.padding, common.width, common.height);

  return buildStaticUrl({
    ...common,
    positionSegment: 'auto',
    paddingParam,
  });
}

/**
 * Create a typed openmapshot URL builder bound to your server domain.
 */
export function createOpenMapShot(options: OpenMapShotClientOptions): OpenMapShotClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const defaultStyle = options.defaultStyle ?? DEFAULT_STYLE;
  const defaultFormat = options.defaultFormat ?? DEFAULT_FORMAT;
  const defaultAttribution = options.defaultAttribution ?? DEFAULT_ATTRIBUTION;
  const defaultMarkerColor =
    options.defaultMarkerColor !== undefined
      ? normalizeMarkerColor('defaultMarkerColor', options.defaultMarkerColor)
      : undefined;
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;

  assertStyle(defaultStyle);
  assertFormat(defaultFormat);
  assertAttribution(defaultAttribution);
  assertIntRange('maxDimension', maxDimension, MIN_DIMENSION, Number.MAX_SAFE_INTEGER);

  const withDefaults = <T extends BaseStaticMapOptions>(callOptions: T) => {
    const hasMarkers = Boolean(callOptions.markers && callOptions.markers.length > 0);
    const markerColor = callOptions.markerColor ?? (hasMarkers ? defaultMarkerColor : undefined);

    return {
      ...callOptions,
      baseUrl,
      maxDimension,
      style: callOptions.style ?? defaultStyle,
      format: callOptions.format ?? defaultFormat,
      attribution: callOptions.attribution ?? defaultAttribution,
      ...(markerColor !== undefined ? { markerColor } : {}),
    };
  };

  return {
    baseUrl,
    centered(position: Position, zoom: number, callOptions: StaticMapOptions = {}): string {
      return centered(position, zoom, withDefaults(callOptions));
    },
    bounded(bounds: Bounds, callOptions: BoundedStaticMapOptions = {}): string {
      return bounded(bounds, withDefaults(callOptions));
    },
    automatic(callOptions: AutomaticStaticMapOptions = {}): string {
      return automatic(withDefaults(callOptions));
    },
  };
}
