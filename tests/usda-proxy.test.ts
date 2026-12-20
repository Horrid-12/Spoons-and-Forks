import assert from 'node:assert/strict';
import {
  BREAKER_DEFAULT_SECONDS,
  EMPTY_TTL_SECONDS,
  MAX_PAGE_SIZE,
  MAX_QUERY_LENGTH,
  RATE_LIMIT_PER_HOUR,
  SUCCESS_TTL_SECONDS,
  USDA_ENDPOINT,
  cacheKeyFor,
  createUsdaSearchHandler,
  fetchUsdaUpstream,
  normalizeUsdaFoods,
  validateUsdaSearchBody,
  type CacheClaim,
  type UsdaCacheStore,
  type UsdaFood,
  type UsdaSearchDeps,
  type UsdaSearchParams,
} from '../supabase/functions/usda-search/core';
import { createUsdaProvider, UsdaProxyError, type UsdaProxyFetcher } from '../src/lib/nutrition/providers/usda';
import { resolveFood } from '../src/lib/nutrition/resolve';
import type { NutritionProvider, ResolveContext, SourceCandidate } from '../src/lib/nutrition/types';
import { DEFAULT_SETTINGS } from '../src/lib/defaults';
import { DEFAULT_GROQ_MODEL } from '../src/lib/ai';
import { mergeRemoteSettings, stripUsdaKey, toSyncPayload } from '../src/lib/settingsSync';

let passed = 0;
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve().then(fn).then(() => { passed++; console.log(`ok - ${name}`); });
}

const SECRET = 'shared-usda-secret-key-xyz';
const NOW = Date.UTC(2026, 5, 1);

const bananaFood: UsdaFood = {
  fdcId: 173944,
  description: 'Bananas, raw',
  dataType: 'SR Legacy',
  publishedDate: '2019-04-01',
  marketCountry: 'United States',
  foodMeasures: [{ disseminationText: '1 medium', gramWeight: 118, rank: 1 }],
  foodNutrients: [
    { nutrientNumber: '208', nutrientName: 'Energy', unitName: 'KCAL', value: 89 },
    { nutrientNumber: '203', nutrientName: 'Protein', unitName: 'G', value: 1.09 },
    { nutrientNumber: '205', nutrientName: 'Carbohydrate', unitName: 'G', value: 22.84 },
    { nutrientNumber: '204', nutrientName: 'Total lipid (fat)', unitName: 'G', value: 0.33 },
  ],
};

class FakeCache implements UsdaCacheStore {
  rows = new Map<string, { state: 'pending' | 'ready'; foods: UsdaFood[]; isEmpty: boolean }>();
  storeCalls: Array<{ key: string; query: string; dataTypes: string[]; foods: UsdaFood[]; isEmpty: boolean }> = [];
  releaseCalls: string[] = [];

  async claim(key: string): Promise<CacheClaim> {
    const row = this.rows.get(key);
    if (row?.state === 'ready') return { status: 'hit', foods: row.foods };
    if (row?.state === 'pending') return { status: 'pending' };
    this.rows.set(key, { state: 'pending', foods: [], isEmpty: false });
    return { status: 'claimed' };
  }

  async store(key: string, query: string, dataTypes: string[], foods: UsdaFood[], isEmpty: boolean): Promise<void> {
    this.rows.set(key, { state: 'ready', foods, isEmpty });
    this.storeCalls.push({ key, query, dataTypes, foods, isEmpty });
  }

  async release(key: string): Promise<void> {
    this.releaseCalls.push(key);
    if (this.rows.get(key)?.state === 'pending') this.rows.delete(key);
  }
}

function makeRateLimiter(limit = RATE_LIMIT_PER_HOUR) {
  const counts = new Map<string, number>();
  const calls: string[] = [];
  return {
    calls,
    async consume(userId: string) {
      calls.push(userId);
      const next = (counts.get(userId) ?? 0) + 1;
      counts.set(userId, next);
      if (next <= limit) return { allowed: true, remaining: limit - next };
      return { allowed: false, remaining: 0, retryAfterSeconds: 120 };
    },
  };
}

