import * as z from 'zod';

export const ALLOWED_STYLES = ['liberty', 'bright', 'positron', 'dark', 'fiord'] as const;

export type MapStyle = (typeof ALLOWED_STYLES)[number];

export const ALLOWED_FORMAT_INPUTS = ['png', 'webp', 'jpeg', 'jpg', 'avif'] as const;
export const ALLOWED_FORMATS = ['png', 'webp', 'jpeg', 'avif'] as const;

export type ImageFormatInput = (typeof ALLOWED_FORMAT_INPUTS)[number];
export type ImageFormat = (typeof ALLOWED_FORMATS)[number];

export const ATTRIBUTION_POSITIONS = ['bottomright', 'bottomleft', 'topleft', 'topright'] as const;

export type AttributionPosition = (typeof ATTRIBUTION_POSITIONS)[number];
export type AttributionOption = AttributionPosition | false;

export interface ParsedPosition {
  lon: number;
  lat: number;
  zoom: number;
  bearing: number;
  pitch: number;
}

export interface ParsedSize {
  width: number;
  height: number;
  ratio: 1 | 2;
  format: ImageFormat;
}

export interface StaticMapQuery {
  latlng: boolean;
  attribution: AttributionOption;
}

export const MIN_DIMENSION = 64;
export const DEFAULT_MAX_DIMENSION = 2048;

const NUMBER_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)$/;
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

const positionValuesSchema = z.object({
  lon: z
    .number()
    .min(-180, 'lon must be between -180 and 180')
    .max(180, 'lon must be between -180 and 180'),
  lat: z
    .number()
    .min(-85.0511, 'lat must be between -85.0511 and 85.0511')
    .max(85.0511, 'lat must be between -85.0511 and 85.0511'),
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

function createPositionParamSchema(latlng: boolean) {
  return z.string().transform((raw, ctx): ParsedPosition => {
    const parts = raw.split(',');
    if (parts.length < 3 || parts.length > 5) {
      ctx.addIssue({
        code: 'custom',
        message:
          'position must be formatted as {lon},{lat},{zoom} with optional ,{bearing},{pitch}',
      });
      return z.NEVER;
    }

    const labels = latlng
      ? (['lat', 'lon', 'zoom', 'bearing', 'pitch'] as const)
      : (['lon', 'lat', 'zoom', 'bearing', 'pitch'] as const);
    const numericValues: number[] = [];

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!.trim();
      if (!NUMBER_PATTERN.test(part)) {
        ctx.addIssue({
          code: 'custom',
          path: [labels[i]!],
          message: `${labels[i]} must be a valid number`,
        });
        return z.NEVER;
      }
      const num = Number(part);
      if (!Number.isFinite(num)) {
        ctx.addIssue({
          code: 'custom',
          path: [labels[i]!],
          message: `${labels[i]} must be a finite number`,
        });
        return z.NEVER;
      }
      numericValues.push(num);
    }

    const lon = latlng ? numericValues[1] : numericValues[0];
    const lat = latlng ? numericValues[0] : numericValues[1];

    const parsed = positionValuesSchema.safeParse({
      lon,
      lat,
      zoom: numericValues[2],
      bearing: numericValues[3] ?? 0,
      pitch: numericValues[4] ?? 0,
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

export const staticMapQuerySchema = z.object({
  latlng: latlngQuerySchema,
  attribution: attributionQuerySchema,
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
