import { createHash, timingSafeEqual } from 'node:crypto';

export interface AccessConfig {
  apiKey?: string;
  allowedOrigins: readonly string[];
}

export type AccessDecision =
  | { allowed: true; corsOrigin?: string; varyOrigin?: boolean }
  | { allowed: false; status: 401 | 403; error: string; message: string };

export interface ParsedOrigin {
  origin: string;
  hostname: string;
}

const VALID_HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

export function isStaticMapPath(pathname: string): boolean {
  return pathname === '/v1/static' || pathname.startsWith('/v1/static/');
}

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function extractBearerToken(headers: Headers): string | null {
  const authHeader = headers.get('authorization');
  if (!authHeader) {
    return null;
  }
  const match = /^bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1] : null;
}

function extractApiKeyHeader(headers: Headers): string | null {
  const value = headers.get('x-api-key')?.trim();
  return value || null;
}

export function extractBearerOrApiKey(headers: Headers): string | null {
  return extractBearerToken(headers) ?? extractApiKeyHeader(headers);
}

export function hasValidApiKey(headers: Headers, expectedKey: string): boolean {
  const expectedDigest = sha256Digest(expectedKey);
  const bearer = extractBearerToken(headers);
  if (bearer !== null && timingSafeEqual(sha256Digest(bearer), expectedDigest)) {
    return true;
  }
  const apiKey = extractApiKeyHeader(headers);
  return apiKey !== null && timingSafeEqual(sha256Digest(apiKey), expectedDigest);
}

export function parseStrictOrigin(rawUrl: string | null): ParsedOrigin | null {
  if (rawUrl === null) {
    return null;
  }
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.href !== `${parsed.origin}/` || trimmed.endsWith('/')) {
    return null;
  }
  return {
    origin: parsed.origin,
    hostname: parsed.hostname,
  };
}

export function parseHeaderHostname(rawUrl: string | null): string | null {
  if (rawUrl === null) {
    return null;
  }
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.hostname;
  } catch {
    return null;
  }
}

export function matchesAllowedOrigin(hostname: string, rules: readonly string[]): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!VALID_HOSTNAME_RE.test(normalized)) {
    return false;
  }

  for (const rawRule of rules) {
    const rule = rawRule.trim().toLowerCase();
    if (rule.startsWith('*.')) {
      if (normalized.endsWith(rule.slice(1))) {
        return true;
      }
    } else if (normalized === rule) {
      return true;
    }
  }

  return false;
}

export function evaluateAccess(headers: Headers, config: AccessConfig): AccessDecision {
  const hasApiKeyConfig = Boolean(config.apiKey);
  const hasOriginConfig = config.allowedOrigins.length > 0;

  if (!hasApiKeyConfig && !hasOriginConfig) {
    return { allowed: true, corsOrigin: '*' };
  }

  // Valid API key always grants access (ideal for server-to-server calls without Referer)
  if (config.apiKey && hasValidApiKey(headers, config.apiKey)) {
    if (!hasOriginConfig) {
      return { allowed: true, corsOrigin: '*' };
    }
    const parsedOrigin = parseStrictOrigin(headers.get('origin'));
    if (parsedOrigin && matchesAllowedOrigin(parsedOrigin.hostname, config.allowedOrigins)) {
      return { allowed: true, corsOrigin: parsedOrigin.origin, varyOrigin: true };
    }
    return { allowed: true, varyOrigin: true };
  }

  // If only API_KEY is configured, reject with 401 Unauthorized
  if (!hasOriginConfig) {
    return {
      allowed: false,
      status: 401,
      error: 'Unauthorized',
      message: 'Valid API key required via Authorization: Bearer or X-API-Key header',
    };
  }

  // Strict Origin-first: when Origin header is present, never fall back to Referer
  const rawOrigin = headers.get('origin');
  if (rawOrigin !== null) {
    const parsedOrigin = parseStrictOrigin(rawOrigin);
    if (parsedOrigin && matchesAllowedOrigin(parsedOrigin.hostname, config.allowedOrigins)) {
      return { allowed: true, corsOrigin: parsedOrigin.origin, varyOrigin: true };
    }
    return {
      allowed: false,
      status: 403,
      error: 'Forbidden',
      message: 'Request origin is not allowed',
    };
  }

  // Referer fallback when Origin is absent (used by browser <img> requests)
  const refererHost = parseHeaderHostname(headers.get('referer'));
  if (refererHost && matchesAllowedOrigin(refererHost, config.allowedOrigins)) {
    return { allowed: true, varyOrigin: true };
  }

  return {
    allowed: false,
    status: 403,
    error: 'Forbidden',
    message: 'Request origin or referer is missing or not allowed',
  };
}