function makeBreaker() {
  let openUntil = 0;
  const opened: number[] = [];
  return {
    opened,
    async check() {
      const remaining = openUntil - Date.now();
      if (remaining > 0) return { open: true, retryAfterSeconds: Math.ceil(remaining / 1000) };
      return { open: false };
    },
    async open(seconds: number) {
      opened.push(seconds);
      openUntil = Date.now() + seconds * 1000;
    },
  };
}

function makeHandler(overrides: Partial<UsdaSearchDeps> & { apiKey?: string } = {}) {
  const cache = (overrides.cache as FakeCache | undefined) ?? new FakeCache();
  const rateLimit = overrides.rateLimit ?? makeRateLimiter();
  const breaker = overrides.breaker ?? makeBreaker();
  let upstreamCalls = 0;
  const upstreamParams: UsdaSearchParams[] = [];
  const fetchUpstream: UsdaSearchDeps['fetchUpstream'] = async (params, apiKey) => {
    upstreamCalls++;
    upstreamParams.push(params);
    if (overrides.fetchUpstream) return overrides.fetchUpstream(params, apiKey);
    return { kind: 'ok', foods: [bananaFood] };
  };
  const deps: UsdaSearchDeps = {
    apiKey: overrides.apiKey ?? SECRET,
    authenticate: overrides.authenticate ?? (async (req) => {
      const auth = req.headers.get('Authorization') ?? '';
      return auth === 'Bearer valid-token' ? { userId: 'user-1' } : null;
    }),
    cache,
    rateLimit,
    breaker,
    fetchUpstream,
    sleep: overrides.sleep,
    waitAttempts: overrides.waitAttempts ?? 2,
    waitIntervalMs: overrides.waitIntervalMs ?? 1,
  };
  return {
    handler: createUsdaSearchHandler(deps),
    cache,
    rateLimit,
    breaker,
    upstreamCalls: () => upstreamCalls,
    upstreamParams,
  };
}

function searchRequest(body: unknown, token: string | null = 'valid-token', method = 'POST'): Request {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (method !== 'GET') headers['Content-Type'] = 'application/json';
  return new Request('https://project.supabase.co/functions/v1/usda-search', {
    method,
    headers,
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });
}

function mockResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  const ok = status >= 200 && status < 300;
  return {
    ok,
    status,
    headers: new Headers(headers),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

async function withFetch<T>(handler: (url: string, init?: RequestInit) => Promise<Response>, fn: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => handler(String(input), init)) as typeof fetch;
  try { return await fn(); } finally { globalThis.fetch = original; }
}

const baseCtx = (over: Partial<ResolveContext> = {}): ResolveContext => ({
  now: () => NOW, disableAi: true, timeoutMs: 500, ...over,
});

function fallbackCandidate(over: Partial<SourceCandidate> = {}): SourceCandidate {
  return {
    id: 'fallback',
    sourceName: 'Fallback source',
    sourceUrl: 'https://example.org/item',
    sourceType: 'nutrition-db',
    retrievedAt: NOW,
    matchedFood: 'Banana',
    nutrition: { calories: 100, protein: 1, carbohydrates: 23, fat: 0.3 },
    basis: '100g',
    serving: { grams: 100 },
    servingWeightGrams: 100,
    exactness: 'exact',
    ...over,
  };
}

function fallbackProvider(candidates: SourceCandidate[] = [fallbackCandidate()]): NutritionProvider {
  return {
    id: 'fallback',
    sourceType: 'nutrition-db',
    supports: () => true,
    async lookup() { return candidates; },
  };
}

// --- Edge Function: validation/auth -------------------------------------------------

