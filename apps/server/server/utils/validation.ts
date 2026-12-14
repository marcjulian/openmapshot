import * as z from 'zod';

import {
  DEFAULT_MARKER_COLOR_HEX,
  NAMED_COLORS,
  normalizeColor,
  normalizeColorWithAlpha,
  normalizeFlexibleColor,
  normalizeFlexibleColorWithAlpha,
  type ColorWithOpacity,
} from './colors';
import env, { DEFAULT_MAX_DIMENSION, MIN_DIMENSION } from './env';
import { isValidLucideIcon } from './markers';
import { MAX_PATH_VERTICES, decodePolyline } from './paths';
import type { Padding } from './viewport';

export { DEFAULT_MAX_DIMENSION, MIN_DIMENSION, NAMED_COLORS, normalizeColor };

export const ALLOWED_STYLES = ['liberty', 'bright', 'positron', 'dark', 'fiord'] as const;

export type MapStyle = (typeof ALLOWED_STYLES)[number];

export const ALLOWED_FORMAT_INPUTS = ['png', 'webp', 'jpeg', 'jpg', 'avif'] as const;
export const ALLOWED_FORMATS = ['png', 'webp', 'jpeg', 'avif'] as const;

export type ImageFormatInput = (typeof ALLOWED_FORMAT_INPUTS)[number];
export type ImageFormat = (typeof ALLOWED_FORMATS)[number];

export const ATTRIBUTION_POSITIONS = ['bottomright', 'bottomleft', 'topleft', 'topright'] as const;

export type AttributionPosition = (typeof ATTRIBUTION_POSITIONS)[number];
export type AttributionOption = AttributionPosition | false;

export const MARKER_SIZES = ['xs', 'dot', 'sm', 'md', 'lg'] as const;

export type MarkerSize = (typeof MARKER_SIZES)[number];

export const MARKER_SHAPES = ['pin', 'circle', 'none'] as const;

export type MarkerShape = (typeof MARKER_SHAPES)[number];

export const MARKER_ANCHORS = ['bottom', 'center'] as const;

export type MarkerAnchor = (typeof MARKER_ANCHORS)[number];

export interface ParsedMarker {
  lon: number;
  lat: number;
  color: string;
  fg?: string;
  size: MarkerSize;
  shape: MarkerShape;
  anchor?: MarkerAnchor;
  label?: string;
  icon?: string;
}

export interface ParsedPath {
  coordinates: [number, number][];
  stroke: string;
  strokeOpacity: number;
  width: number;
  fill?: string;
  fillOpacity?: number;
}

export interface ParsedCenterPosition {
  mode: 'center';
  lon: number;
  lat: number;
  zoom: number;
  bearing: number;
  pitch: number;
}

export interface ParsedBoundsPosition {
  mode: 'bbox';
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

export interface ParsedAutoPosition {
  mode: 'auto';
}

export type ParsedPosition = ParsedCenterPosition | ParsedBoundsPosition | ParsedAutoPosition;

export interface ParsedSize {
  width: number;
  height: number;
  ratio: 1 | 2;
  format: ImageFormat;
}

export interface StaticMapQuery {
  latlng: boolean;
  attribution: AttributionOption;
  padding: Padding;
  markerColor: string;
  markers: ParsedMarker[];
  paths: ParsedPath[];
}

export interface ParsedStaticMapPostBody {
  style: MapStyle;
  position: ParsedPosition;
  size: ParsedSize;
  attribution: AttributionOption;
  padding: Padding;
  markerColor: string;
  markers: ParsedMarker[];
  paths: ParsedPath[];
}

export const DEFAULT_PADDING = 40;
export const DEFAULT_MARKER_COLOR = DEFAULT_MARKER_COLOR_HEX;
export const DEFAULT_MARKER_SIZE: MarkerSize = 'md';
export const DEFAULT_MARKER_SHAPE: MarkerShape = 'pin';
export const DEFAULT_WIDTH = 800;
export const DEFAULT_HEIGHT = 600;
export const MAX_MARKERS = 50;
export const MAX_PATHS = 20;
export const MAX_POST_MARKERS = 500;
export const MAX_POST_PATHS = 100;
export const MAX_POST_BODY_BYTES = 1_048_576;
export const DEFAULT_PATH_WIDTH = 3;
export const MIN_PATH_WIDTH = 1;
export const MAX_PATH_WIDTH = 20;

const NUMBER_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)$/;
const INTEGER_PATTERN = /^\d+$/;
const SIZE_PATTERN = /^(\d+)x(\d+)(@2x)?\.([a-z]+)$/i;
const LABEL_PATTERN = /^[a-zA-Z0-9]{1,2}$/;

const MARKER_SIZE_SET = new Set<string>(MARKER_SIZES);
const MARKER_SHAPE_SET = new Set<string>(MARKER_SHAPES);
const MARKER_ANCHOR_SET = new Set<string>(MARKER_ANCHORS);

const styleSchema = z.enum(ALLOWED_STYLES, {
  error: `style must be one of: ${ALLOWED_STYLES.join(', ')}`,
});

