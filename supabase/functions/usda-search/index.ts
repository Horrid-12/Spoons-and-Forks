import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  BREAKER_DEFAULT_SECONDS,
  EMPTY_TTL_SECONDS,
  RATE_LIMIT_PER_HOUR,
  SUCCESS_TTL_SECONDS,
  createUsdaSearchHandler,
  fetchUsdaUpstream,
  normalizeUsdaFoods,
  type CacheClaim,
  type UsdaCacheStore,
  type UsdaSearchDeps,
} from './core.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const USDA_API_KEY = (Deno.env.get('USDA_API_KEY') ?? '').trim();

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  throw new Error('Supabase function environment is missing');
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

async function authenticate(req: Request): Promise<{ userId: string } | null> {
  const header = req.headers.get('Authorization') ?? '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return { userId: data.user.id };
}

const cacheStore: UsdaCacheStore = {
  async claim(key, query, dataTypes): Promise<CacheClaim> {
    const { data, error } = await admin.rpc('usda_cache_claim', {
      p_cache_key: key,
      p_query: query,
      p_data_types: dataTypes,
      p_pending_seconds: 20,
    });
    if (error) throw error;
    const row = (Array.isArray(data) ? data[0] : data) as
      | { status?: string; payload_json?: unknown }
      | null;
    if (!row) throw new Error('cache claim returned no row');
    if (row.status === 'hit') return { status: 'hit', foods: normalizeUsdaFoods(row.payload_json) };
    if (row.status === 'pending') return { status: 'pending' };
    if (row.status === 'claimed') return { status: 'claimed' };
    throw new Error('cache claim returned an invalid status');
  },
  async store(key, query, dataTypes, foods, isEmpty): Promise<void> {
    const { error } = await admin.rpc('usda_cache_store', {
      p_cache_key: key,
      p_query: query,
      p_data_types: dataTypes,
      p_payload: foods,
      p_is_empty: isEmpty,
      p_ttl_seconds: isEmpty ? EMPTY_TTL_SECONDS : SUCCESS_TTL_SECONDS,
    });
    if (error) throw error;
  },
  async release(key): Promise<void> {
    const { error } = await admin.rpc('usda_cache_release', { p_cache_key: key });
    if (error) throw error;
  },
};

const deps: UsdaSearchDeps = {
  apiKey: USDA_API_KEY,
  authenticate,
  cache: cacheStore,
  rateLimit: {
    async consume(userId) {
      const { data, error } = await admin.rpc('usda_consume_lookup', {
        p_user_id: userId,
        p_limit: RATE_LIMIT_PER_HOUR,
        p_window_seconds: 3600,
      });
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as
        | { allowed?: boolean; remaining?: number; retry_after_seconds?: number }
        | null;
      if (!row) throw new Error('rate limit returned no row');
      return {
        allowed: Boolean(row.allowed),
        remaining: Number(row.remaining ?? 0),
        retryAfterSeconds: Number(row.retry_after_seconds ?? 0),
      };
    },
  },
  breaker: {
    async check() {
      const { data, error } = await admin
        .from('usda_upstream_state')
        .select('open_until')
        .eq('id', 'global')
        .maybeSingle();
      if (error) throw error;
      const openUntil = data?.open_until ? Date.parse(data.open_until) : NaN;
      const remainingMs = openUntil - Date.now();
      if (Number.isFinite(openUntil) && remainingMs > 0) {
        return { open: true, retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)) };
      }
      return { open: false };
    },
    async open(retryAfterSeconds) {
      const seconds = Math.max(1, Math.min(retryAfterSeconds || BREAKER_DEFAULT_SECONDS, 900));
      const { error } = await admin.from('usda_upstream_state').upsert({
        id: 'global',
        open_until: new Date(Date.now() + seconds * 1000).toISOString(),
        reason: 'usda_429',
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });
      if (error) throw error;
    },
  },
  fetchUpstream: (params, apiKey) => fetchUsdaUpstream(params, apiKey),
};

Deno.serve(createUsdaSearchHandler(deps));