await check('edge: rejects unauthenticated requests and non-POST methods', async () => {
  const { handler, upstreamCalls } = makeHandler();
  const noAuth = await handler(searchRequest({ query: 'banana' }, null));
  assert.equal(noAuth.status, 401);
  const badAuth = await handler(searchRequest({ query: 'banana' }, 'bad-token'));
  assert.equal(badAuth.status, 401);
  const get = await handler(searchRequest({ query: 'banana' }, 'valid-token', 'GET'));
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('Allow'), 'POST');
  assert.equal(upstreamCalls(), 0);
});

await check('edge: validates allowlisted params, query length and pageSize cap', async () => {
  const { handler, upstreamCalls, upstreamParams } = makeHandler();
  for (const bad of [
    { query: '' },
    { query: 'x'.repeat(MAX_QUERY_LENGTH + 1) },
    { query: 'banana', pageSize: 0 },
    { query: 'banana', pageSize: 9 },
    { query: 'banana', pageSize: 2.5 },
    { query: 'banana', dataTypes: [] },
    { query: 'banana', dataTypes: ['Not A Type'] },
    { query: 'banana', apiKey: 'leak' },
    { query: 'banana', url: 'https://evil.example' },
    { query: 42 },
  ]) {
    const res = await handler(searchRequest(bad));
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.equal((await res.json() as { error: string }).error, 'invalid_request');
  }
  const ok = await handler(searchRequest({
    query: '  BANANA   raw ',
    dataTypes: ['SR Legacy', 'Foundation', 'SR Legacy'],
    pageSize: 8,
  }));
  assert.equal(ok.status, 200);
  assert.deepEqual(upstreamParams[0], {
    query: 'banana raw',
    dataTypes: ['Foundation', 'SR Legacy'],
    pageSize: 8,
  });
  assert.equal(upstreamCalls(), 1);
});

await check('edge: missing server key fails closed without upstream call', async () => {
  const { handler, upstreamCalls } = makeHandler({ apiKey: '' });
  const res = await handler(searchRequest({ query: 'banana' }));
  assert.equal(res.status, 500);
  assert.equal((await res.json() as { error: string }).error, 'server_misconfigured');
  assert.equal(upstreamCalls(), 0);
});

// --- Edge Function: cache -----------------------------------------------------------

await check('edge: cache miss stores result; cache hit skips upstream and rate limit', async () => {
  const { handler, cache, rateLimit, upstreamCalls } = makeHandler();
  const first = await handler(searchRequest({ query: 'Banana', dataTypes: ['SR Legacy'], pageSize: 8 }));
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('X-Usda-Cache'), 'miss');
  assert.equal((await first.json() as { foods: UsdaFood[] }).foods[0].fdcId, 173944);
  assert.equal(upstreamCalls(), 1);
  assert.equal(rateLimit.calls.length, 1);
  assert.equal(cache.storeCalls.length, 1);
  assert.equal(cache.storeCalls[0].isEmpty, false);

  const second = await handler(searchRequest({ query: '  banana ', dataTypes: ['SR Legacy'], pageSize: 4 }));
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('X-Usda-Cache'), 'hit');
  assert.equal(upstreamCalls(), 1);
  assert.equal(rateLimit.calls.length, 1);
});

await check('edge: empty results use a shorter negative-cache TTL and are cached', async () => {
  assert.equal(SUCCESS_TTL_SECONDS, 180 * 24 * 60 * 60);
  assert.ok(EMPTY_TTL_SECONDS > 0 && EMPTY_TTL_SECONDS < SUCCESS_TTL_SECONDS);
  const { handler, cache, rateLimit, upstreamCalls } = makeHandler({
    fetchUpstream: async () => ({ kind: 'ok', foods: [] }),
  });
  const first = await handler(searchRequest({ query: 'nonexistent food xyz', dataTypes: ['SR Legacy'] }));
  assert.equal(first.status, 200);
  assert.deepEqual((await first.json() as { foods: UsdaFood[] }).foods, []);
  assert.equal(cache.storeCalls[0].isEmpty, true);
  const second = await handler(searchRequest({ query: 'nonexistent food xyz', dataTypes: ['SR Legacy'] }));
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('X-Usda-Cache'), 'hit');
  assert.equal(upstreamCalls(), 1);
  assert.equal(rateLimit.calls.length, 1);
});

