import assert from 'node:assert/strict';
import { identifyFood } from '../src/lib/nutrition/identify';
import { extractServingTable, extractNutritionLabel, domainMatchesEntityHost } from '../src/lib/nutrition/providers/webResearch';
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

await check('web research: deterministic parser reads two-column per-100g label table', async () => {
  const label = `Nutritional Facts
Nutritional Information Approx. Value per 100g
Energy (Kcal) 222
Carbohydrates (g) 22
Total Sugars (g) 18
Protein (g) 6
Total Fat (g) 9
Saturated Fat (g) 8
Trans Fat (g) 0.2
Sodium (mg) 58`;
  const parsed = extractNutritionLabel(label, identifyFood('naturals Mango Ice Cream'));
  assert.ok(parsed);
  assert.equal(parsed.basis, '100g');
  assert.equal(parsed.servingGrams, 100);
  assert.equal(parsed.nutrition.calories, 222);
  assert.equal(parsed.nutrition.carbohydrates, 22);
  assert.equal(parsed.nutrition.protein, 6);
  assert.equal(parsed.nutrition.fat, 9);
});

await check('web research: parses official Naturals product page label and resolves 222 kcal', async () => {
  const site = 'https://naturalicecreams.in/';
  const product = 'https://naturalicecreams.in/product/mango-ice-cream/';
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const headers = (ct: string) => ({ get: (k: string) => k.toLowerCase() === 'content-type' ? ct : null });
    if (url.startsWith('https://www.bing.com/search')) {
      return { ok: true, status: 200, url, headers: headers('application/rss+xml'), text: async () => `<rss><channel><item><title>Naturals</title><link>${site}</link><description>Official</description></item></channel></rss>` } as Response;
    }
    if (url === site) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><a href="/product/mango-ice-cream/">Mango Ice Cream</a></html>` } as Response;
    }
    if (url === product) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><body><h2>Nutritional Facts</h2><table><tr><td>Nutritional Information</td><td>Approx. Value per 100g</td></tr><tr><td>Energy (Kcal)</td><td>222</td></tr><tr><td>Carbohydrates (g)</td><td>22</td></tr><tr><td>Protein (g)</td><td>6</td></tr><tr><td>Total Fat (g)</td><td>9</td></tr></table></body></html>` } as Response;
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    const ctx: ResolveContext = { disableAi: true, timeoutMs: 2000, now: () => NOW, cache: createMemoryCache() };
    const r = await resolveFood('naturals Mango Ice Cream', ctx);
    assert.equal(r.selected?.evidence.sourceType, 'official');
    assert.equal(r.selected?.evidence.sourceUrl, product);
    assert.equal(r.selected?.evidence.servingBasis, '100g');
    assert.equal(r.selected?.calories, 222);
    assert.equal(r.confidence, 'verified');
  } finally {
    globalThis.fetch = original;
  }
});

await check('web research: official host matching is generic and rejects unrelated hosts', () => {
  assert.equal(domainMatchesEntityHost('www.rollsmania.com', 'Rolls Mania'), true);
  assert.equal(domainMatchesEntityHost('amul.com', 'Amul'), true);
  assert.equal(domainMatchesEntityHost('naturalicecreams.in', 'naturals'), true);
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

await check('web research: searches product/nutrition queries and uses a direct official product page', async () => {
  const product = 'https://www.examplebrand.com/products/paneer-tikka';
  const seenQueries: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const headers = (ct: string) => ({ get: (k: string) => k.toLowerCase() === 'content-type' ? ct : null });
    if (url.startsWith('https://www.bing.com/search')) {
      const q = new URL(url).searchParams.get('q') ?? '';
      seenQueries.push(q);
      const item = q.includes('calories nutrition facts')
        ? `<item><title>Example Brand Paneer Tikka Nutrition Facts</title><link>${product}</link><description>Calories and product nutrition</description></item>`
        : `<item><title>Retailer listing</title><link>https://shop.example.org/paneer</link><description>Buy online</description></item>`;
      return { ok: true, status: 200, url, headers: headers('application/rss+xml'), text: async () => `<rss><channel>${item}</channel></rss>` } as Response;
    }
    if (url === product) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><body>PANEER TIKKA 200 100 200 20 40 10 20 5 10 1 2</body></html>` } as Response;
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    const ctx: ResolveContext = { disableAi: true, timeoutMs: 2000, now: () => NOW, cache: createMemoryCache() };
    const r = await resolveFood('Example Brand Paneer Tikka', ctx);
    assert.ok(seenQueries.includes('Example Brand Paneer Tikka nutrition'));
    assert.ok(seenQueries.includes('Example Brand Paneer Tikka calories nutrition facts'));
    assert.ok(seenQueries.includes('Example Brand Paneer Tikka product ingredients'));
    assert.equal(r.selected?.evidence.sourceType, 'official');
    assert.equal(r.selected?.evidence.sourceUrl, product);
    assert.equal(r.selected?.calories, 200);
  } finally {
    globalThis.fetch = original;
  }
});

await check('web research: crawls product pages before generic menu links', async () => {
  const site = 'https://www.examplebrand.com/';
  const product = 'https://www.examplebrand.com/products/paneer-tikka';
  const menu = 'https://www.examplebrand.com/menu';
  const fetched: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const headers = (ct: string) => ({ get: (k: string) => k.toLowerCase() === 'content-type' ? ct : null });
    if (url.startsWith('https://www.bing.com/search')) {
      return { ok: true, status: 200, url, headers: headers('application/rss+xml'), text: async () => `<rss><channel><item><title>Example Brand</title><link>${site}</link><description>Official</description></item></channel></rss>` } as Response;
    }
    fetched.push(url);
    if (url === site) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><a href="/menu">Menu</a><a href="/products/paneer-tikka">Paneer Tikka product</a></html>` } as Response;
    }
    if (url === product) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><body>PANEER TIKKA 200 100 200 20 40 10 20 5 10 1 2</body></html>` } as Response;
    }
    if (url === menu) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><body>Menu</body></html>` } as Response;
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    const ctx: ResolveContext = { disableAi: true, timeoutMs: 2000, now: () => NOW, cache: createMemoryCache() };
    const r = await resolveFood('Example Brand Paneer Tikka', ctx);
    assert.ok(fetched.includes(product));
    assert.ok(!fetched.includes(menu) || fetched.indexOf(product) < fetched.indexOf(menu));
    assert.equal(r.selected?.evidence.sourceUrl, product);
    assert.equal(r.selected?.calories, 200);
  } finally {
    globalThis.fetch = original;
  }
});

