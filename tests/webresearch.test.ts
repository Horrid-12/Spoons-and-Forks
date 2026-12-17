import assert from 'node:assert/strict';
import { identifyFood } from '../src/lib/nutrition/identify';
import { extractServingTable, domainMatchesEntityHost } from '../src/lib/nutrition/providers/webResearch';
import { resolveFood } from '../src/lib/nutrition/resolve';
import { createMemoryCache } from '../src/lib/nutrition/cache';
import type { ResolveContext } from '../src/lib/nutrition/types';

const NOW = Date.UTC(2026, 11, 17);
let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

const samplePdfText = `Rolls Mania Menu Nutritional Value
Per_Serve_Size
gm 100gms Per Serve 100gms Per Serve 100gms Per Serve 100gms Per Serve 100gms Per Serve
1 ALOO FRY ROLL 215 246.73 530.46 34.17 73.47 4.43 9.52 11.82 25.41 2.49 5.36
17 VEG CHEESE ROLL 255 242.56 618.54 23.79 60.67 7 17.84 13.38 34.13 1.87 4.77
18 VEG PANEER ROLL 265 250.15 662.91 26.31 69.71 8.02 21.25 12.77 33.85 1.58 4.2`;

await check('web research: deterministic parser reads serving row from PDF text', () => {
  const parsed = extractServingTable(samplePdfText, identifyFood('Rolls Mania Veg Cheese Roll'));
  assert.ok(parsed);
  assert.equal(parsed.matchedFood, 'VEG CHEESE ROLL');
  assert.equal(parsed.servingGrams, 255);
  assert.equal(parsed.nutrition.calories, 618.54);
  assert.equal(parsed.nutrition.protein, 17.84);
  assert.equal(parsed.nutrition.carbohydrates, 60.67);
  assert.equal(parsed.nutrition.fat, 34.13);
});

await check('web research: official host matching is generic and rejects unrelated hosts', () => {
  assert.equal(domainMatchesEntityHost('www.rollsmania.com', 'Rolls Mania'), true);
  assert.equal(domainMatchesEntityHost('amul.com', 'Amul'), true);
  assert.equal(domainMatchesEntityHost('example.org', 'Rolls Mania'), false);
  assert.equal(domainMatchesEntityHost('rolls.com', 'Rolls Mania'), false);
});

await check('web research: crawls official site, finds PDF, parses exact menu item', async () => {
  const site = 'https://www.examplebrand.com/';
  const menu = 'https://www.examplebrand.com/menu';
  const pdf = 'https://www.examplebrand.com/assets/nutrition.pdf';
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const headers = (ct: string) => ({ get: (k: string) => k.toLowerCase() === 'content-type' ? ct : null });
    if (url.startsWith('https://www.bing.com/search')) {
      return { ok: true, status: 200, url, headers: headers('application/rss+xml'), text: async () => `<rss><channel><item><title>Example Brand</title><link>${site}</link><description>Official</description></item></channel></rss>` } as Response;
    }
    if (url === site) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><a href="/menu">Menu</a></html>` } as Response;
    }
    if (url === menu) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><a href="/assets/nutrition.pdf">Nutrition information PDF</a></html>` } as Response;
    }
    if (url === pdf) {
      return { ok: true, status: 200, url, headers: headers('application/pdf'), text: async () => `1 VEG CHEESE ROLL 255 242.56 618.54 23.79 60.67 7 17.84 13.38 34.13 1.87 4.77` } as Response;
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    const ctx: ResolveContext = { disableAi: true, timeoutMs: 2000, now: () => NOW, cache: createMemoryCache() };
    const r = await resolveFood('Example Brand Veg Cheese Roll', ctx);
    assert.equal(r.providerStatus?.find(s => s.provider === 'web-research')?.ok, true);
    assert.equal(r.selected?.evidence.sourceType, 'official');
    assert.equal(r.selected?.calories, 619);
    assert.equal(r.confidence, 'verified');
    assert.equal(r.selected?.evidence.sourceUrl, pdf);
  } finally {
    globalThis.fetch = original;
  }
});

console.log(`\n${passed} checks passed`);