await check('edge: concurrent misses share one upstream request', async () => {
  let releaseUpstream!: () => void;
  const gate = new Promise<void>(resolve => { releaseUpstream = resolve; });
  let calls = 0;
  const { handler, rateLimit } = makeHandler({
    fetchUpstream: async () => {
      calls++;
      await gate;
      return { kind: 'ok', foods: [bananaFood] };
    },
    waitAttempts: 100,
    waitIntervalMs: 2,
  });
  const firstPromise = handler(searchRequest({ query: 'banana', dataTypes: ['SR Legacy'] }));
  await new Promise(resolve => setTimeout(resolve, 5));
  const secondPromise = handler(searchRequest({ query: 'banana', dataTypes: ['SR Legacy'] }));
  await new Promise(resolve => setTimeout(resolve, 10));
  releaseUpstream();
  const [first, second] = await Promise.all([firstPromise, secondPromise]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const headers = [first.headers.get('X-Usda-Cache'), second.headers.get('X-Usda-Cache')].sort();
  assert.deepEqual(headers, ['hit', 'miss']);
  assert.equal(calls, 1);
  assert.equal(rateLimit.calls.length, 1);
});

// --- Edge Function: rate limit, breaker, failures -----------------------------------

await check('edge: atomic per-user rate limit allows 60 uncached lookups then returns 429', async () => {
  assert.equal(RATE_LIMIT_PER_HOUR, 60);
  const { handler, upstreamCalls } = makeHandler({ waitAttempts: 1 });
  for (let i = 0; i < 60; i++) {
    const res = await handler(searchRequest({ query: `food ${i}`, dataTypes: ['SR Legacy'] }));
    assert.equal(res.status, 200, `lookup ${i}`);
  }
  assert.equal(upstreamCalls(), 60);
  const blocked = await handler(searchRequest({ query: 'food 60', dataTypes: ['SR Legacy'] }));
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json() as { error: string }).error, 'rate_limited');
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
  assert.equal(upstreamCalls(), 60);
  // Cached results remain available even after the user's uncached quota is exhausted.
  const cached = await handler(searchRequest({ query: 'food 0', dataTypes: ['SR Legacy'] }));
  assert.equal(cached.status, 200);
  assert.equal(cached.headers.get('X-Usda-Cache'), 'hit');
  assert.equal(upstreamCalls(), 60);
});

await check('edge: upstream 429 opens global breaker and later requests fail fast', async () => {
  const breaker = makeBreaker();
  let calls = 0;
  const { handler, cache, rateLimit } = makeHandler({
    breaker,
    fetchUpstream: async () => {
      calls++;
      return { kind: 'rate_limited', retryAfterSeconds: 120 };
    },
  });
  const first = await handler(searchRequest({ query: 'banana', dataTypes: ['SR Legacy'] }));
  assert.equal(first.status, 429);
  assert.equal((await first.json() as { error: string }).error, 'usda_rate_limited');
  assert.equal(first.headers.get('Retry-After'), '120');
  assert.deepEqual(breaker.opened, [120]);
  assert.equal(cache.releaseCalls.length, 1);
  assert.equal(rateLimit.calls.length, 1);

  const second = await handler(searchRequest({ query: 'apple', dataTypes: ['SR Legacy'] }));
  assert.equal(second.status, 429);
  assert.equal((await second.json() as { error: string; reason: string }).reason, 'circuit_open');
  assert.equal(calls, 1);
  assert.equal(rateLimit.calls.length, 1); // breaker-open requests do not consume user quota
  assert.equal(cache.releaseCalls.length, 2);
});