await check('web research: falls back to an official-site query when brand domain is not in product results', async () => {
  const site = 'https://www.examplebrand.com/';
  const seenQueries: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const headers = (ct: string) => ({ get: (k: string) => k.toLowerCase() === 'content-type' ? ct : null });
    if (url.startsWith('https://www.bing.com/search')) {
      const q = new URL(url).searchParams.get('q') ?? '';
      seenQueries.push(q);
      const link = q.includes('official website') ? site : 'https://shop.example.org/item';
      return { ok: true, status: 200, url, headers: headers('application/rss+xml'), text: async () => `<rss><channel><item><title>Result</title><link>${link}</link><description>Info</description></item></channel></rss>` } as Response;
    }
    if (url === site) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><body>PANEER TIKKA 200 100 200 20 40 10 20 5 10 1 2</body></html>` } as Response;
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    const ctx: ResolveContext = { disableAi: true, timeoutMs: 2000, now: () => NOW, cache: createMemoryCache() };
    const r = await resolveFood('Example Brand Paneer Tikka', ctx);
    assert.ok(seenQueries.includes('Example Brand official website'));
    assert.equal(r.selected?.evidence.sourceUrl, site);
  } finally {
    globalThis.fetch = original;
  }
});

await check('web research: discovers official site via DuckDuckGo and prefers exact product over variant', async () => {
  const site = 'https://naturalicecreams.in/';
  const product = 'https://naturalicecreams.in/product/mango-ice-cream/';
  const variant = 'https://naturalicecreams.in/product/mango-medium-fat-no-added-sugar-ice-cream/';
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const headers = (ct: string) => ({ get: (k: string) => k.toLowerCase() === 'content-type' ? ct : null });
    if (url.startsWith('https://api.duckduckgo.com/')) {
      const q = new URL(url).searchParams.get('q') ?? '';
      const body = /naturals ice cream/i.test(q)
        ? JSON.stringify({
          Heading: 'Natural Ice Cream',
          Abstract: 'Natural Ice Cream, doing business as Naturals, is an Indian ice cream brand',
          Infobox: { content: [{ data_type: 'official_website', label: 'Official Website', value: 'https://naturalicecreams.in' }] },
          Results: [{ FirstURL: 'https://naturalicecreams.in', Text: 'Official site' }],
        })
        : '{}';
      return { ok: true, status: 200, url, headers: headers('application/json'), text: async () => body } as Response;
    }
    if (url === site) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><a href="/product/mango-medium-fat-no-added-sugar-ice-cream/">Mango Ice Cream</a><a href="/product/mango-ice-cream/">Mango Ice Cream</a></html>` } as Response;
    }
    const label = (kcal: number) => `<html><body><h2>Nutritional Facts</h2><table><tr><td>Nutritional Information</td><td>Approx. Value per 100g</td></tr><tr><td>Energy (Kcal)</td><td>${kcal}</td></tr><tr><td>Carbohydrates (g)</td><td>22</td></tr><tr><td>Protein (g)</td><td>6</td></tr><tr><td>Total Fat (g)</td><td>9</td></tr></table></body></html>`;
    if (url === variant) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => label(179) } as Response;
    }
    if (url === product) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => label(222) } as Response;
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    const ctx: ResolveContext = { disableAi: true, timeoutMs: 2000, now: () => NOW, cache: createMemoryCache() };
    const r = await resolveFood('naturals Mango Ice Cream', ctx);
    assert.equal(r.selected?.evidence.sourceUrl, product);
    assert.equal(r.selected?.calories, 222);
    assert.equal(r.selected?.evidence.exactness, 'exact');
    assert.equal(r.confidence, 'verified');
  } finally {
    globalThis.fetch = original;
  }
});

