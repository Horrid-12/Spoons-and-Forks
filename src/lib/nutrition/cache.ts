import type { CacheRecord, FoodIdentification, ResolutionCache, SourceType } from './types';

const DAY = 24 * 60 * 60 * 1000;

/** Refresh policies per source type. AI estimates expire quickly and keep their status. */
export const CACHE_TTL_MS: Record<SourceType, number> = {
  official: 30 * DAY,
  label: 30 * DAY,
  'government-db': 180 * DAY,
  'nutrition-db': 30 * DAY,
  'third-party': 14 * DAY,
  'recipe-estimate': 30 * DAY,
  'ai-estimate': 7 * DAY,
  personal: 30 * DAY,
};

const norm = (s: string | undefined): string => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function cacheKey(id: FoodIdentification): string {
  // Version prefix invalidates cached resolutions after pipeline behaviour changes.
  return ['v12',
    norm(id.entity) || '-',
    norm(id.foodName) || '-',
    [...id.variants].map(v => norm(v)).sort().join(',') || '-',
    id.country ?? '-',
    `${id.quantity}${id.unit}`,
    id.category,
  ].join('|');
}

export function expiresAtFor(sourceType: SourceType, now: number): number {
  return now + (CACHE_TTL_MS[sourceType] ?? 30 * DAY);
}

/** In-memory cache for tests and non-Tauri environments. */
export function createMemoryCache(): ResolutionCache {
  const store = new Map<string, CacheRecord>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(record) {
      store.set(record.key, record);
    },
  };
}
