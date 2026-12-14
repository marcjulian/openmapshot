import * as z from 'zod';

import {
  DEFAULT_MARKER_COLOR_HEX,
  DEFAULT_PATH_STROKE_HEX,
  NAMED_COLORS,
  normalizeColor,
  normalizeColorWithAlpha,
  type ColorWithOpacity,
} from './colors';

export const MIN_DIMENSION = 64;
export const DEFAULT_MAX_DIMENSION = 2048;
export const DEFAULT_OPENFREEMAP_BASE_URL = 'https://tiles.openfreemap.org';

const openFreeMapBaseUrlSchema = z
  .string()
  .optional()
  .transform((raw, ctx): string => {
    const trimmed = raw?.trim();
    if (!trimmed) {
      return DEFAULT_OPENFREEMAP_BASE_URL;
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      ctx.addIssue({
        code: 'custom',
        message: `OPENFREEMAP_BASE_URL must be a valid http(s) URL, got "${trimmed}"`,
      });
      return z.NEVER;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      ctx.addIssue({
        code: 'custom',
        message: `OPENFREEMAP_BASE_URL must use http or https protocol, got "${parsed.protocol}"`,
      });
      return z.NEVER;
    }

    return trimmed.replace(/\/+$/, '');
  });

const maxDimensionSchema = z
  .string()
  .optional()
  .transform((raw, ctx): number => {
    const trimmed = raw?.trim();
    if (!trimmed) {
      return DEFAULT_MAX_DIMENSION;
    }
    if (!/^\d+$/.test(trimmed)) {
      ctx.addIssue({
        code: 'custom',
        message: `MAX_DIMENSION must be an integer >= ${MIN_DIMENSION}, got "${trimmed}"`,
      });
      return z.NEVER;
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < MIN_DIMENSION) {
      ctx.addIssue({
        code: 'custom',
        message: `MAX_DIMENSION must be an integer >= ${MIN_DIMENSION}, got "${trimmed}"`,
      });
      return z.NEVER;
    }
    return parsed;
  });

const defaultMarkerColorSchema = z
  .string()
  .optional()
  .transform((raw, ctx): string => {
    const trimmed = raw?.trim();
    if (!trimmed) {
      return DEFAULT_MARKER_COLOR_HEX;
    }
    const normalized = normalizeColor(trimmed);
    if (!normalized) {
      ctx.addIssue({
        code: 'custom',
        message: `DEFAULT_MARKER_COLOR must be a 6-char hex without # or one of: ${Object.keys(NAMED_COLORS).join(', ')}`,
      });
      return z.NEVER;
    }
    return normalized;
  });

const defaultPathColorSchema = z
  .string()
  .optional()
  .transform((raw, ctx): ColorWithOpacity => {
    const trimmed = raw?.trim();
    if (!trimmed) {
      return { color: DEFAULT_PATH_STROKE_HEX, opacity: 1 };
    }
    const normalized = normalizeColorWithAlpha(trimmed);
    if (!normalized) {
      ctx.addIssue({
        code: 'custom',
        message: `DEFAULT_PATH_COLOR must be a 6/8-char hex without # or one of: ${Object.keys(NAMED_COLORS).join(', ')}`,
      });
      return z.NEVER;
    }
    return normalized;
  });

export const envSchema = z.object({
  OPENFREEMAP_BASE_URL: openFreeMapBaseUrlSchema,
  MAX_DIMENSION: maxDimensionSchema,
  DEFAULT_MARKER_COLOR: defaultMarkerColorSchema,
  DEFAULT_PATH_COLOR: defaultPathColorSchema,
});

export type Env = z.infer<typeof envSchema>;

const env = envSchema.safeParse(process.env);

if (!env.success) {
  console.error(env.error.issues);
  throw new Error('There is an error with the api environment variables');
}

export default env.data;
