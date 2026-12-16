/**
 * This oracle owns the server security, rate-limiting, and render-concurrency utilities in
 * `apps/server`: `server/utils/access.ts`, `server/utils/rate-limit.ts`, and
 * `server/utils/concurrency.ts`, checked on the access decisions, rate-limit results, and
 * concurrency traces returned by their public entry points.
 *
 * ```ts
 * evaluateAccess(new Headers({ origin: 'null', referer: 'https://kiek.co/page' }), { allowedOrigins: ['kiek.co'] })
 * // → { allowed: false, status: 403 } (explicit disallowed Origin never falls back to Referer)
 *
 * evaluateAccess(new Headers({ origin: 'https://kiek.co/evil/path' }), { allowedOrigins: ['kiek.co'] })
 * // → { allowed: false, status: 403 } (non-canonical Origin rejected; canonical origins echo parsed.origin)
 *
 * evaluateAccess(new Headers({ authorization: 'Bearer wrong', 'x-api-key': 'secret' }), { apiKey: 'secret', allowedOrigins: ['kiek.co'] })
 * // → { allowed: true, varyOrigin: true } (either auth header accepted; Vary preserved when origins configured)
 *
 * limiter.consume('A', 1000) // → allowed: true, remaining: max - 1, resetAt: 1000 + windowMs
 * // after expired refresh or blocked hit, 'A' stays MRU and is not evicted ahead of older idle keys
 *
 * concurrency.run(task) // → activeCount <= maxConcurrent, queuedCount <= maxQueue, FIFO drain, RenderCapacityError on overflow
 * ```
 *
 * Three subtle failure modes hide behind standard implementations. In access control, treating an
 * explicit `Origin: null` or `Origin: file://...` as "missing" falls through to `Referer` and
 * grants unauthorized access, while echoing raw `Origin` headers reflects paths or credentials
 * into `Access-Control-Allow-Origin`. In rate limiting, updating an expired key in a JavaScript
 * `Map` in place leaves it at the front of insertion order so the freshly active IP is evicted
 * first under churn. In concurrency control, invalid options like `maxConcurrent: NaN` queue
 * every task forever instead of failing fast.
 *
 * Four moving parts govern these utilities: strict origin/referer/API-key evaluation with
 * canonical CORS reflection, fixed-window per-key quota and `Retry-After` arithmetic, bounded
 * LRU bucket eviction under IP churn, and FIFO semaphore queueing with guaranteed slot release.
 *
 * The four laws below enforce each guarantee over generated and enumerated inputs: strict access
 * policy and canonical CORS (`README.md`, `apps/server/tests/security.test.ts`, and Marc
 * Stammerjohann's decision following Better Auth origin-check and Fetch/CORS best practices),
 * rate-limit window quota and option validation (`README.md`, `security.test.ts`, and Marc
 * Stammerjohann's decision), strict LRU eviction refreshing recency on allowed, expired-refresh,
 * and blocked hits (`server/utils/rate-limit.ts` and Marc Stammerjohann's decision), and bounded
 * FIFO render concurrency with eager option validation (`README.md`, `security.test.ts`, and Marc
 * Stammerjohann's decision).
 *
 * The model computes expected access decisions, fixed-window quotas, exact LRU eviction states,
 * and FIFO semaphore transitions independently of production code. Constructed histories drive
 * every security boundary (opaque/non-canonical origins paired with allowed referers, mixed auth
 * headers, uppercase/malformed wildcard rules, expired-key and blocked-hit LRU eviction, exact
 * window-reset boundaries, sync throws, async rejections, and queue overflow).
 *
 * Limits: Assumes non-decreasing `now` timestamps for `RateLimiter.consume` (wall-clock jumps
 * backwards are not specified). HTTP middleware wiring (`01.rate-limit.ts`, `02.access.ts`) is
 * outside this oracle's ownership.
 */

import { differs, oracleProperty, pass, violation, type Observation } from '@tanstack/oracles';
import fc from 'fast-check';

import {
  evaluateAccess,
  extractBearerOrApiKey,
  hasValidApiKey,
  isStaticMapPath,
  matchesAllowedOrigin,
  parseHeaderHostname,
  parseStrictOrigin,
  type AccessConfig,
  type AccessDecision,
} from '../server/utils/access';
import {
  RenderCapacityError,
  createConcurrencyLimiter,
  type ConcurrencyLimiterOptions,
} from '../server/utils/concurrency';
import {
  createRateLimiter,
  type RateLimitResult,
  type RateLimiterOptions,
} from '../server/utils/rate-limit';

const AUTHORITY_SECURITY =
  'README.md (Production Security & Rate Limiting), apps/server/tests/security.test.ts';
const AUTHORITY_MARC_DECISION =
  'Decision by Marc Stammerjohann (GitHub marcjulian), 2026-12-16 (aligned with better-auth origin-check & rate-limit best practices)';

const VALID_HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

function getObservation<T>(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): T | undefined {
  const found = observations.find((o) => o.checkpoint === checkpoint);
  return found?.value as T | undefined;
}

// ---------------------------------------------------------------------------
// Independent reference model for Law 1 (Access Control)
// ---------------------------------------------------------------------------

function refParseStrictOrigin(raw: string | null): { origin: string; hostname: string } | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null') return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    parsed.pathname !== '/' ||
    trimmed.endsWith('/')
  ) {
    return null;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) return null;
  return { origin: parsed.origin, hostname };
}

function refParseHeaderHostname(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

function refMatchesAllowedOrigin(hostname: string, rules: readonly string[]): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized || !VALID_HOSTNAME_RE.test(normalized)) {
    return false;
  }
  for (const rawRule of rules) {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) continue;
    if (rule.startsWith('*.')) {
      const suffix = rule.slice(1);
      if (normalized.length > suffix.length && normalized.endsWith(suffix)) {
        return true;
      }
    } else if (normalized === rule) {
      return true;
    }
  }
  return false;
}

function refHasValidApiKey(
  authorization: string | null,
  xApiKey: string | null,
  expectedKey: string,
): boolean {
  if (authorization) {
    const m = /^bearer\s+(.+)$/i.exec(authorization.trim());
    if (m?.[1] && m[1].trim() === expectedKey) {
      return true;
    }
  }
  if (xApiKey && xApiKey.trim() === expectedKey) {
    return true;
  }
  return false;
}