await check('edge: upstream errors fail cleanly without leaking the key or caching failure', async () => {
  const logs: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  const originalWarn = console.warn;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  console.error = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  console.warn = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const { handler, cache } = makeHandler({
      fetchUpstream: async () => ({ kind: 'error', status: 503 }),
    });
    const res = await handler(searchRequest({ query: 'banana', dataTypes: ['SR Legacy'] }));
    assert.equal(res.status, 502);
    const body = await res.text();
    assert.equal(JSON.parse(body).error, 'usda_upstream_error');
    assert.equal(body.includes(SECRET), false);
    assert.equal(cache.releaseCalls.length, 1);
    assert.equal(cache.storeCalls.length, 0);

    const throwing = makeHandler({ fetchUpstream: async () => { throw new Error(`boom ${SECRET}`); } });
    const res2 = await throwing.handler(searchRequest({ query: 'apple', dataTypes: ['SR Legacy'] }));
    assert.equal(res2.status, 502);
    const body2 = await res2.text();
    assert.equal(body2.includes(SECRET), false);
    assert.equal(logs.join('\n').includes(SECRET), false);
  } finally {
    console.log = originalLog;
    console.error = originalError;
    console.warn = originalWarn;
  }
});

await check('edge: validation/rate-limit/auth responses never include the shared key', async () => {
  const { handler } = makeHandler({ rateLimit: makeRateLimiter(0) });
  const responses = await Promise.all([
    handler(searchRequest({ query: 'banana', dataTypes: ['SR Legacy'] })),
    handler(searchRequest({ query: 'banana', dataTypes: ['bad'] })),
    handler(searchRequest({ query: 'banana' }, null)),
    handler(searchRequest({ query: 'banana', apiKey: SECRET })),
  ]);
  for (const res of responses) {
    const text = await res.text();
    assert.equal(text.includes(SECRET), false);
  }
});

await check('edge: fixed upstream endpoint, normalized response, retry-after parsing', async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const result = await fetchUsdaUpstream(
    { query: 'banana', dataTypes: ['Foundation', 'SR Legacy'], pageSize: 8 },
    SECRET,
    {
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        requests.push({ url: String(url), init });
        return mockResponse({ foods: [{ ...bananaFood, unknownSecretField: SECRET }] });
      }) as typeof fetch,
    },
  );
  assert.equal(result.kind, 'ok');
  assert.equal(requests.length, 1);
  const url = new URL(requests[0].url);
  assert.equal(`${url.origin}${url.pathname}`, USDA_ENDPOINT);
  assert.equal(url.searchParams.get('api_key'), SECRET);
  assert.equal(url.searchParams.get('query'), null);
  assert.equal(url.searchParams.get('dataType'), null);
  assert.equal(requests[0].init?.method, 'POST');
  assert.deepEqual(JSON.parse(String(requests[0].init?.body)), {
    query: 'banana',
    pageSize: 8,
    dataType: ['Foundation', 'SR Legacy'],
  });
  if (result.kind === 'ok') {
    assert.equal('unknownSecretField' in result.foods[0], false);
  }
  assert.equal(JSON.stringify(result).includes(SECRET), false);

  const limited = await fetchUsdaUpstream(
    { query: 'banana', dataTypes: ['SR Legacy'], pageSize: 8 },
    SECRET,
    { fetchImpl: (async () => mockResponse({}, 429, { 'Retry-After': '120' })) as typeof fetch },
  );
  assert.deepEqual(limited, { kind: 'rate_limited', retryAfterSeconds: 120 });

  const failed = await fetchUsdaUpstream(
    { query: 'banana', dataTypes: ['SR Legacy'], pageSize: 8 },
    SECRET,
    { fetchImpl: (async () => mockResponse({ error: SECRET }, 500)) as typeof fetch },
  );
  assert.deepEqual(failed, { kind: 'error', status: 500 });
  assert.equal(JSON.stringify(failed).includes(SECRET), false);

  const thrown = await fetchUsdaUpstream(
    { query: 'banana', dataTypes: ['SR Legacy'], pageSize: 8 },
    SECRET,
    { fetchImpl: (async () => { throw new Error(`network ${SECRET}`); }) as typeof fetch },
  );
  assert.deepEqual(thrown, { kind: 'error' });
  assert.equal(JSON.stringify(thrown).includes(SECRET), false);
});