await check('web research: trusts a DuckDuckGo official host whose domain differs from the brand name', async () => {
  const site = 'https://www.ccd.in/';
  const product = 'https://www.ccd.in/product/paneer-tikka/';
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const headers = (ct: string) => ({ get: (k: string) => k.toLowerCase() === 'content-type' ? ct : null });
    if (url.startsWith('https://api.duckduckgo.com/')) {
      const body = JSON.stringify({
        Heading: 'Café Coffee Day',
        Abstract: 'Café Coffee Day is an Indian coffee chain',
        Infobox: { content: [{ data_type: 'official_website', label: 'Official Website', value: 'https://www.ccd.in' }] },
      });
      return { ok: true, status: 200, url, headers: headers('application/json'), text: async () => body } as Response;
    }
    if (url === site) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><a href="/product/paneer-tikka/">Paneer Tikka</a></html>` } as Response;
    }
    if (url === product) {
      return { ok: true, status: 200, url, headers: headers('text/html'), text: async () => `<html><body><h2>Nutritional Facts</h2><table><tr><td>Nutritional Information</td><td>Approx. Value per 100g</td></tr><tr><td>Energy (Kcal)</td><td>250</td></tr><tr><td>Carbohydrates (g)</td><td>25</td></tr><tr><td>Protein (g)</td><td>12</td></tr><tr><td>Total Fat (g)</td><td>10</td></tr></table></body></html>` } as Response;
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    const ctx: ResolveContext = { disableAi: true, timeoutMs: 2000, now: () => NOW, cache: createMemoryCache() };
    const r = await resolveFood('Cafe Coffee Day Paneer Tikka', ctx);
    assert.equal(r.selected?.evidence.sourceUrl, product);
    assert.equal(r.selected?.evidence.sourceType, 'official');
    assert.equal(r.selected?.calories, 250);
    assert.equal(r.confidence, 'verified');
  } finally {
    globalThis.fetch = original;
  }
});

await check('web research: falls back to direct fetch when Tauri returns DuckDuckGo JSON as binary', async () => {
  const site = 'https://naturalicecreams.in/';
  const product = 'https://naturalicecreams.in/product/mango-ice-cream/';
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as { window?: unknown }).window;
  const labelHtml = `<html><body><h2>Nutritional Facts</h2><table><tr><td>Nutritional Information</td><td>Approx. Value per 100g</td></tr><tr><td>Energy (Kcal)</td><td>222</td></tr><tr><td>Carbohydrates (g)</td><td>22</td></tr><tr><td>Protein (g)</td><td>6</td></tr><tr><td>Total Fat (g)</td><td>9</td></tr></table></body></html>`;
  (globalThis as { window?: unknown }).window = {
    __TAURI_INTERNALS__: {
      invoke: async (cmd: string, args: { url?: string }) => {
        if (cmd !== 'web_fetch') throw new Error(`unexpected command ${cmd}`);
        const url = args.url ?? '';
        if (url.startsWith('https://api.duckduckgo.com/')) {
          return { status: 200, finalUrl: url, contentType: 'application/x-javascript', kind: 'binary', body: '' };
        }
        if (url === site) {
          return { status: 200, finalUrl: url, contentType: 'text/html', kind: 'html', body: '<a href="/product/mango-ice-cream/">Mango Ice Cream</a>' };
        }
        if (url === product) {
          return { status: 200, finalUrl: url, contentType: 'text/html', kind: 'html', body: labelHtml };
        }
        throw new Error(`unexpected invoke ${url}`);
      },
    },
  };
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith('https://api.duckduckgo.com/')) {
      const q = new URL(url).searchParams.get('q') ?? '';
      const body = /naturals ice cream/i.test(q)
        ? JSON.stringify({
          Heading: 'Natural Ice Cream',
          Abstract: 'Natural Ice Cream, doing business as Naturals, is an Indian ice cream brand',
          Infobox: { content: [{ data_type: 'official_website', label: 'Official Website', value: 'https://naturalicecreams.in' }] },
        })
        : '{}';
      return { ok: true, status: 200, url, headers: { get: (k: string) => k.toLowerCase() === 'content-type' ? 'application/x-javascript' : null }, text: async () => body, json: async () => JSON.parse(body) } as Response;
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    const ctx: ResolveContext = { disableAi: true, timeoutMs: 2000, now: () => NOW, cache: createMemoryCache() };
    const r = await resolveFood('naturals Mango Ice Cream', ctx);
    assert.equal(r.selected?.evidence.sourceUrl, product);
    assert.equal(r.selected?.calories, 222);
    assert.equal(r.confidence, 'verified');
  } finally {
    globalThis.fetch = originalFetch;
    (globalThis as { window?: unknown }).window = originalWindow;
  }
});

console.log(`\n${passed} checks passed`);