const lonSchema = z
  .number()
  .min(-180, 'lon must be between -180 and 180')
  .max(180, 'lon must be between -180 and 180');

const latSchema = z
  .number()
  .min(-85.0511, 'lat must be between -85.0511 and 85.0511')
  .max(85.0511, 'lat must be between -85.0511 and 85.0511');

const centerValuesSchema = z.object({
  lon: lonSchema,
  lat: latSchema,
  zoom: z.number().min(0, 'zoom must be between 0 and 20').max(20, 'zoom must be between 0 and 20'),
  bearing: z
    .number()
    .min(0, 'bearing must be between 0 and 360')
    .max(360, 'bearing must be between 0 and 360'),
  pitch: z
    .number()
    .min(0, 'pitch must be between 0 and 60')
    .max(60, 'pitch must be between 0 and 60'),
});

const boundsValuesSchema = z
  .object({
    minLon: lonSchema,
    minLat: latSchema,
    maxLon: lonSchema,
    maxLat: latSchema,
  })
  .superRefine((val, ctx) => {
    if (val.minLon >= val.maxLon) {
      ctx.addIssue({
        code: 'custom',
        path: ['minLon'],
        message: 'minLon must be less than maxLon',
      });
    }
    if (val.minLat >= val.maxLat) {
      ctx.addIssue({
        code: 'custom',
        path: ['minLat'],
        message: 'minLat must be less than maxLat',
      });
    }
  });

const formatInputSchema = z.enum(ALLOWED_FORMAT_INPUTS, {
  error: `format must be one of: ${ALLOWED_FORMAT_INPUTS.join(', ')}`,
});

function createSizeValuesSchema(maxDimension: number) {
  return z.object({
    width: z
      .number()
      .int()
      .min(MIN_DIMENSION, `width must be between ${MIN_DIMENSION} and ${maxDimension}`)
      .max(maxDimension, `width must be between ${MIN_DIMENSION} and ${maxDimension}`),
    height: z
      .number()
      .int()
      .min(MIN_DIMENSION, `height must be between ${MIN_DIMENSION} and ${maxDimension}`)
      .max(maxDimension, `height must be between ${MIN_DIMENSION} and ${maxDimension}`),
    ratio: z.union([z.literal(1), z.literal(2)]),
    format: formatInputSchema.transform((fmt): ImageFormat => (fmt === 'jpg' ? 'jpeg' : fmt)),
  });
}

function parseNumericParts(
  parts: string[],
  labels: readonly string[],
  ctx: z.RefinementCtx,
  pathPrefix: (string | number)[] = [],
): number[] | null {
  const numericValues: number[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!.trim();
    if (!NUMBER_PATTERN.test(part)) {
      ctx.addIssue({
        code: 'custom',
        path: [...pathPrefix, labels[i]!],
        message: `${labels[i]} must be a valid number`,
      });
      return null;
    }
    const num = Number(part);
    if (!Number.isFinite(num)) {
      ctx.addIssue({
        code: 'custom',
        path: [...pathPrefix, labels[i]!],
        message: `${labels[i]} must be a finite number`,
      });
      return null;
    }
    numericValues.push(num);
  }

  return numericValues;
}