await check('edge: validation helper defaults and cache key normalization', () => {
  const parsed = validateUsdaSearchBody({ query: '  Dal   Tadka ' });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.params.query, 'dal tadka');
  assert.equal(parsed.params.pageSize, MAX_PAGE_SIZE);
  assert.equal(parsed.params.dataTypes.length, 4);
  assert.equal(cacheKeyFor(parsed.params), 'usda:v1|dal tadka|Branded,Foundation,SR Legacy,Survey (FNDDS)');
  assert.equal(normalizeUsdaFoods(null).length, 0);
  assert.equal(normalizeUsdaFoods([{ description: 'missing id' }]).length, 0);
  assert.equal(BREAKER_DEFAULT_SECONDS, 300);
});

// --- Client proxy and fallback -------------------------------------------------------

await check('client: signed-in proxy works without a personal key and receives allowlisted params only', async () => {
  const requests: Array<Record<string, unknown>> = [];
  const proxy: UsdaProxyFetcher = async (request) => {
    requests.push(request as unknown as Record<string, unknown>);
    return [bananaFood];
  };
  let directCalls = 0;
  await withFetch(async () => {
    directCalls++;
    return mockResponse({ foods: [] });
  }, async () => {
    const r = await resolveFood('Banana', baseCtx({
      providers: [createUsdaProvider({ proxy })],
    }));
    assert.equal(r.selected?.calories, 105);
    assert.equal(r.selected?.evidence.sourceType, 'government-db');
  });
  assert.equal(directCalls, 0);
  assert.ok(requests.length >= 1);
  for (const request of requests) {
    assert.deepEqual(Object.keys(request).sort(), ['dataTypes', 'pageSize', 'query']);
    assert.equal('apiKey' in request, false);
    assert.equal(JSON.stringify(request).includes('personal-key'), false);
  }
});

await check('client: signed-out skips USDA and keeps fallback providers', async () => {
  let directCalls = 0;
  const proxy: UsdaProxyFetcher = async () => null;
  await withFetch(async () => {
    directCalls++;
    return mockResponse({ foods: [] });
  }, async () => {
    const r = await resolveFood('Banana', baseCtx({
      providers: [createUsdaProvider({ proxy }), fallbackProvider()],
    }));
    assert.equal(r.selected?.calories, 100);
    assert.equal(r.selected?.evidence.sourceType, 'nutrition-db');
    assert.equal(r.unresolved, false);
  });
  assert.equal(directCalls, 0);
});

await check('client: proxy 429 is not retried and fallback providers still resolve', async () => {
  let proxyCalls = 0;
  const proxy: UsdaProxyFetcher = async () => {
    proxyCalls++;
    throw new UsdaProxyError('USDA shared lookup rate limited (HTTP 429)', 429, 60);
  };
  await withFetch(async () => {
    throw new Error('client must not call USDA directly');
  }, async () => {
    const r = await resolveFood('Banana', baseCtx({
      providers: [createUsdaProvider({ proxy }), fallbackProvider()],
    }));
    assert.equal(r.selected?.calories, 100);
    assert.equal(r.selected?.evidence.sourceType, 'nutrition-db');
    const usdaStatus = r.providerStatus?.find(s => s.provider === 'usda');
    assert.equal(usdaStatus?.ok, false);
    assert.match(usdaStatus?.error ?? '', /429/);
  });
  assert.equal(proxyCalls, 1);
});

await check('client: proxy success sends no DEMO_KEY or personal key', async () => {
  const seen: string[] = [];
  const proxy: UsdaProxyFetcher = async (request) => {
    seen.push(JSON.stringify(request));
    return [bananaFood];
  };
  const provider = createUsdaProvider({ proxy });
  const id = {
    original: 'Banana', foodName: 'Banana', entitySource: 'none' as const,
    category: 'generic' as const, preparation: 'unknown' as const,
    variants: [], quantity: 1, unit: 'piece' as const, quantityExplicit: false,
    searchTerms: ['Banana'], ambiguities: [],
  };
  const out = await provider.lookup(id, new AbortController().signal, baseCtx());
  assert.ok(out.length > 0);
  assert.equal(seen.some(s => s.includes('DEMO_KEY')), false);
});

