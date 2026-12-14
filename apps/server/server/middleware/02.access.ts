import { defineMiddleware } from 'nitro';

import {
  evaluateAccess,
  isStaticMapPath,
  matchesAllowedOrigin,
  parseHeaderHostname,
} from '../utils/access';
import env from '../utils/env';

const ACCESS_CONFIG = {
  apiKey: env.API_KEY,
  allowedOrigins: env.ALLOWED_ORIGINS,
};

export default defineMiddleware((event) => {
  if (!isStaticMapPath(event.url.pathname)) {
    return;
  }

  // Handle CORS preflight requests for browser fetch() calls
  if (event.req.method === 'OPTIONS') {
    const rawOrigin = event.req.headers.get('origin');
    const originHost = parseHeaderHostname(rawOrigin);

    if (ACCESS_CONFIG.allowedOrigins.length === 0) {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    if (originHost && matchesAllowedOrigin(originHost, ACCESS_CONFIG.allowedOrigins)) {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': rawOrigin!.trim(),
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
          'Access-Control-Max-Age': '86400',
          Vary: 'Origin',
        },
      });
    }

    return Response.json(
      {
        error: 'Forbidden',
        message: 'Request origin is not allowed',
      },
      { status: 403 },
    );
  }

  const decision = evaluateAccess(event.req.headers, ACCESS_CONFIG);

  if (!decision.allowed) {
    return Response.json(
      {
        error: decision.error,
        message: decision.message,
      },
      {
        status: decision.status,
        headers: decision.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : undefined,
      },
    );
  }

  for (const target of [event.res.headers, event.res.errHeaders]) {
    if (decision.corsOrigin) {
      target.set('Access-Control-Allow-Origin', decision.corsOrigin);
    }
    if (decision.varyOrigin) {
      target.set('Vary', 'Origin, Referer');
    }
  }

  return;
});
