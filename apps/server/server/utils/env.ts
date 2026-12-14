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
export const DEFAULT_RATE_LIMIT_MAX = 0;
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
export const MIN_RATE_LIMIT_WINDOW_MS = 1000;
export const DEFAULT_MAX_CONCURRENT_RENDERS = 4;
export const MAX_CONCURRENT_RENDERS_LIMIT = 64;

const HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

function normalizeOriginRule(rawEntry: string): string | null {
  const trimmed = rawEntry.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }

  // Allow full http(s) origins (e.g. "https://app.kiek.co" or "http://localhost:4200")
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      return host ? host : null;
    } catch {
      return null;
    }
  }

  // Wildcard subdomain rule: "*.kiek.co"
  if (trimmed.startsWith('*.')) {
    const base = trimmed.slice(2);
    if (!base.includes('.') || !HOSTNAME_PATTERN.test(base)) {
      return null;
    }
    return `*.${base}`;
  }

  // Bare hostname (optionally with :port stripped, e.g. "localhost:4200" or "kiek.co")
  const hostWithoutPort = trimmed.replace(/:\d+$/, '');
  if (!HOSTNAME_PATTERN.test(hostWithoutPort)) {
    return null;
  }
  return hostWithoutPort;
}

const allowedOriginsSchema = z
  .string()
  .optional()
  .transform((raw, ctx): string[] => {
    const trimmed = raw?.trim();
    if (!trimmed) {
      return [];
    }

    const entries = trimmed
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);

    const rules: string[] = [];
    for (const entry of entries) {
      const normalized = normalizeOriginRule(entry);
      if (!normalized) {
        ctx.addIssue({
          code: 'custom',
          message: `ALLOWED_ORIGINS contains invalid entry "${entry}" (use hostnames like "kiek.co", "*.kiek.co", or "localhost")`,
        });
        return z.NEVER;
      }
      if (!rules.includes(normalized)) {
        rules.push(normalized);
      }
    }

    return rules;
  });

const apiKeySchema = z
  .string()
  .optional()
  .transform((raw): string | undefined => {
    const trimmed = raw?.trim();
    return trimmed ? trimmed : undefined;
  });

const rateLimitMaxSchema = z
  .string()
  .optional()
  .transform((raw, ctx): number => {
    const trimmed = raw?.trim();
    if (!trimmed) {
      return DEFAULT_RATE_LIMIT_MAX;
    }
    if (!/^\d+$/.test(trimmed)) {
      ctx.addIssue({
        code: 'custom',
        message: `RATE_LIMIT_MAX must be a non-negative integer, got "${trimmed}"`,
      });
      return z.NEVER;
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      ctx.addIssue({
        code: 'custom',
        message: `RATE_LIMIT_MAX must be a non-negative integer, got "${trimmed}"`,
      });
      return z.NEVER;
    }
    return parsed;
  });

const rateLimitWindowMsSchema = z
  .string()
  .optional()
  .transform((raw, ctx): number => {
    const trimmed = raw?.trim();
    if (!trimmed) {
      return DEFAULT_RATE_LIMIT_WINDOW_MS;
    }
    if (!/^\d+$/.test(trimmed)) {
      ctx.addIssue({
        code: 'custom',
        message: `RATE_LIMIT_WINDOW_MS must be an integer >= ${MIN_RATE_LIMIT_WINDOW_MS}, got "${trimmed}"`,
      });
      return z.NEVER;
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < MIN_RATE_LIMIT_WINDOW_MS) {
      ctx.addIssue({
        code: 'custom',
        message: `RATE_LIMIT_WINDOW_MS must be an integer >= ${MIN_RATE_LIMIT_WINDOW_MS}, got "${trimmed}"`,
      });
      return z.NEVER;
    }
    return parsed;
  });

const trustProxySchema = z
  .string()
  .optional()
  .transform((raw, ctx): boolean => {
    const trimmed = raw?.trim().toLowerCase();
    if (!trimmed) {
      return false;
    }
    if (trimmed === 'true') {
      return true;
    }
    if (trimmed === 'false') {
      return false;
    }
    ctx.addIssue({
      code: 'custom',
      message: `TRUST_PROXY must be "true" or "false", got "${raw}"`,
    });
    return z.NEVER;
  });

const maxConcurrentRendersSchema = z
  .string()
  .optional()
  .transform((raw, ctx): number => {
    const trimmed = raw?.trim();
    if (!trimmed) {
      return DEFAULT_MAX_CONCURRENT_RENDERS;
    }
    if (!/^\d+$/.test(trimmed)) {
      ctx.addIssue({
        code: 'custom',
        message: `MAX_CONCURRENT_RENDERS must be an integer between 1 and ${MAX_CONCURRENT_RENDERS_LIMIT}, got "${trimmed}"`,
      });
      return z.NEVER;
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_CONCURRENT_RENDERS_LIMIT) {
      ctx.addIssue({
        code: 'custom',
        message: `MAX_CONCURRENT_RENDERS must be an integer between 1 and ${MAX_CONCURRENT_RENDERS_LIMIT}, got "${trimmed}"`,
      });
      return z.NEVER;
    }
    return parsed;
  });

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
  ALLOWED_ORIGINS: allowedOriginsSchema,
  API_KEY: apiKeySchema,
  RATE_LIMIT_MAX: rateLimitMaxSchema,
  RATE_LIMIT_WINDOW_MS: rateLimitWindowMsSchema,
  TRUST_PROXY: trustProxySchema,
  MAX_CONCURRENT_RENDERS: maxConcurrentRendersSchema,
});

export type Env = z.infer<typeof envSchema>;

const env = envSchema.safeParse(process.env);

if (!env.success) {
  console.error(env.error.issues);
  throw new Error('There is an error with the api environment variables');
}

export default env.data;
