import * as z from 'zod';

export const ALLOWED_STYLES = ['liberty', 'bright', 'positron', 'dark', 'fiord'] as const;

export type MapStyle = (typeof ALLOWED_STYLES)[number];

export const ALLOWED_FORMATS = ['png', 'webp', 'jpeg', 'avif'] as const;

export type ImageFormat = (typeof ALLOWED_FORMATS)[number];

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

const NUMBER_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)$/;
const SIZE_PATTERN = /^(\d+)x(\d+)(@2x)?\.([a-z]+)$/i;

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

const sizeValuesSchema = z.object({
  width: z
    .number()
    .int()
    .min(64, 'width must be between 64 and 1280')
    .max(1280, 'width must be between 64 and 1280'),
  height: z
    .number()
    .int()
    .min(64, 'height must be between 64 and 1280')
    .max(1280, 'height must be between 64 and 1280'),
  ratio: z.union([z.literal(1), z.literal(2)]),
  format: z.enum(ALLOWED_FORMATS, {
    error: `format must be one of: ${ALLOWED_FORMATS.join(', ')}`,
  }),
});

const positionParamSchema = z.string().transform((raw, ctx): ParsedPosition => {
  const parts = raw.split(',');
  if (parts.length < 3 || parts.length > 5) {
    ctx.addIssue({
      code: 'custom',
      message: 'position must be formatted as {lon},{lat},{zoom} with optional ,{bearing},{pitch}',
    });
    return z.NEVER;
  }

  const labels = ['lon', 'lat', 'zoom', 'bearing', 'pitch'] as const;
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

  const parsed = positionValuesSchema.safeParse({
    lon: numericValues[0],
    lat: numericValues[1],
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

const sizeParamSchema = z.string().transform((raw, ctx): ParsedSize => {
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

export const staticMapParamsSchema = z.object({
  style: styleSchema,
  position: positionParamSchema,
  size: sizeParamSchema,
});

export type StaticMapParams = z.output<typeof staticMapParamsSchema>;