function refEvaluateAccess(
  headers: {
    origin: string | null;
    referer: string | null;
    authorization: string | null;
    xApiKey: string | null;
  },
  config: AccessConfig,
): AccessDecision {
  const hasApiKeyConfig = Boolean(config.apiKey);
  const hasOriginConfig = config.allowedOrigins.length > 0;

  if (!hasApiKeyConfig && !hasOriginConfig) {
    return { allowed: true, corsOrigin: '*' };
  }

  if (config.apiKey && refHasValidApiKey(headers.authorization, headers.xApiKey, config.apiKey)) {
    if (!hasOriginConfig) {
      return { allowed: true, corsOrigin: '*' };
    }
    const parsedOrigin = refParseStrictOrigin(headers.origin);
    if (parsedOrigin && refMatchesAllowedOrigin(parsedOrigin.hostname, config.allowedOrigins)) {
      return { allowed: true, corsOrigin: parsedOrigin.origin, varyOrigin: true };
    }
    return { allowed: true, varyOrigin: true };
  }

  if (hasApiKeyConfig && !hasOriginConfig) {
    return {
      allowed: false,
      status: 401,
      error: 'Unauthorized',
      message: 'Valid API key required via Authorization: Bearer or X-API-Key header',
    };
  }

  // Strict Origin-first: if Origin header is present (even null/file/malformed), never fall back to Referer
  if (headers.origin !== null) {
    const parsedOrigin = refParseStrictOrigin(headers.origin);
    if (parsedOrigin && refMatchesAllowedOrigin(parsedOrigin.hostname, config.allowedOrigins)) {
      return { allowed: true, corsOrigin: parsedOrigin.origin, varyOrigin: true };
    }
    return {
      allowed: false,
      status: 403,
      error: 'Forbidden',
      message: 'Request origin is not allowed',
    };
  }

  const refererHost = refParseHeaderHostname(headers.referer);
  if (refererHost && refMatchesAllowedOrigin(refererHost, config.allowedOrigins)) {
    return { allowed: true, varyOrigin: true };
  }

  return {
    allowed: false,
    status: 403,
    error: 'Forbidden',
    message: 'Request origin or referer is missing or not allowed',
  };
}

// ---------------------------------------------------------------------------
// Law 1: Access policy, canonical CORS reflection, wildcard matching, path check
// ---------------------------------------------------------------------------

type OriginInputKind =
  | 'absent'
  | 'allowed-apex'
  | 'allowed-http'
  | 'allowed-sub'
  | 'allowed-deep-sub'
  | 'allowed-upper-port'
  | 'unlisted'
  | 'suffix-spoof'
  | 'prefix-spoof'
  | 'null-literal'
  | 'file-scheme'
  | 'js-scheme'
  | 'ws-scheme'
  | 'malformed'
  | 'with-path'
  | 'with-query'
  | 'with-hash'
  | 'with-userinfo'
  | 'trailing-slash'
  | 'empty-spaces';

type RefererInputKind =
  | 'absent'
  | 'allowed-apex-path'
  | 'allowed-sub-port'
  | 'unlisted-path'
  | 'file-scheme'
  | 'null-literal'
  | 'malformed';

type AuthInputKind =
  | 'none'
  | 'bearer-valid'
  | 'bearer-wrong'
  | 'bearer-empty'
  | 'basic-auth'
  | 'x-api-key-valid'
  | 'x-api-key-wrong'
  | 'x-api-key-empty'
  | 'bearer-wrong-plus-x-api-key-valid'
  | 'bearer-valid-plus-x-api-key-wrong';

type RulesPreset = 'empty' | 'exact-only' | 'wildcard-only' | 'both' | 'uppercase-both';

type PathInputKind = 'exact' | 'slash' | 'nested' | 'prefix-trap' | 'health' | 'root';

interface AccessHistory {
  hasApiKey: boolean;
  rulesPreset: RulesPreset;
  originKind: OriginInputKind;
  refererKind: RefererInputKind;
  authKind: AuthInputKind;
  pathKind: PathInputKind;
  directHostCheck:
    | 'kiek.co'
    | 'app.kiek.co'
    | 'evil-kiek.co'
    | '..kiek.co'
    | '.kiek.co'
    | 'a..kiek.co'
    | '-bad.kiek.co'
    | '';
}

const accessHistoryArb: fc.Arbitrary<AccessHistory> = fc.record({
  hasApiKey: fc.boolean(),
  rulesPreset: fc.constantFrom('empty', 'exact-only', 'wildcard-only', 'both', 'uppercase-both'),
  originKind: fc.constantFrom(
    'absent',
    'allowed-apex',
    'allowed-http',
    'allowed-sub',
    'allowed-deep-sub',
    'allowed-upper-port',
    'unlisted',
    'suffix-spoof',
    'prefix-spoof',
    'null-literal',
    'file-scheme',
    'js-scheme',
    'ws-scheme',
    'malformed',
    'with-path',
    'with-query',
    'with-hash',
    'with-userinfo',
    'trailing-slash',
    'empty-spaces',
  ),
  refererKind: fc.constantFrom(
    'absent',
    'allowed-apex-path',
    'allowed-sub-port',
    'unlisted-path',
    'file-scheme',
    'null-literal',
    'malformed',
  ),
  authKind: fc.constantFrom(
    'none',
    'bearer-valid',
    'bearer-wrong',
    'bearer-empty',
    'basic-auth',
    'x-api-key-valid',
    'x-api-key-wrong',
    'x-api-key-empty',
    'bearer-wrong-plus-x-api-key-valid',
    'bearer-valid-plus-x-api-key-wrong',
  ),
  pathKind: fc.constantFrom('exact', 'slash', 'nested', 'prefix-trap', 'health', 'root'),
  directHostCheck: fc.constantFrom(
    'kiek.co',
    'app.kiek.co',
    'evil-kiek.co',
    '..kiek.co',
    '.kiek.co',
    'a..kiek.co',
    '-bad.kiek.co',
    '',
  ),
});

const TEST_API_KEY = 'secret-map-key-2026';

