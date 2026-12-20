// Shared USDA FoodData Central proxy logic.
// Runtime-agnostic so the Deno entry point and Node tests exercise the same code.

export const USDA_ENDPOINT = 'https://api.nal.usda.gov/fdc/v1/foods/search';
export const USDA_DATA_TYPES = ['Branded', 'Survey (FNDDS)', 'Foundation', 'SR Legacy'] as const;
export type UsdaDataType = (typeof USDA_DATA_TYPES)[number];

export const MAX_QUERY_LENGTH = 200;
export const MAX_PAGE_SIZE = 8;
export const DEFAULT_PAGE_SIZE = 8;
export const SUCCESS_TTL_SECONDS = 180 * 24 * 60 * 60;
export const EMPTY_TTL_SECONDS = 24 * 60 * 60;
export const RATE_LIMIT_PER_HOUR = 60;
export const BREAKER_DEFAULT_SECONDS = 300;
export const BREAKER_MAX_SECONDS = 900;

export interface UsdaMeasure {
  disseminationText?: string;
  gramWeight?: number;
  rank?: number;
}

export interface UsdaNutrient {
  nutrientNumber?: string;
  nutrientName?: string;
  unitName?: string;
  value?: number;
}

/** Same shape consumed by the client USDA provider. */
export interface UsdaFood {
  fdcId?: number;
  description?: string;
  dataType?: string;
  brandName?: string;
  brandOwner?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
  marketCountry?: string;
  publishedDate?: string;
  foodMeasures?: UsdaMeasure[];
  foodNutrients?: UsdaNutrient[];
}

export interface UsdaSearchParams {
  query: string;
  dataTypes: UsdaDataType[];
  pageSize: number;
}

export type ValidationResult =
  | { ok: true; params: UsdaSearchParams }
  | { ok: false; error: string };

const ALLOWED_BODY_KEYS = new Set(['query', 'dataTypes', 'pageSize']);
const ALLOWED_DATA_TYPES = new Set<string>(USDA_DATA_TYPES);

export function normalizeQuery(raw: string): string {
  return raw.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function validateUsdaSearchBody(body: unknown): ValidationResult {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, error: 'body must be a JSON object' };
  }
  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_BODY_KEYS.has(key)) return { ok: false, error: `parameter not allowed: ${key}` };
  }

  if (typeof record.query !== 'string') return { ok: false, error: 'query is required' };
  if (record.query.trim().length > MAX_QUERY_LENGTH) {
    return { ok: false, error: `query exceeds ${MAX_QUERY_LENGTH} characters` };
  }
  const query = normalizeQuery(record.query);
  if (!query) return { ok: false, error: 'query is required' };
  if (query.length > MAX_QUERY_LENGTH) {
    return { ok: false, error: `query exceeds ${MAX_QUERY_LENGTH} characters` };
  }

  let dataTypes: UsdaDataType[];
  if (record.dataTypes === undefined) {
    dataTypes = [...USDA_DATA_TYPES].sort();
  } else {
    if (!Array.isArray(record.dataTypes) || record.dataTypes.length === 0) {
      return { ok: false, error: 'dataTypes must be a non-empty array' };
    }
    if (record.dataTypes.length > USDA_DATA_TYPES.length) {
      return { ok: false, error: 'too many dataTypes' };
    }
    const seen = new Set<string>();
    for (const value of record.dataTypes) {
      if (typeof value !== 'string' || !ALLOWED_DATA_TYPES.has(value)) {
        return { ok: false, error: 'dataType not allowed' };
      }
      seen.add(value);
    }
    dataTypes = [...seen].sort() as UsdaDataType[];
  }

  let pageSize = DEFAULT_PAGE_SIZE;
  if (record.pageSize !== undefined) {
    if (typeof record.pageSize !== 'number' || !Number.isInteger(record.pageSize)) {
      return { ok: false, error: 'pageSize must be an integer' };
    }
    if (record.pageSize < 1 || record.pageSize > MAX_PAGE_SIZE) {
      return { ok: false, error: `pageSize must be between 1 and ${MAX_PAGE_SIZE}` };
    }
    pageSize = record.pageSize;
  }

  return { ok: true, params: { query, dataTypes, pageSize } };
}

export function cacheKeyFor(params: UsdaSearchParams): string {
  return `usda:v1|${params.query}|${params.dataTypes.join(',')}`;
}

const safeString = (value: unknown, max = 500): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
};

const safeNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** Keep only the fields the client consumes; drop unknown upstream data. */
export function normalizeUsdaFoods(raw: unknown): UsdaFood[] {
  if (!Array.isArray(raw)) return [];
  const foods: UsdaFood[] = [];
  for (const entry of raw.slice(0, 50)) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as Record<string, unknown>;
    const fdcId = safeNumber(item.fdcId);
    const description = safeString(item.description);
    if (fdcId === undefined || !Number.isInteger(fdcId) || !description) continue;

    const food: UsdaFood = { fdcId, description };
    const dataType = safeString(item.dataType, 100);
    if (dataType !== undefined) food.dataType = dataType;
    const brandName = safeString(item.brandName, 200);
    if (brandName !== undefined) food.brandName = brandName;
    const brandOwner = safeString(item.brandOwner, 200);
    if (brandOwner !== undefined) food.brandOwner = brandOwner;
    const servingSize = safeNumber(item.servingSize);
    if (servingSize !== undefined) food.servingSize = servingSize;
    const servingSizeUnit = safeString(item.servingSizeUnit, 50);
    if (servingSizeUnit !== undefined) food.servingSizeUnit = servingSizeUnit;
    const household = safeString(item.householdServingFullText, 200);
    if (household !== undefined) food.householdServingFullText = household;
    const country = safeString(item.marketCountry, 100);
    if (country !== undefined) food.marketCountry = country;
    const publishedDate = safeString(item.publishedDate, 50);
    if (publishedDate !== undefined) food.publishedDate = publishedDate;

    if (Array.isArray(item.foodMeasures)) {
      const measures: UsdaMeasure[] = [];
      for (const rawMeasure of item.foodMeasures.slice(0, 20)) {
        if (typeof rawMeasure !== 'object' || rawMeasure === null) continue;
        const m = rawMeasure as Record<string, unknown>;
        const measure: UsdaMeasure = {};
        const text = safeString(m.disseminationText, 200);
        if (text !== undefined) measure.disseminationText = text;
        const grams = safeNumber(m.gramWeight);
        if (grams !== undefined) measure.gramWeight = grams;
        const rank = safeNumber(m.rank);
        if (rank !== undefined) measure.rank = rank;
        if (Object.keys(measure).length > 0) measures.push(measure);
      }
      if (measures.length > 0) food.foodMeasures = measures;
    }

    if (Array.isArray(item.foodNutrients)) {
      const nutrients: UsdaNutrient[] = [];
      for (const rawNutrient of item.foodNutrients.slice(0, 100)) {
        if (typeof rawNutrient !== 'object' || rawNutrient === null) continue;
        const n = rawNutrient as Record<string, unknown>;
        const nutrient: UsdaNutrient = {};
        const number = safeString(n.nutrientNumber, 20);
        if (number !== undefined) nutrient.nutrientNumber = number;
        const name = safeString(n.nutrientName, 200);
        if (name !== undefined) nutrient.nutrientName = name;
        const unit = safeString(n.unitName, 30);
        if (unit !== undefined) nutrient.unitName = unit;
        const value = safeNumber(n.value);
        if (value !== undefined) nutrient.value = value;
        if (Object.keys(nutrient).length > 0) nutrients.push(nutrient);
      }
      if (nutrients.length > 0) food.foodNutrients = nutrients;
    }

    foods.push(food);
  }
  return foods;
}

export type UpstreamResult =
  | { kind: 'ok'; foods: UsdaFood[] }
  | { kind: 'rate_limited'; retryAfterSeconds: number }
  | { kind: 'error'; status?: number };

export function parseRetryAfter(header: string | null, nowMs = Date.now()): number {
  if (header) {
    const seconds = Number(header.trim());
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(BREAKER_MAX_SECONDS, Math.max(30, Math.ceil(seconds)));
    }
    const dateMs = Date.parse(header);
    if (Number.isFinite(dateMs)) {
      const delta = Math.ceil((dateMs - nowMs) / 1000);
      if (delta > 0) return Math.min(BREAKER_MAX_SECONDS, Math.max(30, delta));
    }
  }
  return BREAKER_DEFAULT_SECONDS;
}

export async function fetchUsdaUpstream(
  params: UsdaSearchParams,
  apiKey: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<UpstreamResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);
  try {
    const url = new URL(USDA_ENDPOINT);
    url.searchParams.set('api_key', apiKey);
    // POST JSON avoids USDA's intermittent gateway 400s on GET queries with dataType filters.
    const response = await fetchImpl(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: params.query,
        pageSize: params.pageSize,
        dataType: params.dataTypes,
      }),
      signal: controller.signal,
    });
    if (response.status === 429) {
      return { kind: 'rate_limited', retryAfterSeconds: parseRetryAfter(response.headers.get('retry-after')) };
    }
    if (!response.ok) return { kind: 'error', status: response.status };
    const body = await response.json() as { foods?: unknown };
    return { kind: 'ok', foods: normalizeUsdaFoods(body?.foods) };
  } catch {
    // Never include the request URL or key in errors/logs.
    return { kind: 'error' };
  } finally {
    clearTimeout(timer);
  }
}

export type CacheClaim =
  | { status: 'hit'; foods: UsdaFood[] }
  | { status: 'pending' }
  | { status: 'claimed' };

export interface UsdaCacheStore {
  claim(key: string, query: string, dataTypes: string[]): Promise<CacheClaim>;
  store(key: string, query: string, dataTypes: string[], foods: UsdaFood[], isEmpty: boolean): Promise<void>;
  release(key: string): Promise<void>;
}