function parseMarkerString(
  raw: string,
  index: number,
  latlng: boolean,
  fallbackColor: string,
  ctx: z.RefinementCtx,
): ParsedMarker | null {
  const pathPrefix: (string | number)[] = ['marker', index];
  const parts = raw.split(',');

  if (parts.length < 2) {
    ctx.addIssue({
      code: 'custom',
      path: pathPrefix,
      message: 'marker must be formatted as {lon},{lat}[,key:value,...]',
    });
    return null;
  }

  const coordLabels = latlng ? (['lat', 'lon'] as const) : (['lon', 'lat'] as const);
  const coords = parseNumericParts(parts.slice(0, 2), coordLabels, ctx, pathPrefix);
  if (!coords) {
    return null;
  }

  const lon = latlng ? coords[1]! : coords[0]!;
  const lat = latlng ? coords[0]! : coords[1]!;

  const lonCheck = lonSchema.safeParse(lon);
  const latCheck = latSchema.safeParse(lat);
  if (!lonCheck.success || !latCheck.success) {
    if (!lonCheck.success) {
      ctx.addIssue({
        code: 'custom',
        path: [...pathPrefix, 'lon'],
        message: lonCheck.error.issues[0]!.message,
      });
    }
    if (!latCheck.success) {
      ctx.addIssue({
        code: 'custom',
        path: [...pathPrefix, 'lat'],
        message: latCheck.error.issues[0]!.message,
      });
    }
    return null;
  }

  let color = fallbackColor;
  let fg: string | undefined;
  let size: MarkerSize = DEFAULT_MARKER_SIZE;
  let shape: MarkerShape = DEFAULT_MARKER_SHAPE;
  let anchor: MarkerAnchor | undefined;
  let label: string | undefined;
  let icon: string | undefined;

  for (let i = 2; i < parts.length; i++) {
    const token = parts[i]!.trim();
    const colonIdx = token.indexOf(':');
    if (colonIdx <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: pathPrefix,
        message: `invalid marker option "${token}" (expected key:value)`,
      });
      return null;
    }

    const key = token.slice(0, colonIdx).trim().toLowerCase();
    const value = token.slice(colonIdx + 1).trim();

    switch (key) {
      case 'color': {
        const normalized = normalizeColor(value);
        if (!normalized) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'color'],
            message: `invalid marker color "${value}" (use 6-char hex without # or one of: ${Object.keys(NAMED_COLORS).join(', ')})`,
          });
          return null;
        }
        color = normalized;
        break;
      }
      case 'fg': {
        const normalized = normalizeColor(value);
        if (!normalized) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'fg'],
            message: `invalid marker fg "${value}" (use 6-char hex without # or one of: ${Object.keys(NAMED_COLORS).join(', ')})`,
          });
          return null;
        }
        fg = normalized;
        break;
      }
      case 'size': {
        const lower = value.toLowerCase();
        if (!MARKER_SIZE_SET.has(lower)) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'size'],
            message: `marker size must be one of: ${MARKER_SIZES.join(', ')}`,
          });
          return null;
        }
        size = lower as MarkerSize;
        break;
      }
      case 'shape': {
        const lower = value.toLowerCase();
        if (!MARKER_SHAPE_SET.has(lower)) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'shape'],
            message: `marker shape must be one of: ${MARKER_SHAPES.join(', ')}`,
          });
          return null;
        }
        shape = lower as MarkerShape;
        break;
      }
      case 'anchor': {
        const lower = value.toLowerCase();
        if (!MARKER_ANCHOR_SET.has(lower)) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'anchor'],
            message: `marker anchor must be one of: ${MARKER_ANCHORS.join(', ')}`,
          });
          return null;
        }
        anchor = lower as MarkerAnchor;
        break;
      }
      case 'label': {
        if (!LABEL_PATTERN.test(value)) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'label'],
            message: 'marker label must be 1 to 2 alphanumeric characters',
          });
          return null;
        }
        label = value;
        break;
      }
      case 'icon': {
        const iconName = value.toLowerCase();
        if (!isValidLucideIcon(iconName)) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'icon'],
            message: `unknown Lucide icon "${value}"`,
          });
          return null;
        }
        icon = iconName;
        break;
      }
      default: {
        ctx.addIssue({
          code: 'custom',
          path: pathPrefix,
          message: `unknown marker option "${key}" (allowed: color, fg, size, shape, anchor, label, icon)`,
        });
        return null;
      }
    }
  }

  if (label && icon) {
    ctx.addIssue({
      code: 'custom',
      path: pathPrefix,
      message: 'marker cannot specify both "label" and "icon"',
    });
    return null;
  }

  const isDot = size === 'xs' || size === 'dot';
  if (shape === 'none') {
    if (isDot) {
      ctx.addIssue({
        code: 'custom',
        path: [...pathPrefix, 'shape'],
        message: 'marker with shape "none" cannot use size "xs" or "dot"',
      });
      return null;
    }
    if (!label && !icon) {
      ctx.addIssue({
        code: 'custom',
        path: [...pathPrefix, 'shape'],
        message: 'marker with shape "none" requires either "icon" or "label"',
      });
      return null;
    }
  }

  return {
    lon,
    lat,
    color,
    ...(!isDot && fg ? { fg } : {}),
    size,
    shape,
    ...(anchor ? { anchor } : {}),
    ...(!isDot && label ? { label } : {}),
    ...(!isDot && icon ? { icon } : {}),
  };
}

function parsePathOptions(
  optionTokens: string[],
  fallbackStroke: ColorWithOpacity,
  pathPrefix: (string | number)[],
  ctx: z.RefinementCtx,
): {
  stroke: string;
  strokeOpacity: number;
  width: number;
  fill?: string;
  fillOpacity?: number;
} | null {
  let stroke = fallbackStroke.color;
  let strokeOpacity = fallbackStroke.opacity;
  let width = DEFAULT_PATH_WIDTH;
  let fill: string | undefined;
  let fillOpacity: number | undefined;

  for (const rawToken of optionTokens) {
    const token = rawToken.trim();
    const colonIdx = token.indexOf(':');
    if (colonIdx <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: pathPrefix,
        message: `invalid path option "${token}" (expected key:value)`,
      });
      return null;
    }

    const key = token.slice(0, colonIdx).trim().toLowerCase();
    const value = token.slice(colonIdx + 1).trim();

    switch (key) {
      case 'stroke': {
        const parsed = normalizeColorWithAlpha(value);
        if (!parsed) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'stroke'],
            message: `invalid path stroke "${value}" (use 6/8-char hex without # or one of: ${Object.keys(NAMED_COLORS).join(', ')})`,
          });
          return null;
        }
        stroke = parsed.color;
        strokeOpacity = parsed.opacity;
        break;
      }
      case 'fill': {
        const parsed = normalizeColorWithAlpha(value);
        if (!parsed) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'fill'],
            message: `invalid path fill "${value}" (use 6/8-char hex without # or one of: ${Object.keys(NAMED_COLORS).join(', ')})`,
          });
          return null;
        }
        fill = parsed.color;
        fillOpacity = parsed.opacity;
        break;
      }
      case 'width': {
        if (!NUMBER_PATTERN.test(value)) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'width'],
            message: `path width must be a number between ${MIN_PATH_WIDTH} and ${MAX_PATH_WIDTH}`,
          });
          return null;
        }
        const num = Number(value);
        if (!Number.isFinite(num) || num < MIN_PATH_WIDTH || num > MAX_PATH_WIDTH) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'width'],
            message: `path width must be between ${MIN_PATH_WIDTH} and ${MAX_PATH_WIDTH}`,
          });
          return null;
        }
        width = num;
        break;
      }
      default: {
        ctx.addIssue({
          code: 'custom',
          path: pathPrefix,
          message: `unknown path option "${key}" (allowed: stroke, width, fill)`,
        });
        return null;
      }
    }
  }

  return {
    stroke,
    strokeOpacity,
    width,
    ...(fill !== undefined ? { fill, fillOpacity } : {}),
  };
}

