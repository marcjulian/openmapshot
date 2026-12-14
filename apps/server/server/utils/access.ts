import { createHash, timingSafeEqual } from 'node:crypto';

export interface AccessConfig {
  apiKey?: string;
  allowedOrigins: readonly string[];
}

export type AccessDecision =
  | { allowed: true; corsOrigin?: string; varyOrigin?: boolean }
  | { allowed: false; status: 401 | 403; error: string; message: string };

export function isStaticMapPath(pathname: string): boolean {
  return pathname === '/v1/static' || pathname.startsWith('/v1/static/');
}

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function extractBearerOrApiKey(headers: Headers): string | null {
  const authHeader = headers.get('authorization');
  if (authHeader) {
    const match = /^bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  const apiKeyHeader = headers.get('x-api-key');
  if (apiKeyHeader) {
    const trimmed = apiKeyHeader.trim();
    if (trimmed) {
      return trimmed;
    }
  }

  return null;
}

export function hasValidApiKey(headers: Headers, expectedKey: string): boolean {
  const provided = extractBearerOrApiKey(headers);
  if (!provided) {
    return false;
  }
  return timingSafeEqual(sha256Digest(provided), sha256Digest(expectedKey));
}

export function parseHeaderHostname(rawUrl: string | null): string | null {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === 'null') {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

export function matchesAllowedOrigin(hostname: string, rules: readonly string[]): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  for (const rule of rules) {
    if (rule.startsWith('*.')) {
      const suffix = rule.slice(1); // ".kiek.co"
      if (normalized.length > suffix.length && normalized.endsWith(suffix)) {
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
    const rawOrigin = headers.get('origin');
    const originHost = parseHeaderHostname(rawOrigin);
    if (originHost && matchesAllowedOrigin(originHost, config.allowedOrigins)) {
      return { allowed: true, corsOrigin: rawOrigin!.trim(), varyOrigin: true };
    }
    return { allowed: true };
  }

  // If only API_KEY is configured, reject with 401 Unauthorized
  if (hasApiKeyConfig && !hasOriginConfig) {
    return {
      allowed: false,
      status: 401,
      error: 'Unauthorized',
      message: 'Valid API key required via Authorization: Bearer or X-API-Key header',
    };
  }

  // Check Origin first, then fall back to Referer (used by browser <img> requests)
  const rawOrigin = headers.get('origin');
  const originHost = parseHeaderHostname(rawOrigin);
  if (originHost) {
    if (matchesAllowedOrigin(originHost, config.allowedOrigins)) {
      return { allowed: true, corsOrigin: rawOrigin!.trim(), varyOrigin: true };
    }
    return {
      allowed: false,
      status: 403,
      error: 'Forbidden',
      message: 'Request origin is not allowed',
    };
  }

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
