import { defineMiddleware } from 'nitro';
import { getRequestIP } from 'nitro/h3';

import { isStaticMapPath } from '../utils/access';
import env from '../utils/env';
import { createRateLimiter } from '../utils/rate-limit';

const limiter =
  env.RATE_LIMIT_MAX > 0
    ? createRateLimiter({
        max: env.RATE_LIMIT_MAX,
        windowMs: env.RATE_LIMIT_WINDOW_MS,
      })
    : null;

export default defineMiddleware((event) => {
  if (!limiter || !isStaticMapPath(event.url.pathname)) {
    return;
  }

  // Do not burn rate limit quota on CORS preflight requests
  if (event.req.method === 'OPTIONS') {
    return;
  }

  const clientIp = getRequestIP(event, { xForwardedFor: env.TRUST_PROXY }) || 'unknown';
  const result = limiter.consume(clientIp);
  const resetEpochSeconds = Math.ceil(result.resetAt / 1000);

  const limitStr = String(result.limit);
  const remainingStr = String(result.remaining);
  const resetStr = String(resetEpochSeconds);

  for (const target of [event.res.headers, event.res.errHeaders]) {
    target.set('X-RateLimit-Limit', limitStr);
    target.set('X-RateLimit-Remaining', remainingStr);
    target.set('X-RateLimit-Reset', resetStr);
  }

  if (!result.allowed) {
    return Response.json(
      {
        error: 'Too Many Requests',
        message: 'Rate limit exceeded. Please retry later.',
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(result.retryAfterSeconds),
          'X-RateLimit-Limit': String(result.limit),
          'X-RateLimit-Remaining': '0',
          'X-RateLimit-Reset': String(resetEpochSeconds),
        },
      },
    );
  }

  return;
});