function parsePathString(
  raw: string,
  index: number,
  latlng: boolean,
  fallbackStroke: ColorWithOpacity,
  ctx: z.RefinementCtx,
): ParsedPath | null {
  const pathPrefix: (string | number)[] = ['path', index];

  if (!raw.trim()) {
    ctx.addIssue({
      code: 'custom',
      path: pathPrefix,
      message: 'path must not be empty',
    });
    return null;
  }

  // Handle Google Encoded Polyline before splitting on '|' because ASCII 124 ('|')
  // is a valid character inside encoded polylines.
  let encodedPolyline: string | null = null;
  let optionTokens: string[] = [];
  let coordTokens: string[] = [];

  if (raw.startsWith('enc:')) {
    encodedPolyline = raw.slice(4);
  } else {
    const encMarkerIndex = raw.indexOf('|enc:');
    if (encMarkerIndex !== -1) {
      optionTokens = raw.slice(0, encMarkerIndex).split('|');
      encodedPolyline = raw.slice(encMarkerIndex + 5);
    } else {
      const segments = raw.split('|');
      let coordStart = 0;
      while (coordStart < segments.length && segments[coordStart]!.includes(':')) {
        coordStart++;
      }
      optionTokens = segments.slice(0, coordStart);
      coordTokens = segments.slice(coordStart);
    }
  }

  const styleOptions = parsePathOptions(optionTokens, fallbackStroke, pathPrefix, ctx);
  if (!styleOptions) {
    return null;
  }

  let coordinates: [number, number][];

  if (encodedPolyline !== null) {
    try {
      coordinates = decodePolyline(encodedPolyline, MAX_PATH_VERTICES);
    } catch (error) {
      ctx.addIssue({
        code: 'custom',
        path: pathPrefix,
        message: error instanceof Error ? error.message : 'invalid encoded polyline',
      });
      return null;
    }
  } else {
    if (coordTokens.length > MAX_PATH_VERTICES) {
      ctx.addIssue({
        code: 'custom',
        path: pathPrefix,
        message: `path exceeds maximum of ${MAX_PATH_VERTICES} vertices`,
      });
      return null;
    }

    coordinates = [];
    const coordLabels = latlng ? (['lat', 'lon'] as const) : (['lon', 'lat'] as const);

    for (let i = 0; i < coordTokens.length; i++) {
      const token = coordTokens[i]!.trim();
      const parts = token.split(',');
      if (parts.length !== 2) {
        ctx.addIssue({
          code: 'custom',
          path: [...pathPrefix, 'coordinates', i],
          message: 'path coordinate must be formatted as {lon},{lat}',
        });
        return null;
      }

      const parsedNums = parseNumericParts(parts, coordLabels, ctx, [
        ...pathPrefix,
        'coordinates',
        i,
      ]);
      if (!parsedNums) {
        return null;
      }

      const lon = latlng ? parsedNums[1]! : parsedNums[0]!;
      const lat = latlng ? parsedNums[0]! : parsedNums[1]!;

      const lonCheck = lonSchema.safeParse(lon);
      const latCheck = latSchema.safeParse(lat);
      if (!lonCheck.success || !latCheck.success) {
        if (!lonCheck.success) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'coordinates', i, 'lon'],
            message: lonCheck.error.issues[0]!.message,
          });
        }
        if (!latCheck.success) {
          ctx.addIssue({
            code: 'custom',
            path: [...pathPrefix, 'coordinates', i, 'lat'],
            message: latCheck.error.issues[0]!.message,
          });
        }
        return null;
      }

      coordinates.push([lon, lat]);
    }
  }

  if (coordinates.length < 2) {
    ctx.addIssue({
      code: 'custom',
      path: pathPrefix,
      message: 'path must contain at least 2 coordinate points',
    });
    return null;
  }

  return {
    coordinates,
    ...styleOptions,
  };
}

