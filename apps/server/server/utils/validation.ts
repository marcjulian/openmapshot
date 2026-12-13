import * as z from 'zod';
import type { Padding } from './viewport';

export const ALLOWED_STYLES = ['liberty', 'bright', 'positron', 'dark', 'fiord'] as const;

export type MapStyle = (typeof ALLOWED_STYLES)[number];

export const ALLOWED_FORMAT_INPUTS = ['png', 'webp', 'jpeg', 'jpg', 'avif'] as const;
export const ALLOWED_FORMATS = ['png', 'webp', 'jpeg', 'avif'] as const;

export type ImageFormatInput = (typeof ALLOWED_FORMAT_INPUTS)[number];
export type ImageFormat = (typeof ALLOWED_FORMATS)[number];

export const ATTRIBUTION_POSITIONS = ['bottomright', 'bottomleft', 'topleft', 'topright'] as const;

export type AttributionPosition = (typeof ATTRIBUTION_POSITIONS)[number];
export type AttributionOption = AttributionPosition | false;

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
}

export const MIN_DIMENSION = 64;
export const DEFAULT_MAX_DIMENSION = 2048;
export const DEFAULT_PADDING = 40;

const NUMBER_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)$/;
const INTEGER_PATTERN = /^\d+$/;
const SIZE_PATTERN = /^(\d+)x(\d+)(@2x)?\.([a-z]+)$/i;

export function getMaxDimension(): number {
  const raw = process.env.MAX_DIMENSION?.trim();
  if (!raw) {
    return DEFAULT_MAX_DIMENSION;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < MIN_DIMENSION) {
    return DEFAULT_MAX_DIMENSION;
  }
  return parsed;
}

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
): number[] | null {
  const numericValues: number[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!.trim();
    if (!NUMBER_PATTERN.test(part)) {
      ctx.addIssue({
        code: 'custom',
        path: [labels[i]!],
        message: `${labels[i]} must be a valid number`,
      });
      return null;
    }
    const num = Number(part);
    if (!Number.isFinite(num)) {
      ctx.addIssue({
        code: 'custom',
        path: [labels[i]!],
        message: `${labels[i]} must be a finite number`,
      });
      return null;
    }
    numericValues.push(num);
  }

  return numericValues;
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

export const staticMapQuerySchema = z.object({
  latlng: latlngQuerySchema,
  attribution: attributionQuerySchema,
  padding: paddingQuerySchema,
});

export function createStaticMapParamsSchema(options?: { latlng?: boolean; maxDimension?: number }) {
  const latlng = options?.latlng ?? false;
  const maxDimension = options?.maxDimension ?? getMaxDimension();

  return z.object({
    style: styleSchema,
    position: createPositionParamSchema(latlng),
    size: createSizeParamSchema(maxDimension),
  });
}

export const staticMapParamsSchema = createStaticMapParamsSchema();

export type StaticMapParams = z.output<typeof staticMapParamsSchema>;