export interface UsdaSearchDeps {
  apiKey: string;
  authenticate(req: Request): Promise<{ userId: string } | null>;
  cache: UsdaCacheStore;
  rateLimit: { consume(userId: string): Promise<{ allowed: boolean; remaining?: number; retryAfterSeconds?: number }> };
  breaker: { check(): Promise<{ open: boolean; retryAfterSeconds?: number }>; open(retryAfterSeconds: number): Promise<void> };
  fetchUpstream: (params: UsdaSearchParams, apiKey: string) => Promise<UpstreamResult>;
  sleep?: (ms: number) => Promise<void>;
  waitAttempts?: number;
  waitIntervalMs?: number;
}

const jsonResponse = (body: unknown, status: number, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });

export function createUsdaSearchHandler(deps: UsdaSearchDeps) {
  const waitAttempts = deps.waitAttempts ?? 40;
  const waitIntervalMs = deps.waitIntervalMs ?? 150;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));

  return async function handleUsdaSearch(req: Request): Promise<Response> {
    if (req.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });

    let auth: { userId: string } | null = null;
    try {
      auth = await deps.authenticate(req);
    } catch {
      auth = null;
    }
    if (!auth?.userId) return jsonResponse({ error: 'unauthorized' }, 401);
    if (!deps.apiKey) return jsonResponse({ error: 'server_misconfigured' }, 500);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: 'invalid_json' }, 400);
    }
    const validation = validateUsdaSearchBody(body);
    if (!validation.ok) return jsonResponse({ error: 'invalid_request', detail: validation.error }, 400);

    const params = validation.params;
    const key = cacheKeyFor(params);
    const safeRelease = async () => {
      try { await deps.cache.release(key); } catch { /* pending row expires on its own */ }
    };

    let claim: CacheClaim;
    try {
      claim = await deps.cache.claim(key, params.query, params.dataTypes);
    } catch {
      return jsonResponse({ error: 'cache_unavailable' }, 503);
    }

    let attempts = 0;
    while (claim.status === 'pending' && attempts < waitAttempts) {
      await sleep(waitIntervalMs);
      attempts++;
      try {
        claim = await deps.cache.claim(key, params.query, params.dataTypes);
      } catch {
        return jsonResponse({ error: 'cache_unavailable' }, 503);
      }
      if (claim.status === 'hit') return jsonResponse({ foods: claim.foods }, 200, { 'X-Usda-Cache': 'hit' });
    }
    if (claim.status === 'hit') return jsonResponse({ foods: claim.foods }, 200, { 'X-Usda-Cache': 'hit' });
    if (claim.status === 'pending') {
      return jsonResponse({ error: 'cache_wait_timeout' }, 503, { 'Retry-After': '1' });
    }

    // This request owns the pending cache row. Cache hits never reach rate limiting or upstream.
    try {
      const breaker = await deps.breaker.check();
      if (breaker.open) {
        await safeRelease();
        return jsonResponse(
          { error: 'usda_rate_limited', reason: 'circuit_open' },
          429,
          { 'Retry-After': String(Math.max(1, Math.ceil(breaker.retryAfterSeconds ?? BREAKER_DEFAULT_SECONDS))) },
        );
      }

      const limit = await deps.rateLimit.consume(auth.userId);
      if (!limit.allowed) {
        await safeRelease();
        return jsonResponse(
          { error: 'rate_limited' },
          429,
          { 'Retry-After': String(Math.max(1, Math.ceil(limit.retryAfterSeconds ?? 60))) },
        );
      }

      const upstream = await deps.fetchUpstream(params, deps.apiKey);
      if (upstream.kind === 'rate_limited') {
        const retryAfter = Math.min(
          BREAKER_MAX_SECONDS,
          Math.max(1, Math.ceil(upstream.retryAfterSeconds || BREAKER_DEFAULT_SECONDS)),
        );
        try { await deps.breaker.open(retryAfter); } catch { /* breaker failure must not expose upstream details */ }
        await safeRelease();
        return jsonResponse(
          { error: 'usda_rate_limited' },
          429,
          { 'Retry-After': String(retryAfter) },
        );
      }
      if (upstream.kind === 'error') {
        await safeRelease();
        return jsonResponse({ error: 'usda_upstream_error' }, 502);
      }

      const foods = normalizeUsdaFoods(upstream.foods);
      try {
        await deps.cache.store(key, params.query, params.dataTypes, foods, foods.length === 0);
      } catch {
        await safeRelease();
        return jsonResponse({ foods }, 200, { 'X-Usda-Cache': 'miss' });
      }
      return jsonResponse({ foods }, 200, { 'X-Usda-Cache': 'miss' });
    } catch {
      await safeRelease();
      return jsonResponse({ error: 'usda_proxy_error' }, 502);
    }
  };
}