function createPositionParamSchema(latlng: boolean) {
  return z.string().transform((raw, ctx): ParsedPosition => {
    if (raw === 'auto') {
      return { mode: 'auto' };
    }

    const parts = raw.split(',');

    if (parts.length === 4) {
      const labels = latlng
        ? (['minLat', 'minLon', 'maxLat', 'maxLon'] as const)
        : (['minLon', 'minLat', 'maxLon', 'maxLat'] as const);
      const values = parseNumericParts(parts, labels, ctx);
      if (!values) {
        return z.NEVER;
      }

      const parsed = boundsValuesSchema.safeParse(
        latlng
          ? { minLat: values[0], minLon: values[1], maxLat: values[2], maxLon: values[3] }
          : { minLon: values[0], minLat: values[1], maxLon: values[2], maxLat: values[3] },
      );

      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            code: 'custom',
            path: issue.path,
            message: issue.message,
          });
        }
        return z.NEVER;
      }

      return { mode: 'bbox', ...parsed.data };
    }

    if (parts.length === 3 || parts.length === 5) {
      const labels = latlng
        ? (['lat', 'lon', 'zoom', 'bearing', 'pitch'] as const)
        : (['lon', 'lat', 'zoom', 'bearing', 'pitch'] as const);
      const values = parseNumericParts(parts, labels, ctx);
      if (!values) {
        return z.NEVER;
      }

      const lon = latlng ? values[1] : values[0];
      const lat = latlng ? values[0] : values[1];

      const parsed = centerValuesSchema.safeParse({
        lon,
        lat,
        zoom: values[2],
        bearing: values[3] ?? 0,
        pitch: values[4] ?? 0,
      });

      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            code: 'custom',
            path: issue.path,
            message: issue.message,
          });
        }
        return z.NEVER;
      }

      return { mode: 'center', ...parsed.data };
    }

    ctx.addIssue({
      code: 'custom',
      message:
        'position must be "auto", "{lon},{lat},{zoom}[,{bearing},{pitch}]", or "{minLon},{minLat},{maxLon},{maxLat}"',
    });
    return z.NEVER;
  });
}

function createSizeParamSchema(maxDimension: number) {
  const sizeValuesSchema = createSizeValuesSchema(maxDimension);

  return z.string().transform((raw, ctx): ParsedSize => {
    const match = SIZE_PATTERN.exec(raw);
    if (!match) {
      ctx.addIssue({
        code: 'custom',
        message:
          'size must be formatted as {width}x{height}[@2x].{format} (e.g. 800x600.png or 600x400@2x.webp)',
      });
      return z.NEVER;
    }

    const parsed = sizeValuesSchema.safeParse({
      width: Number(match[1]),
      height: Number(match[2]),
      ratio: match[3] ? 2 : 1,
      format: match[4]!.toLowerCase(),
    });

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: 'custom',
          path: issue.path,
          message: issue.message,
        });
      }
      return z.NEVER;
    }

    return parsed.data;
  });
}

const latlngQuerySchema = z
  .enum(['true', 'false'], {
    error: 'latlng must be "true" or "false"',
  })
  .default('false')
  .transform((value) => value === 'true');

const attributionQuerySchema = z
  .enum([...ATTRIBUTION_POSITIONS, 'false'], {
    error: `attribution must be one of: ${[...ATTRIBUTION_POSITIONS, 'false'].join(', ')}`,
  })
  .default('bottomright')
  .transform((value): AttributionOption => (value === 'false' ? false : value));

const paddingQuerySchema = z
  .string()
  .optional()
  .transform((raw, ctx): Padding => {
    if (raw === undefined || raw === '') {
      return {
        top: DEFAULT_PADDING,
        right: DEFAULT_PADDING,
        bottom: DEFAULT_PADDING,
        left: DEFAULT_PADDING,
      };
    }

    const parts = raw.split(',');
    if (parts.length !== 1 && parts.length !== 4) {
      ctx.addIssue({
        code: 'custom',
        message: 'padding must be a single non-negative integer or "top,right,bottom,left"',
      });
      return z.NEVER;
    }

    const values: number[] = [];
    for (const part of parts) {
      const trimmed = part.trim();
      if (!INTEGER_PATTERN.test(trimmed)) {
        ctx.addIssue({
          code: 'custom',
          message: 'padding values must be non-negative integers',
        });
        return z.NEVER;
      }
      const num = Number(trimmed);
      if (!Number.isSafeInteger(num)) {
        ctx.addIssue({
          code: 'custom',
          message: 'padding values must be safe non-negative integers',
        });
        return z.NEVER;
      }
      values.push(num);
    }

    if (values.length === 1) {
      const all = values[0]!;
      return { top: all, right: all, bottom: all, left: all };
    }

    return {
      top: values[0]!,
      right: values[1]!,
      bottom: values[2]!,
      left: values[3]!,
    };
  });

const repeatableStringQuerySchema = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((val): string[] => {
    if (val === undefined) {
      return [];
    }
    return Array.isArray(val) ? val : [val];
  });

function createMarkerColorQuerySchema(defaultMarkerColor: string) {
  return z
    .string()
    .optional()
    .transform((raw, ctx): string => {
      if (raw === undefined || raw === '') {
        return defaultMarkerColor;
      }
      const normalized = normalizeColor(raw);
      if (!normalized) {
        ctx.addIssue({
          code: 'custom',
          message: `invalid marker_color "${raw}" (use 6-char hex without # or one of: ${Object.keys(NAMED_COLORS).join(', ')})`,
        });
        return z.NEVER;
      }
      return normalized;
    });
}