// --- Settings sync security ----------------------------------------------------------

await check('settings: GPT-OSS 120B is default and local model choice survives remote merges', () => {
  assert.equal(DEFAULT_GROQ_MODEL, 'openai/gpt-oss-120b');
  assert.equal(DEFAULT_SETTINGS.groqModel, 'openai/gpt-oss-120b');
  const local = {
    ...DEFAULT_SETTINGS,
    groqModel: 'qwen/qwen3.8-27b',
    geminiModel: 'gemini-3.8-flash',
    aiProvider: 'gemini' as const,
  };
  const remote = {
    ...DEFAULT_SETTINGS,
    groqModel: 'openai/gpt-oss-20b',
    geminiModel: 'gemini-4-hydrogen',
    aiProvider: 'groq' as const,
  };
  const merged = mergeRemoteSettings(remote, local);
  assert.equal(merged.groqModel, 'qwen/qwen3.8-27b');
  assert.equal(merged.geminiModel, 'gemini-3.8-flash');
  assert.equal(merged.aiProvider, 'gemini');
});

await check('settings: sync payload strips legacy usdaApiKey and local palette', () => {
  const local = {
    ...DEFAULT_SETTINGS,
    accentColor: '#111111',
    bgColor: '#222222',
    cardColor: '#333333',
    fontColor: '#444444',
    usdaApiKey: 'local-usda-key',
    groqApiKey: 'local-groq-key',
    geminiApiKey: 'local-gemini-key',
  } as typeof DEFAULT_SETTINGS;
  const payload = toSyncPayload(local);
  assert.equal('usdaApiKey' in payload, false);
  assert.equal('accentColor' in payload, false);
  assert.equal('bgColor' in payload, false);
  assert.equal('cardColor' in payload, false);
  assert.equal('fontColor' in payload, false);
  assert.equal(payload.groqApiKey, 'local-groq-key');
  assert.equal(JSON.stringify(payload).includes('local-usda-key'), false);

  const stripped = stripUsdaKey({ usdaApiKey: 'secret', keep: 1 } as Record<string, unknown>);
  assert.deepEqual(stripped, { keep: 1 });

  const remote = {
    ...DEFAULT_SETTINGS,
    usdaApiKey: 'remote-usda-key',
    groqApiKey: 'remote-groq-key',
    dayStartHour: 9,
    accentColor: '#999999',
    themeMode: 'dark' as const,
  } as typeof DEFAULT_SETTINGS;
  const merged = mergeRemoteSettings(remote, local);
  assert.equal('usdaApiKey' in merged, false);
  assert.equal(merged.groqApiKey, 'local-groq-key');
  assert.equal(merged.geminiApiKey, 'local-gemini-key');
  assert.equal(merged.dayStartHour, 9);
  assert.equal(merged.accentColor, '#111111');
  assert.equal(merged.themeMode, local.themeMode);
  assert.equal(JSON.stringify(merged).includes('usda'), false);
});

await check('settings: merge keeps local custom targets and day start', () => {
  const local = {
    ...DEFAULT_SETTINGS,
    dayStartHour: 4,
    targets: { calories: 2000, protein: 120, carbs: 220, fat: 70 },
  };
  const remote = {
    ...DEFAULT_SETTINGS,
    dayStartHour: 9,
    targets: { calories: 3000, protein: 180, carbs: 350, fat: 100 },
  };
  const merged = mergeRemoteSettings(remote, local);
  assert.equal(merged.dayStartHour, 4);
  assert.deepEqual(merged.targets, local.targets);
});

console.log(`\n${passed} checks passed`);