function resolveAccessHistory(h: AccessHistory) {
  let allowedOrigins: string[];
  switch (h.rulesPreset) {
    case 'empty':
      allowedOrigins = [];
      break;
    case 'exact-only':
      allowedOrigins = ['kiek.co'];
      break;
    case 'wildcard-only':
      allowedOrigins = ['*.kiek.co'];
      break;
    case 'both':
      allowedOrigins = ['kiek.co', '*.kiek.co'];
      break;
    case 'uppercase-both':
      allowedOrigins = [' Kiek.CO ', ' *.Kiek.CO '];
      break;
  }

  let origin: string | null = null;
  switch (h.originKind) {
    case 'absent':
      origin = null;
      break;
    case 'allowed-apex':
      origin = 'https://kiek.co';
      break;
    case 'allowed-http':
      origin = 'http://kiek.co';
      break;
    case 'allowed-sub':
      origin = 'https://app.kiek.co';
      break;
    case 'allowed-deep-sub':
      origin = 'https://a.b.kiek.co';
      break;
    case 'allowed-upper-port':
      origin = '  https://APP.KIEK.CO:8443  ';
      break;
    case 'unlisted':
      origin = 'https://evil.example.com';
      break;
    case 'suffix-spoof':
      origin = 'https://evil-kiek.co';
      break;
    case 'prefix-spoof':
      origin = 'https://kiek.co.evil.com';
      break;
    case 'null-literal':
      origin = 'null';
      break;
    case 'file-scheme':
      origin = 'file:///Users/test/index.html';
      break;
    case 'js-scheme':
      origin = 'javascript:alert(1)';
      break;
    case 'ws-scheme':
      origin = 'ws://kiek.co';
      break;
    case 'malformed':
      origin = 'not-a-valid-url';
      break;
    case 'with-path':
      origin = 'https://kiek.co/evil/path';
      break;
    case 'with-query':
      origin = 'https://kiek.co?foo=bar';
      break;
    case 'with-hash':
      origin = 'https://kiek.co#frag';
      break;
    case 'with-userinfo':
      origin = 'https://user:pass@kiek.co';
      break;
    case 'trailing-slash':
      origin = 'https://kiek.co/';
      break;
    case 'empty-spaces':
      origin = '   ';
      break;
  }

  let referer: string | null = null;
  switch (h.refererKind) {
    case 'absent':
      referer = null;
      break;
    case 'allowed-apex-path':
      referer = 'https://kiek.co/map/hamburg?z=13';
      break;
    case 'allowed-sub-port':
      referer = 'http://APP.KIEK.CO:3000/view';
      break;
    case 'unlisted-path':
      referer = 'https://evil.example.com/page';
      break;
    case 'file-scheme':
      referer = 'file:///Users/test/index.html';
      break;
    case 'null-literal':
      referer = 'null';
      break;
    case 'malformed':
      referer = ':::bad';
      break;
  }

  let authorization: string | null = null;
  let xApiKey: string | null = null;
  switch (h.authKind) {
    case 'none':
      break;
    case 'bearer-valid':
      authorization = `Bearer ${TEST_API_KEY}`;
      break;
    case 'bearer-wrong':
      authorization = 'Bearer wrong-secret';
      break;
    case 'bearer-empty':
      authorization = 'Bearer    ';
      break;
    case 'basic-auth':
      authorization = 'Basic dXNlcjpwYXNz';
      break;
    case 'x-api-key-valid':
      xApiKey = ` ${TEST_API_KEY} `;
      break;
    case 'x-api-key-wrong':
      xApiKey = 'wrong-key';
      break;
    case 'x-api-key-empty':
      xApiKey = '   ';
      break;
    case 'bearer-wrong-plus-x-api-key-valid':
      authorization = 'Bearer unrelated-user-jwt';
      xApiKey = TEST_API_KEY;
      break;
    case 'bearer-valid-plus-x-api-key-wrong':
      authorization = `Bearer ${TEST_API_KEY}`;
      xApiKey = 'wrong-key';
      break;
  }

  let pathname: string;
  switch (h.pathKind) {
    case 'exact':
      pathname = '/v1/static';
      break;
    case 'slash':
      pathname = '/v1/static/';
      break;
    case 'nested':
      pathname = '/v1/static/liberty/0,0,5/800x600.png';
      break;
    case 'prefix-trap':
      pathname = '/v1/static-other';
      break;
    case 'health':
      pathname = '/health';
      break;
    case 'root':
      pathname = '/';
      break;
  }

  return {
    config: {
      ...(h.hasApiKey ? { apiKey: TEST_API_KEY } : {}),
      allowedOrigins,
    } satisfies AccessConfig,
    headers: { origin, referer, authorization, xApiKey },
    pathname,
    directHostCheck: h.directHostCheck,
  };
}