export function createStaticMapQuerySchema(options?: {
  defaultMarkerColor?: string;
  defaultPathColor?: ColorWithOpacity;
}) {
  const defaultMarkerColor = options?.defaultMarkerColor ?? env.DEFAULT_MARKER_COLOR;
  const defaultPathColor = options?.defaultPathColor ?? env.DEFAULT_PATH_COLOR;

  return z
    .object({
      latlng: latlngQuerySchema,
      attribution: attributionQuerySchema,
      padding: paddingQuerySchema,
      marker_color: createMarkerColorQuerySchema(defaultMarkerColor),
      marker: repeatableStringQuerySchema,
      path: repeatableStringQuerySchema,
    })
    .transform((data, ctx): StaticMapQuery => {
      let hasError = false;

      if (data.marker.length > MAX_MARKERS) {
        ctx.addIssue({
          code: 'custom',
          path: ['marker'],
          message: `at most ${MAX_MARKERS} markers are allowed per request`,
        });
        hasError = true;
      }

      if (data.path.length > MAX_PATHS) {
        ctx.addIssue({
          code: 'custom',
          path: ['path'],
          message: `at most ${MAX_PATHS} paths are allowed per request`,
        });
        hasError = true;
      }

      const markers: ParsedMarker[] = [];
      for (let i = 0; i < data.marker.length && i < MAX_MARKERS; i++) {
        const parsed = parseMarkerString(data.marker[i]!, i, data.latlng, data.marker_color, ctx);
        if (parsed) {
          markers.push(parsed);
        } else {
          hasError = true;
        }
      }

      const paths: ParsedPath[] = [];
      for (let i = 0; i < data.path.length && i < MAX_PATHS; i++) {
        const parsed = parsePathString(data.path[i]!, i, data.latlng, defaultPathColor, ctx);
        if (parsed) {
          paths.push(parsed);
        } else {
          hasError = true;
        }
      }

      if (hasError) {
        return z.NEVER;
      }

      return {
        latlng: data.latlng,
        attribution: data.attribution,
        padding: data.padding,
        markerColor: data.marker_color,
        markers,
        paths,
      };
    });
}

export const staticMapQuerySchema = createStaticMapQuerySchema();

const postPositionSchema = z.union([
  z.literal('auto').transform((): ParsedAutoPosition => ({ mode: 'auto' })),
  z
    .object({
      lon: lonSchema,
      lat: latSchema,
      zoom: z
        .number()
        .min(0, 'zoom must be between 0 and 20')
        .max(20, 'zoom must be between 0 and 20'),
      bearing: z
        .number()
        .min(0, 'bearing must be between 0 and 360')
        .max(360, 'bearing must be between 0 and 360')
        .default(0),
      pitch: z
        .number()
        .min(0, 'pitch must be between 0 and 60')
        .max(60, 'pitch must be between 0 and 60')
        .default(0),
    })
    .transform((val): ParsedCenterPosition => ({ mode: 'center', ...val })),
  boundsValuesSchema.transform((val): ParsedBoundsPosition => ({ mode: 'bbox', ...val })),
  z
    .tuple([lonSchema, latSchema, lonSchema, latSchema])
    .transform((tuple, ctx): ParsedBoundsPosition => {
      const parsed = boundsValuesSchema.safeParse({
        minLon: tuple[0],
        minLat: tuple[1],
        maxLon: tuple[2],
        maxLat: tuple[3],
      });
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            code: 'custom',
            path: issue.path,
            message: issue.message,
          });
        }
        return z.NEVER;
      }
      return { mode: 'bbox', ...parsed.data };
    }),
]);

const nonNegativeIntSchema = z
  .number()
  .int('padding values must be integers')
  .min(0, 'padding values must be non-negative');

const postPaddingSchema = z
  .union([
    nonNegativeIntSchema,
    z.tuple([
      nonNegativeIntSchema,
      nonNegativeIntSchema,
      nonNegativeIntSchema,
      nonNegativeIntSchema,
    ]),
  ])
  .default(DEFAULT_PADDING)
  .transform((val): Padding => {
    if (typeof val === 'number') {
      return { top: val, right: val, bottom: val, left: val };
    }
    return { top: val[0], right: val[1], bottom: val[2], left: val[3] };
  });

const postAttributionSchema = z
  .union([z.enum(ATTRIBUTION_POSITIONS), z.literal(false)])
  .default('bottomright');

const postMarkerInputSchema = z.object({
  lon: lonSchema,
  lat: latSchema,
  color: z.string().optional(),
  fg: z.string().optional(),
  size: z
    .enum(MARKER_SIZES, { error: `marker size must be one of: ${MARKER_SIZES.join(', ')}` })
    .default(DEFAULT_MARKER_SIZE),
  shape: z
    .enum(MARKER_SHAPES, { error: `marker shape must be one of: ${MARKER_SHAPES.join(', ')}` })
    .default(DEFAULT_MARKER_SHAPE),
  anchor: z
    .enum(MARKER_ANCHORS, { error: `marker anchor must be one of: ${MARKER_ANCHORS.join(', ')}` })
    .optional(),
  label: z.string().optional(),
  icon: z.string().optional(),
});