oracleProperty({
  id: 'access-policy-and-cors',
  timeout: 15_000,
  owns: ['server/utils/access.ts'],
  law: {
    statement:
      'For every header set, AccessConfig, hostname, and pathname, evaluateAccess enforces open access when unrestricted, constant-time API key matching across either Authorization: Bearer or X-API-Key (with 401 when sole auth and varyOrigin: true whenever allowedOrigins is non-empty), strict Origin-first validation (never falling back to Referer when Origin is present, rejecting non-canonical Origin headers with 403, and echoing canonical parsed.origin), Referer fallback only when Origin is absent, case-insensitive valid-label wildcard matching, and exact /v1/static path matching.',
    authority: `${AUTHORITY_SECURITY}; ${AUTHORITY_MARC_DECISION}`,
    limits:
      'Tests http/https/file/javascript/null/malformed header shapes and ASCII DNS hostnames.',
  },
  histories: {
    arbitrary: accessHistoryArb,
    runs: 150,
    fixedSeeds: [20261215],
    states: [
      'origin-null-with-allowed-referer',
      'non-canonical-origin-rejected',
      'canonical-origin-normalized',
      'bearer-wrong-x-api-key-valid',
      'api-key-with-origins-sets-vary',
      'uppercase-wildcard-and-malformed-host',
    ],
    constructed: [
      {
        name: 'origin-null-with-allowed-referer',
        enters: ['origin-null-with-allowed-referer'],
        build: (base): AccessHistory => ({
          ...base,
          hasApiKey: false,
          rulesPreset: 'both',
          originKind: 'null-literal',
          refererKind: 'allowed-apex-path',
          authKind: 'none',
        }),
      },
      {
        name: 'non-canonical-origin-rejected',
        enters: ['non-canonical-origin-rejected'],
        build: (base): AccessHistory => ({
          ...base,
          hasApiKey: false,
          rulesPreset: 'both',
          originKind: 'with-userinfo',
          refererKind: 'absent',
          authKind: 'none',
        }),
      },
      {
        name: 'canonical-origin-normalized',
        enters: ['canonical-origin-normalized'],
        build: (base): AccessHistory => ({
          ...base,
          hasApiKey: false,
          rulesPreset: 'both',
          originKind: 'allowed-upper-port',
          refererKind: 'absent',
          authKind: 'none',
        }),
      },
      {
        name: 'bearer-wrong-x-api-key-valid',
        enters: ['bearer-wrong-x-api-key-valid'],
        build: (base): AccessHistory => ({
          ...base,
          hasApiKey: true,
          rulesPreset: 'empty',
          originKind: 'absent',
          refererKind: 'absent',
          authKind: 'bearer-wrong-plus-x-api-key-valid',
        }),
      },
      {
        name: 'api-key-with-origins-sets-vary',
        enters: ['api-key-with-origins-sets-vary'],
        build: (base): AccessHistory => ({
          ...base,
          hasApiKey: true,
          rulesPreset: 'both',
          originKind: 'unlisted',
          refererKind: 'absent',
          authKind: 'x-api-key-valid',
        }),
      },
      {
        name: 'uppercase-wildcard-and-malformed-host',
        enters: ['uppercase-wildcard-and-malformed-host'],
        build: (base): AccessHistory => ({
          ...base,
          rulesPreset: 'uppercase-both',
          directHostCheck: '..kiek.co',
        }),
      },
    ],
  },
  resolve: resolveAccessHistory,
  model: (plan) => {
    const expectedDecision = refEvaluateAccess(plan.headers, plan.config);
    const expectedPathMatch =
      plan.pathname === '/v1/static' || plan.pathname.startsWith('/v1/static/');
    const expectedDirectMatch = refMatchesAllowedOrigin(
      plan.directHostCheck,
      plan.config.allowedOrigins,
    );
    const expectedRefererHost = refParseHeaderHostname(plan.headers.referer);
    const expectedStrictOrigin = refParseStrictOrigin(plan.headers.origin);
    const expectedKeyValid = refHasValidApiKey(
      plan.headers.authorization,
      plan.headers.xApiKey,
      TEST_API_KEY,
    );
    const expectedExtracted = (() => {
      if (plan.headers.authorization) {
        const m = /^bearer\s+(.+)$/i.exec(plan.headers.authorization.trim());
        if (m?.[1] && m[1].trim()) return m[1].trim();
      }
      if (plan.headers.xApiKey && plan.headers.xApiKey.trim()) {
        return plan.headers.xApiKey.trim();
      }
      return null;
    })();
    return {
      expectedDecision,
      expectedPathMatch,
      expectedDirectMatch,
      expectedRefererHost,
      expectedStrictOrigin,
      expectedKeyValid,
      expectedExtracted,
    };
  },
  reached: (plan) => {
    const s: string[] = [];
    if (
      !plan.config.apiKey &&
      plan.config.allowedOrigins.length > 0 &&
      plan.headers.origin !== null &&
      refParseStrictOrigin(plan.headers.origin) === null &&
      plan.headers.referer !== null &&
      refParseHeaderHostname(plan.headers.referer) !== null &&
      refMatchesAllowedOrigin(
        refParseHeaderHostname(plan.headers.referer)!,
        plan.config.allowedOrigins,
      )
    ) {
      s.push('origin-null-with-allowed-referer');
    }
    if (
      !plan.config.apiKey &&
      plan.config.allowedOrigins.length > 0 &&
      plan.headers.origin !== null &&
      refParseHeaderHostname(plan.headers.origin) !== null &&
      refParseStrictOrigin(plan.headers.origin) === null
    ) {
      s.push('non-canonical-origin-rejected');
    }
    if (
      !plan.config.apiKey &&
      plan.config.allowedOrigins.length > 0 &&
      plan.headers.origin !== null &&
      refParseStrictOrigin(plan.headers.origin) !== null &&
      plan.headers.origin.trim() !== refParseStrictOrigin(plan.headers.origin)!.origin
    ) {
      s.push('canonical-origin-normalized');
    }
    if (
      plan.headers.authorization?.startsWith('Bearer ') &&
      plan.headers.authorization.slice(7).trim() !== TEST_API_KEY &&
      plan.headers.xApiKey?.trim() === TEST_API_KEY
    ) {
      s.push('bearer-wrong-x-api-key-valid');
    }
    if (
      plan.config.apiKey &&
      plan.config.allowedOrigins.length > 0 &&
      refHasValidApiKey(plan.headers.authorization, plan.headers.xApiKey, plan.config.apiKey) &&
      (plan.headers.origin === null ||
        !refParseStrictOrigin(plan.headers.origin) ||
        !refMatchesAllowedOrigin(
          refParseStrictOrigin(plan.headers.origin)!.hostname,
          plan.config.allowedOrigins,
        ))
    ) {
      s.push('api-key-with-origins-sets-vary');
    }
    if (
      plan.config.allowedOrigins.some((r) => r !== r.trim().toLowerCase()) &&
      plan.directHostCheck === '..kiek.co'
    ) {
      s.push('uppercase-wildcard-and-malformed-host');
    }
    return s;
  },
  driver: (plan, observe) => {
    const hdrs = new Headers();
    if (plan.headers.origin !== null) hdrs.set('origin', plan.headers.origin);
    if (plan.headers.referer !== null) hdrs.set('referer', plan.headers.referer);
    if (plan.headers.authorization !== null) hdrs.set('authorization', plan.headers.authorization);
    if (plan.headers.xApiKey !== null) hdrs.set('x-api-key', plan.headers.xApiKey);

    try {
      observe('decision', evaluateAccess(hdrs, plan.config));
      observe('pathMatch', isStaticMapPath(plan.pathname));
      observe(
        'directMatch',
        matchesAllowedOrigin(plan.directHostCheck, plan.config.allowedOrigins),
      );
      observe('refererHost', parseHeaderHostname(plan.headers.referer));
      observe('strictOrigin', parseStrictOrigin(plan.headers.origin));
      observe('keyValid', hasValidApiKey(hdrs, TEST_API_KEY));
      observe('extracted', extractBearerOrApiKey(hdrs));
    } catch (err) {
      observe('error', {
        name: err instanceof Error ? err.name : typeof err,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  },
  check: (_plan, observations, expected) => {
    const err = getObservation<{ name: string; message: string }>(observations, 'error');
    if (err) {
      return violation(
        'error',
        `access helper threw ${err.name}: ${err.message}`,
        'access-policy-and-cors',
      );
    }
    return (
      differs(
        'decision',
        'access-policy-and-cors',
        getObservation(observations, 'decision'),
        expected.expectedDecision,
        'evaluateAccess decision differs',
      ) ??
      differs(
        'pathMatch',
        'access-policy-and-cors',
        getObservation(observations, 'pathMatch'),
        expected.expectedPathMatch,
        'isStaticMapPath differs',
      ) ??
      differs(
        'directMatch',
        'access-policy-and-cors',
        getObservation(observations, 'directMatch'),
        expected.expectedDirectMatch,
        'matchesAllowedOrigin differs',
      ) ??
      differs(
        'refererHost',
        'access-policy-and-cors',
        getObservation(observations, 'refererHost'),
        expected.expectedRefererHost,
        'parseHeaderHostname differs',
      ) ??
      differs(
        'strictOrigin',
        'access-policy-and-cors',
        getObservation(observations, 'strictOrigin'),
        expected.expectedStrictOrigin,
        'parseStrictOrigin differs',
      ) ??
      differs(
        'keyValid',
        'access-policy-and-cors',
        getObservation(observations, 'keyValid'),
        expected.expectedKeyValid,
        'hasValidApiKey differs',
      ) ??
      differs(
        'extracted',
        'access-policy-and-cors',
        getObservation(observations, 'extracted'),
        expected.expectedExtracted,
        'extractBearerOrApiKey differs',
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: 'rejects allowed decision when 403 owed',
      law: 'access-policy-and-cors',
      history: { constructed: 'origin-null-with-allowed-referer' },
      corrupt: (trace) =>
        trace.map((obs) =>
          obs.checkpoint === 'decision'
            ? { checkpoint: obs.checkpoint, value: { allowed: true, varyOrigin: true } }
            : obs,
        ),
    },
  ],
});

// ---------------------------------------------------------------------------
// Law 2: Rate-limit window quota, Retry-After, and option validation
// ---------------------------------------------------------------------------

interface RateLimitStep {
  key: 'A' | 'B' | 'C' | 'D' | 'E';
  deltaMs: number;
}

interface RateLimitWindowHistory {
  max: number;
  windowMs: number;
  startTime: number;
  steps: readonly RateLimitStep[];
}

const rateLimitWindowArb: fc.Arbitrary<RateLimitWindowHistory> = fc.record({
  max: fc.integer({ min: 1, max: 5 }),
  windowMs: fc.constantFrom(1000, 2500, 10_000),
  startTime: fc.integer({ min: 0, max: 5000 }),
  steps: fc.array(
    fc.record({
      key: fc.constantFrom('A', 'B', 'C', 'D', 'E'),
      deltaMs: fc.integer({ min: 0, max: 10_000 }),
    }),
    { minLength: 1, maxLength: 25 },
  ),
});

function refRunRateLimiter(
  opts: { max: number; windowMs: number; maxEntries: number },
  startTime: number,
  steps: readonly RateLimitStep[],
): RateLimitResult[] {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const out: RateLimitResult[] = [];
  let now = startTime;

  for (const step of steps) {
    now += step.deltaMs;
    const existing = buckets.get(step.key);
    if (!existing || existing.resetAt <= now) {
      if (existing) {
        buckets.delete(step.key);
      }
      if (buckets.size >= opts.maxEntries) {
        for (const [k, v] of buckets) {
          if (v.resetAt <= now) buckets.delete(k);
        }
        while (buckets.size >= opts.maxEntries) {
          const oldest = buckets.keys().next().value;
          if (oldest === undefined) break;
          buckets.delete(oldest);
        }
      }
      const resetAt = now + opts.windowMs;
      buckets.set(step.key, { count: 1, resetAt });
      out.push({
        allowed: true,
        limit: opts.max,
        remaining: opts.max - 1,
        resetAt,
        retryAfterSeconds: 0,
      });
    } else if (existing.count >= opts.max) {
      // Refresh LRU on blocked hit too so locked-out IPs are not evicted early
      buckets.delete(step.key);
      buckets.set(step.key, existing);
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      out.push({
        allowed: false,
        limit: opts.max,
        remaining: 0,
        resetAt: existing.resetAt,
        retryAfterSeconds,
      });
    } else {
      existing.count += 1;
      buckets.delete(step.key);
      buckets.set(step.key, existing);
      out.push({
        allowed: true,
        limit: opts.max,
        remaining: opts.max - existing.count,
        resetAt: existing.resetAt,
        retryAfterSeconds: 0,
      });
    }
  }
  return out;
}

oracleProperty({
  id: 'rate-limit-window-and-quota',
  timeout: 15_000,
  owns: ['server/utils/rate-limit.ts'],
  law: {
    statement:
      'For every positive integer max and windowMs and sequence of consume(key, now) calls within capacity, each key is allowed at most max times per [start, start + windowMs) window with exact remaining, resetAt, and retryAfterSeconds = max(1, ceil((resetAt - now) / 1000)), resetting cleanly at now === resetAt; invalid non-positive or non-integer constructor options throw RangeError.',
    authority: `${AUTHORITY_SECURITY}; ${AUTHORITY_MARC_DECISION}: throw RangeError on invalid RateLimiter options`,
    limits: 'Assumes non-decreasing timestamps.',
  },
  histories: {
    arbitrary: rateLimitWindowArb,
    runs: 100,
    fixedSeeds: [20261215],
    states: ['quota-exhausted-and-retry-after', 'exact-reset-boundary', 'invalid-options-rejected'],
    constructed: [
      {
        name: 'quota-exhausted-and-retry-after',
        enters: ['quota-exhausted-and-retry-after'],
        build: (base): RateLimitWindowHistory => ({
          ...base,
          max: 2,
          windowMs: 10_000,
          startTime: 1000,
          steps: [
            { key: 'A', deltaMs: 0 },
            { key: 'A', deltaMs: 500 },
            { key: 'A', deltaMs: 9499 }, // 1ms before resetAt=11000 -> retryAfterSeconds=1
          ],
        }),
      },
      {
        name: 'exact-reset-boundary',
        enters: ['exact-reset-boundary'],
        build: (base): RateLimitWindowHistory => ({
          ...base,
          max: 1,
          windowMs: 1000,
          startTime: 500,
          steps: [
            { key: 'A', deltaMs: 0 },
            { key: 'A', deltaMs: 999 }, // blocked at 1499
            { key: 'A', deltaMs: 1 }, // exact reset at 1500
          ],
        }),
      },
      {
        name: 'invalid-options-rejected',
        enters: ['invalid-options-rejected'],
        build: (base): RateLimitWindowHistory => ({
          ...base,
          max: 1,
          windowMs: 1000,
          startTime: 0,
          steps: [{ key: 'A', deltaMs: 0 }],
        }),
      },
    ],
  },
  model: (h) => ({
    results: refRunRateLimiter(
      { max: h.max, windowMs: h.windowMs, maxEntries: 100 },
      h.startTime,
      h.steps,
    ),
    defaultNowValid: true,
    expectedInvalidErrors: [
      'RangeError',
      'RangeError',
      'RangeError',
      'RangeError',
      'RangeError',
      'RangeError',
    ],
  }),
  reached: (h) => {
    const s: string[] = ['invalid-options-rejected'];
    const sim = refRunRateLimiter(
      { max: h.max, windowMs: h.windowMs, maxEntries: 100 },
      h.startTime,
      h.steps,
    );
    if (sim.some((r) => !r.allowed)) s.push('quota-exhausted-and-retry-after');
    let now = h.startTime;
    const resets = new Map<string, number>();
    for (let i = 0; i < h.steps.length; i++) {
      now += h.steps[i]!.deltaMs;
      const prev = resets.get(h.steps[i]!.key);
      if (prev !== undefined && now === prev) {
        s.push('exact-reset-boundary');
      }
      resets.set(h.steps[i]!.key, sim[i]!.resetAt);
    }
    return s;
  },
  driver: (h, observe) => {
    try {
      const limiter = createRateLimiter({ max: h.max, windowMs: h.windowMs });
      let now = h.startTime;
      const results: RateLimitResult[] = [];
      for (const step of h.steps) {
        now += step.deltaMs;
        results.push(limiter.consume(step.key, now));
      }
      observe('results', results);

      const defaultClockLimiter = createRateLimiter({ max: 1, windowMs: 60_000 });
      const before = Date.now();
      const defaultRes = defaultClockLimiter.consume('default-clock');
      const after = Date.now();
      observe(
        'defaultNowValid',
        defaultRes.allowed === true &&
          defaultRes.remaining === 0 &&
          defaultRes.resetAt >= before + 60_000 &&
          defaultRes.resetAt <= after + 60_000,
      );

      // Check invalid constructor options eagerly
      const invalidInputs: RateLimiterOptions[] = [
        { max: 0, windowMs: 1000 },
        { max: 1.5, windowMs: 1000 },
        { max: Number.NaN, windowMs: 1000 },
        { max: 2, windowMs: 0 },
        { max: 2, windowMs: 1000, maxEntries: 0 },
        { max: 2, windowMs: 1000, maxEntries: 2.5 },
      ];
      const invalidErrors = invalidInputs.map((opt) => {
        try {
          createRateLimiter(opt);
          return 'no-throw';
        } catch (err) {
          return err instanceof Error ? err.name : typeof err;
        }
      });
      observe('invalidErrors', invalidErrors);
    } catch (err) {
      observe('error', {
        name: err instanceof Error ? err.name : typeof err,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  },
  check: (_h, observations, expected) => {
    const err = getObservation<{ name: string; message: string }>(observations, 'error');
    if (err) {
      return violation(
        'error',
        `RateLimiter threw unexpectedly: ${err.name}: ${err.message}`,
        'rate-limit-window-and-quota',
      );
    }
    return (
      differs(
        'results',
        'rate-limit-window-and-quota',
        getObservation(observations, 'results'),
        expected.results,
        'rate-limit sequence results differ',
      ) ??
      differs(
        'defaultNowValid',
        'rate-limit-window-and-quota',
        getObservation(observations, 'defaultNowValid'),
        expected.defaultNowValid,
        'default Date.now() consume call produced invalid resetAt or quota',
      ) ??
      differs(
        'invalidErrors',
        'rate-limit-window-and-quota',
        getObservation(observations, 'invalidErrors'),
        expected.expectedInvalidErrors,
        'invalid RateLimiter constructor options must throw RangeError',
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: 'rejects wrong retryAfterSeconds',
      law: 'rate-limit-window-and-quota',
      history: { constructed: 'quota-exhausted-and-retry-after' },
      corrupt: (trace) =>
        trace.map((obs) => {
          if (obs.checkpoint !== 'results') return obs;
          const arr = (obs.value as RateLimitResult[]).map((r) =>
            r.allowed ? r : { ...r, retryAfterSeconds: 0 },
          );
          return { checkpoint: obs.checkpoint, value: arr };
        }),
    },
  ],
});

// ---------------------------------------------------------------------------
// Law 3: Strict LRU eviction under IP churn
// ---------------------------------------------------------------------------

interface RateLimitLruHistory {
  max: number;
  windowMs: number;
  maxEntries: number;
  steps: readonly RateLimitStep[];
}

const rateLimitLruArb: fc.Arbitrary<RateLimitLruHistory> = fc.record({
  max: fc.integer({ min: 1, max: 3 }),
  windowMs: fc.constantFrom(1000, 5000),
  maxEntries: fc.integer({ min: 1, max: 3 }),
  steps: fc.array(
    fc.record({
      key: fc.constantFrom('A', 'B', 'C', 'D', 'E'),
      deltaMs: fc.integer({ min: 0, max: 5000 }),
    }),
    { minLength: 4, maxLength: 25 },
  ),
});

oracleProperty({
  id: 'rate-limit-lru-eviction',
  timeout: 15_000,
  owns: ['server/utils/rate-limit.ts'],
  work: { ratio: 1.08 },
  law: {
    statement:
      'For every positive integer max, windowMs, maxEntries, and multi-key consume sequence, tracked entries never exceed maxEntries; at capacity, expired entries are purged first and then the least-recently-used active key is evicted, with allowed hits, expired-key refreshes, and blocked hits all refreshing LRU recency.',
    authority: `${AUTHORITY_SECURITY}, server/utils/rate-limit.ts:62; ${AUTHORITY_MARC_DECISION}: refresh LRU on expired resets and blocked hits`,
    limits: 'Assumes non-decreasing timestamps.',
  },
  histories: {
    arbitrary: rateLimitLruArb,
    runs: 120,
    fixedSeeds: [20261215],
    states: [
      'expired-refresh-before-capacity',
      'blocked-hit-retains-lockout-under-churn',
      'expired-purged-before-active-lru',
    ],
    constructed: [
      {
        name: 'expired-refresh-before-capacity',
        enters: ['expired-refresh-before-capacity'],
        build: (base): RateLimitLruHistory => ({
          ...base,
          max: 2,
          windowMs: 5000,
          maxEntries: 3,
          steps: [
            { key: 'A', deltaMs: 0 }, // t=0, A resetAt=5000
            { key: 'B', deltaMs: 2000 }, // t=2000, B resetAt=7000
            { key: 'A', deltaMs: 3000 }, // t=5000, A expired -> fresh resetAt=10000 (MRU!)
            { key: 'C', deltaMs: 500 }, // t=5500, order=[B, A, C]
            { key: 'D', deltaMs: 500 }, // t=6000, evicts B (not A!)
            { key: 'A', deltaMs: 500 }, // t=6500, A must still be tracked -> remaining=0, resetAt=10000
            { key: 'B', deltaMs: 0 }, // t=6500, B was evicted -> remaining=1, resetAt=11500
          ],
        }),
      },
      {
        name: 'blocked-hit-retains-lockout-under-churn',
        enters: ['blocked-hit-retains-lockout-under-churn'],
        build: (base): RateLimitLruHistory => ({
          ...base,
          max: 1,
          windowMs: 5000,
          maxEntries: 2,
          steps: [
            { key: 'A', deltaMs: 0 }, // t=0, A allowed (count=1)
            { key: 'B', deltaMs: 500 }, // t=500, B allowed, order=[A, B]
            { key: 'A', deltaMs: 500 }, // t=1000, A blocked -> refreshes LRU, order=[B, A]
            { key: 'C', deltaMs: 500 }, // t=1500, evicts B (not A!), order=[A, C]
            { key: 'A', deltaMs: 500 }, // t=2000, A must still be blocked!
          ],
        }),
      },
      {
        name: 'expired-purged-before-active-lru',
        enters: ['expired-purged-before-active-lru'],
        build: (base): RateLimitLruHistory => ({
          ...base,
          max: 2,
          windowMs: 1000,
          maxEntries: 2,
          steps: [
            { key: 'A', deltaMs: 0 }, // t=1000, A.resetAt=2000, order=[A]
            { key: 'B', deltaMs: 500 }, // t=1500, B.resetAt=2500, order=[A, B]
            { key: 'A', deltaMs: 300 }, // t=1800, A moves to MRU (still A.resetAt=2000), order=[B, A]
            { key: 'C', deltaMs: 200 }, // t=2000 === A.resetAt! Expired A is purged (not LRU B!)
            { key: 'B', deltaMs: 100 }, // t=2100, B must still be tracked -> remaining=0, resetAt=2500
          ],
        }),
      },
    ],
  },
  model: (h) => refRunRateLimiter(h, 1000, h.steps),
  reached: (h) => {
    const s: string[] = [];
    if (h.maxEntries === 3 && h.steps.length >= 6) s.push('expired-refresh-before-capacity');
    if (h.max === 1 && h.maxEntries === 2 && h.steps.length >= 5) {
      s.push('blocked-hit-retains-lockout-under-churn');
    }
    if (h.maxEntries === 2 && h.windowMs === 1000 && h.steps.length >= 4) {
      s.push('expired-purged-before-active-lru');
    }
    return s;
  },
  driver: (h, observe) => {
    try {
      const limiter = createRateLimiter({
        max: h.max,
        windowMs: h.windowMs,
        maxEntries: h.maxEntries,
      });
      let now = 1000;
      const results: RateLimitResult[] = [];
      for (const step of h.steps) {
        now += step.deltaMs;
        results.push(limiter.consume(step.key, now));
      }
      observe('results', results);
    } catch (err) {
      observe('error', {
        name: err instanceof Error ? err.name : typeof err,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  },
  check: (_h, observations, expected) => {
    const err = getObservation<{ name: string; message: string }>(observations, 'error');
    if (err) {
      return violation(
        'error',
        `RateLimiter threw unexpectedly: ${err.name}: ${err.message}`,
        'rate-limit-lru-eviction',
      );
    }
    return (
      differs(
        'results',
        'rate-limit-lru-eviction',
        getObservation(observations, 'results'),
        expected,
        'LRU eviction sequence diverged from true LRU model',
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: 'rejects early eviction of refreshed key',
      law: 'rate-limit-lru-eviction',
      history: { constructed: 'expired-refresh-before-capacity' },
      corrupt: (trace) =>
        trace.map((obs) => {
          if (obs.checkpoint !== 'results') return obs;
          const arr = [...(obs.value as RateLimitResult[])];
          const last = arr[5];
          if (last) arr[5] = { ...last, remaining: 1 };
          return { checkpoint: obs.checkpoint, value: arr };
        }),
    },
  ],
});

// ---------------------------------------------------------------------------
// Law 4: Render concurrency cap, FIFO queue, slot release, option validation
// ---------------------------------------------------------------------------

interface ConcurrencyStep {
  kind: 'arrive' | 'syncThrow' | 'resolve' | 'reject';
  slotIdx: number;
}

interface ConcurrencyHistory {
  maxConcurrent: number;
  maxQueue: number | 'default';
  steps: readonly ConcurrencyStep[];
}

const concurrencyHistoryArb: fc.Arbitrary<ConcurrencyHistory> = fc.record({
  maxConcurrent: fc.integer({ min: 1, max: 3 }),
  maxQueue: fc.constantFrom<'default' | number>('default', 0, 1, 2, 3),
  steps: fc.array(
    fc.record({
      kind: fc.constantFrom('arrive', 'arrive', 'syncThrow', 'resolve', 'reject'),
      slotIdx: fc.integer({ min: 0, max: 5 }),
    }),
    { minLength: 1, maxLength: 18 },
  ),
});

interface ConcurrencyTrace {
  snapshots: Array<{ active: number; queued: number }>;
  startedOrder: number[];
  outcomes: Array<{
    id: number;
    status: 'ok' | 'rejected' | 'sync-throw' | 'capacity';
    value?: number;
  }>;
  finalActive: number;
  finalQueued: number;
  invalidErrors: string[];
}

function refRunConcurrency(h: ConcurrencyHistory): ConcurrencyTrace {
  const maxQueue = h.maxQueue === 'default' ? h.maxConcurrent * 4 : h.maxQueue;
  let active = 0;
  const running: number[] = [];
  const queue: Array<{ id: number; isSyncThrow: boolean }> = [];
  const startedOrder: number[] = [];
  const outcomes: ConcurrencyTrace['outcomes'] = [];
  const snapshots: ConcurrencyTrace['snapshots'] = [];
  let nextId = 1;

  const startTask = (id: number, isSyncThrow: boolean) => {
    startedOrder.push(id);
    if (isSyncThrow) {
      outcomes.push({ id, status: 'sync-throw' });
      releaseSlot();
    } else {
      running.push(id);
    }
  };

  const releaseSlot = () => {
    const next = queue.shift();
    if (next) {
      startTask(next.id, next.isSyncThrow);
    } else {
      active -= 1;
    }
  };

  for (const step of h.steps) {
    if (step.kind === 'arrive' || step.kind === 'syncThrow') {
      const id = nextId++;
      const isSyncThrow = step.kind === 'syncThrow';
      if (active < h.maxConcurrent) {
        active += 1;
        startTask(id, isSyncThrow);
      } else if (queue.length >= maxQueue) {
        outcomes.push({ id, status: 'capacity' });
      } else {
        queue.push({ id, isSyncThrow });
      }
    } else if (running.length > 0) {
      const idx = step.slotIdx % running.length;
      const [id] = running.splice(idx, 1);
      outcomes.push(
        step.kind === 'resolve'
          ? { id: id!, status: 'ok', value: id! * 10 + 1 }
          : { id: id!, status: 'rejected' },
      );
      releaseSlot();
    }
    snapshots.push({ active, queued: queue.length });
  }

  while (running.length > 0) {
    const id = running.shift()!;
    outcomes.push({ id, status: 'ok', value: id * 10 + 1 });
    releaseSlot();
  }

  outcomes.sort((a, b) => a.id - b.id);
  return {
    snapshots,
    startedOrder,
    outcomes,
    finalActive: active,
    finalQueued: queue.length,
    invalidErrors: [
      'RangeError',
      'RangeError',
      'RangeError',
      'RangeError',
      'RangeError',
      'RangeError',
    ],
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
}

oracleProperty({
  id: 'concurrency-bounds-and-fifo',
  timeout: 15_000,
  owns: ['server/utils/concurrency.ts'],
  law: {
    statement:
      'For every positive integer maxConcurrent, non-negative integer maxQueue, and interleaved sequence of arrivals, async completions, async rejections, and synchronous throws, activeCount <= maxConcurrent, queuedCount <= maxQueue, overflow immediately rejects with RenderCapacityError, queued tasks run strictly in FIFO order, both counts return to 0 once settled, and invalid constructor options throw RangeError.',
    authority: `${AUTHORITY_SECURITY}; ${AUTHORITY_MARC_DECISION}: throw RangeError on invalid ConcurrencyLimiter options`,
    limits: 'Uses deterministic deferred tasks without wall-clock delays.',
  },
  histories: {
    arbitrary: concurrencyHistoryArb,
    runs: 80,
    fixedSeeds: [20261215],
    states: ['queue-overflow-and-fifo-drain', 'sync-throw-releases-slot', 'zero-queue-mode'],
    constructed: [
      {
        name: 'queue-overflow-and-fifo-drain',
        enters: ['queue-overflow-and-fifo-drain'],
        build: (base): ConcurrencyHistory => ({
          ...base,
          maxConcurrent: 1,
          maxQueue: 2,
          steps: [
            { kind: 'arrive', slotIdx: 0 },
            { kind: 'arrive', slotIdx: 0 },
            { kind: 'arrive', slotIdx: 0 },
            { kind: 'arrive', slotIdx: 0 }, // overflow!
            { kind: 'reject', slotIdx: 0 },
            { kind: 'resolve', slotIdx: 0 },
            { kind: 'resolve', slotIdx: 0 },
          ],
        }),
      },
      {
        name: 'sync-throw-releases-slot',
        enters: ['sync-throw-releases-slot'],
        build: (base): ConcurrencyHistory => ({
          ...base,
          maxConcurrent: 1,
          maxQueue: 2,
          steps: [
            { kind: 'arrive', slotIdx: 0 },
            { kind: 'syncThrow', slotIdx: 0 },
            { kind: 'arrive', slotIdx: 0 },
            { kind: 'resolve', slotIdx: 0 },
            { kind: 'resolve', slotIdx: 0 },
          ],
        }),
      },
      {
        name: 'zero-queue-mode',
        enters: ['zero-queue-mode'],
        build: (base): ConcurrencyHistory => ({
          ...base,
          maxConcurrent: 1,
          maxQueue: 0,
          steps: [
            { kind: 'arrive', slotIdx: 0 },
            { kind: 'arrive', slotIdx: 0 }, // immediate RenderCapacityError
            { kind: 'resolve', slotIdx: 0 },
          ],
        }),
      },
    ],
  },
  model: (h) => refRunConcurrency(h),
  reached: (h) => {
    const s: string[] = [];
    const sim = refRunConcurrency(h);
    if (
      sim.outcomes.some((o) => o.status === 'capacity') &&
      (h.maxQueue === 'default' || h.maxQueue > 0)
    ) {
      s.push('queue-overflow-and-fifo-drain');
    }
    if (sim.outcomes.some((o) => o.status === 'sync-throw')) {
      s.push('sync-throw-releases-slot');
    }
    if (h.maxQueue === 0) {
      s.push('zero-queue-mode');
    }
    return s;
  },
  driver: async (h, observe) => {
    try {
      const limiter = createConcurrencyLimiter({
        maxConcurrent: h.maxConcurrent,
        ...(h.maxQueue !== 'default' ? { maxQueue: h.maxQueue } : {}),
      });

      const running: Array<{
        id: number;
        resolve: (value: number) => void;
        reject: (err: Error) => void;
      }> = [];
      const startedOrder: number[] = [];
      const outcomes: ConcurrencyTrace['outcomes'] = [];
      const snapshots: ConcurrencyTrace['snapshots'] = [];
      const allPromises: Promise<void>[] = [];
      let nextId = 1;

      for (const step of h.steps) {
        if (step.kind === 'arrive') {
          const id = nextId++;
          const p = limiter
            .run(
              () =>
                new Promise<number>((resolve, reject) => {
                  startedOrder.push(id);
                  running.push({ id, resolve, reject });
                }),
            )
            .then(
              (value) => {
                outcomes.push({ id, status: 'ok', value });
              },
              (err) => {
                if (err instanceof RenderCapacityError && err.retryAfterSeconds === 5) {
                  outcomes.push({ id, status: 'capacity' });
                } else {
                  outcomes.push({ id, status: 'rejected' });
                }
              },
            );
          allPromises.push(p);
          await flushMicrotasks();
        } else if (step.kind === 'syncThrow') {
          const id = nextId++;
          const p = limiter
            .run((): Promise<number> => {
              startedOrder.push(id);
              throw new Error(`sync:${id}`);
            })
            .then(
              (value) => {
                outcomes.push({ id, status: 'ok', value });
              },
              (err) => {
                if (err instanceof RenderCapacityError) {
                  outcomes.push({ id, status: 'capacity' });
                } else {
                  outcomes.push({ id, status: 'sync-throw' });
                }
              },
            );
          allPromises.push(p);
          await flushMicrotasks();
        } else if (running.length > 0) {
          const idx = step.slotIdx % running.length;
          const [entry] = running.splice(idx, 1);
          if (step.kind === 'resolve') {
            entry!.resolve(entry!.id * 10 + 1);
          } else {
            entry!.reject(new Error(`fail:${entry!.id}`));
          }
          await flushMicrotasks();
        }

        snapshots.push({ active: limiter.activeCount, queued: limiter.queuedCount });
      }

      while (running.length > 0) {
        const entry = running.shift()!;
        entry.resolve(entry.id * 10 + 1);
        await flushMicrotasks();
      }
      await Promise.all(allPromises);
      outcomes.sort((a, b) => a.id - b.id);

      const invalidInputs: ConcurrencyLimiterOptions[] = [
        { maxConcurrent: 0 },
        { maxConcurrent: -2 },
        { maxConcurrent: 1.5 },
        { maxConcurrent: Number.NaN },
        { maxConcurrent: 2, maxQueue: -1 },
        { maxConcurrent: 2, maxQueue: 1.5 },
      ];
      const invalidErrors = invalidInputs.map((opt) => {
        try {
          createConcurrencyLimiter(opt);
          return 'no-throw';
        } catch (err) {
          return err instanceof Error ? err.name : typeof err;
        }
      });

      observe('trace', {
        snapshots,
        startedOrder,
        outcomes,
        finalActive: limiter.activeCount,
        finalQueued: limiter.queuedCount,
        invalidErrors,
      } satisfies ConcurrencyTrace);
    } catch (err) {
      observe('error', {
        name: err instanceof Error ? err.name : typeof err,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  },
  check: (_h, observations, expected) => {
    const err = getObservation<{ name: string; message: string }>(observations, 'error');
    if (err) {
      return violation(
        'error',
        `ConcurrencyLimiter threw unexpectedly: ${err.name}: ${err.message}`,
        'concurrency-bounds-and-fifo',
      );
    }
    return (
      differs(
        'trace',
        'concurrency-bounds-and-fifo',
        getObservation(observations, 'trace'),
        expected,
        'concurrency trace differs from FIFO semaphore model',
      ) ?? pass
    );
  },
  calibrations: [
    {
      name: 'rejects leaked activeCount after all tasks settle',
      law: 'concurrency-bounds-and-fifo',
      history: { constructed: 'queue-overflow-and-fifo-drain' },
      corrupt: (trace) =>
        trace.map((obs) => {
          if (obs.checkpoint !== 'trace') return obs;
          const v = obs.value as ConcurrencyTrace;
          return { checkpoint: obs.checkpoint, value: { ...v, finalActive: 1 } };
        }),
    },
  ],
});