const postPathInputSchema = z.object({
  coordinates: z
    .array(z.tuple([lonSchema, latSchema]))
    .min(2, 'path must contain at least 2 coordinates')
    .max(MAX_PATH_VERTICES, `path exceeds maximum of ${MAX_PATH_VERTICES} vertices`)
    .optional(),
  encoded: z.string().min(1, 'encoded polyline must not be empty').optional(),
  stroke: z.string().optional(),
  width: z
    .number()
    .min(MIN_PATH_WIDTH, `path width must be between ${MIN_PATH_WIDTH} and ${MAX_PATH_WIDTH}`)
    .max(MAX_PATH_WIDTH, `path width must be between ${MIN_PATH_WIDTH} and ${MAX_PATH_WIDTH}`)
    .default(DEFAULT_PATH_WIDTH),
  fill: z.string().optional(),
});

export function createStaticMapPostBodySchema(options?: {
  maxDimension?: number;
  defaultMarkerColor?: string;
  defaultPathColor?: ColorWithOpacity;
}) {
  const maxDimension = options?.maxDimension ?? env.MAX_DIMENSION;
  const defaultMarkerColor = options?.defaultMarkerColor ?? env.DEFAULT_MARKER_COLOR;
  const defaultPathColor = options?.defaultPathColor ?? env.DEFAULT_PATH_COLOR;
  const sizeValuesSchema = createSizeValuesSchema(maxDimension);

  return z
    .object({
      style: styleSchema.default('liberty'),
      position: postPositionSchema,
      width: z
        .number()
        .int()
        .min(MIN_DIMENSION, `width must be between ${MIN_DIMENSION} and ${maxDimension}`)
        .max(maxDimension, `width must be between ${MIN_DIMENSION} and ${maxDimension}`)
        .default(DEFAULT_WIDTH),
      height: z
        .number()
        .int()
        .min(MIN_DIMENSION, `height must be between ${MIN_DIMENSION} and ${maxDimension}`)
        .max(maxDimension, `height must be between ${MIN_DIMENSION} and ${maxDimension}`)
        .default(DEFAULT_HEIGHT),
      ratio: z.union([z.literal(1), z.literal(2)]).default(1),
      format: formatInputSchema.default('png'),
      attribution: postAttributionSchema,
      padding: postPaddingSchema,
      markerColor: z.string().optional(),
      markers: z
        .array(postMarkerInputSchema)
        .max(MAX_POST_MARKERS, `at most ${MAX_POST_MARKERS} markers are allowed per request`)
        .default([]),
      paths: z
        .array(postPathInputSchema)
        .max(MAX_POST_PATHS, `at most ${MAX_POST_PATHS} paths are allowed per request`)
        .default([]),
    })
    .transform((data, ctx): ParsedStaticMapPostBody => {
      let hasError = false;

      let resolvedMarkerColor = defaultMarkerColor;
      if (data.markerColor !== undefined) {
        const normalized = normalizeFlexibleColor(data.markerColor);
        if (!normalized) {
          ctx.addIssue({
            code: 'custom',
            path: ['markerColor'],
            message: `invalid markerColor "${data.markerColor}" (use hex color or one of: ${Object.keys(NAMED_COLORS).join(', ')})`,
          });
          hasError = true;
        } else {
          resolvedMarkerColor = normalized;
        }
      }

      const parsedSize = sizeValuesSchema.safeParse({
        width: data.width,
        height: data.height,
        ratio: data.ratio,
        format: data.format,
      });
      if (!parsedSize.success) {
        for (const issue of parsedSize.error.issues) {
          ctx.addIssue({
            code: 'custom',
            path: issue.path,
            message: issue.message,
          });
        }
        hasError = true;
      }

      const markers: ParsedMarker[] = [];
      for (let i = 0; i < data.markers.length; i++) {
        const m = data.markers[i]!;
        const prefix: (string | number)[] = ['markers', i];

        let color = resolvedMarkerColor;
        if (m.color !== undefined) {
          const normalized = normalizeFlexibleColor(m.color);
          if (!normalized) {
            ctx.addIssue({
              code: 'custom',
              path: [...prefix, 'color'],
              message: `invalid marker color "${m.color}" (use hex color or one of: ${Object.keys(NAMED_COLORS).join(', ')})`,
            });
            hasError = true;
            continue;
          }
          color = normalized;
        }

        let fg: string | undefined;
        if (m.fg !== undefined) {
          const normalized = normalizeFlexibleColor(m.fg);
          if (!normalized) {
            ctx.addIssue({
              code: 'custom',
              path: [...prefix, 'fg'],
              message: `invalid marker fg "${m.fg}" (use hex color or one of: ${Object.keys(NAMED_COLORS).join(', ')})`,
            });
            hasError = true;
            continue;
          }
          fg = normalized;
        }

        if (m.label !== undefined && m.icon !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: prefix,
            message: 'marker cannot specify both "label" and "icon"',
          });
          hasError = true;
          continue;
        }

        if (m.label !== undefined && !LABEL_PATTERN.test(m.label)) {
          ctx.addIssue({
            code: 'custom',
            path: [...prefix, 'label'],
            message: 'marker label must be 1 to 2 alphanumeric characters',
          });
          hasError = true;
          continue;
        }

        let icon: string | undefined;
        if (m.icon !== undefined) {
          const iconName = m.icon.trim().toLowerCase();
          if (!isValidLucideIcon(iconName)) {
            ctx.addIssue({
              code: 'custom',
              path: [...prefix, 'icon'],
              message: `unknown Lucide icon "${m.icon}"`,
            });
            hasError = true;
            continue;
          }
          icon = iconName;
        }

        const isDot = m.size === 'xs' || m.size === 'dot';
        if (m.shape === 'none') {
          if (isDot) {
            ctx.addIssue({
              code: 'custom',
              path: [...prefix, 'shape'],
              message: 'marker with shape "none" cannot use size "xs" or "dot"',
            });
            hasError = true;
            continue;
          }
          if (!m.label && !icon) {
            ctx.addIssue({
              code: 'custom',
              path: [...prefix, 'shape'],
              message: 'marker with shape "none" requires either "icon" or "label"',
            });
            hasError = true;
            continue;
          }
        }

        markers.push({
          lon: m.lon,
          lat: m.lat,
          color,
          ...(!isDot && fg ? { fg } : {}),
          size: m.size,
          shape: m.shape,
          ...(m.anchor ? { anchor: m.anchor } : {}),
          ...(!isDot && m.label ? { label: m.label } : {}),
          ...(!isDot && icon ? { icon } : {}),
        });
      }

      const paths: ParsedPath[] = [];
      for (let i = 0; i < data.paths.length; i++) {
        const p = data.paths[i]!;
        const prefix: (string | number)[] = ['paths', i];
        const hasCoords = p.coordinates !== undefined;
        const hasEncoded = p.encoded !== undefined;

        if (hasCoords === hasEncoded) {
          ctx.addIssue({
            code: 'custom',
            path: prefix,
            message: 'path must specify either "coordinates" or "encoded" (not both)',
          });
          hasError = true;
          continue;
        }

        let stroke = defaultPathColor.color;
        let strokeOpacity = defaultPathColor.opacity;
        if (p.stroke !== undefined) {
          const parsed = normalizeFlexibleColorWithAlpha(p.stroke);
          if (!parsed) {
            ctx.addIssue({
              code: 'custom',
              path: [...prefix, 'stroke'],
              message: `invalid path stroke "${p.stroke}" (use hex color or one of: ${Object.keys(NAMED_COLORS).join(', ')})`,
            });
            hasError = true;
            continue;
          }
          stroke = parsed.color;
          strokeOpacity = parsed.opacity;
        }

        let fill: string | undefined;
        let fillOpacity: number | undefined;
        if (p.fill !== undefined) {
          const parsed = normalizeFlexibleColorWithAlpha(p.fill);
          if (!parsed) {
            ctx.addIssue({
              code: 'custom',
              path: [...prefix, 'fill'],
              message: `invalid path fill "${p.fill}" (use hex color or one of: ${Object.keys(NAMED_COLORS).join(', ')})`,
            });
            hasError = true;
            continue;
          }
          fill = parsed.color;
          fillOpacity = parsed.opacity;
        }

        let coordinates: [number, number][];
        if (p.encoded !== undefined) {
          try {
            coordinates = decodePolyline(p.encoded, MAX_PATH_VERTICES);
          } catch (error) {
            ctx.addIssue({
              code: 'custom',
              path: [...prefix, 'encoded'],
              message: error instanceof Error ? error.message : 'invalid encoded polyline',
            });
            hasError = true;
            continue;
          }
          if (coordinates.length < 2) {
            ctx.addIssue({
              code: 'custom',
              path: [...prefix, 'encoded'],
              message: 'encoded polyline must contain at least 2 points',
            });
            hasError = true;
            continue;
          }
        } else {
          coordinates = p.coordinates!;
        }

        paths.push({
          coordinates,
          stroke,
          strokeOpacity,
          width: p.width,
          ...(fill !== undefined ? { fill, fillOpacity } : {}),
        });
      }

      if (hasError || !parsedSize.success) {
        return z.NEVER;
      }

      return {
        style: data.style,
        position: data.position,
        size: parsedSize.data,
        attribution: data.attribution,
        padding: data.padding,
        markerColor: resolvedMarkerColor,
        markers,
        paths,
      };
    });
}

export const staticMapPostBodySchema = createStaticMapPostBodySchema();

export function createStaticMapParamsSchema(options?: { latlng?: boolean; maxDimension?: number }) {
  const latlng = options?.latlng ?? false;
  const maxDimension = options?.maxDimension ?? env.MAX_DIMENSION;

  return z.object({
    style: styleSchema,
    position: createPositionParamSchema(latlng),
    size: createSizeParamSchema(maxDimension),
  });
}

export const staticMapParamsSchema = createStaticMapParamsSchema();

export type StaticMapParams = z.output<typeof staticMapParamsSchema>;
