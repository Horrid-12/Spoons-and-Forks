/**
 * Live network evaluation of the default providers. Measures only what actually
 * answers from this machine on this run; unavailable providers are reported as
 * measured failures/skips, never filled in with estimates.
 */
import { resolveFood } from '../src/lib/nutrition/resolve';
import type { NutritionResolution } from '../src/lib/nutrition/types';

interface LiveCase { input: string; referenceKcal: number }

const CASES: LiveCase[] = [
  { input: 'Banana', referenceKcal: 105 },
  { input: '2 boiled eggs', referenceKcal: 155 },
  { input: 'Paneer 150 g', referenceKcal: 449 },
  { input: '1 cup cooked white rice', referenceKcal: 205 },
  { input: 'Amul Butter 100 g', referenceKcal: 720 },
];

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function probeOff(): Promise<{ ok: boolean; detail: string }> {
  try {
    const res = await fetch('https://search.openfoodfacts.org/search?q=banana&page_size=1&fields=code', {
      signal: AbortSignal.timeout(12_000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { ok: false, detail: `HTTP ${res.status}` };
    const body = await res.json() as { count?: number; hits?: unknown[] };
    return { ok: true, detail: `HTTP 200, ${Array.isArray(body.hits) ? body.hits.length : 0} hit(s)` };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

const offProbe = await probeOff();
const geminiKey = (process.env.GEMINI_API_KEY ?? '').trim();
const usdaKey = (process.env.USDA_API_KEY ?? '').trim();

console.log('--- Live provider probes ---');
console.log(`USDA FDC key: ${usdaKey ? 'custom env key' : 'DEMO_KEY fallback'}`);
console.log(`Open Food Facts: ${offProbe.ok ? 'reachable' : 'unavailable'} (${offProbe.detail})`);
console.log(`Gemini research: ${geminiKey ? 'key present' : 'not configured (skipped in this live run)'}`);

interface Row {
  input: string;
  referenceKcal: number;
  selectedKcal: number | null;
  referenceError: number | null;
  confidence: string;
  needsConfirmation: boolean;
  selectedSource: string | null;
  sourceType: string | null;
  matchedFood: string | null;
  servingDescription: string | null;
  servingGrams: number | undefined;
  ms: number;
  usda: { ok: boolean; candidates: number; error?: string; ms?: number };
  off: { ok: boolean; candidates: number; error?: string; ms?: number };
  warnings: string[];
}

const rows: Row[] = [];

for (const c of CASES) {
  const t0 = performance.now();
  const res: NutritionResolution = await resolveFood(c.input, {
    usdaApiKey: usdaKey,
    geminiApiKey: geminiKey,
    disableAi: true,
    timeoutMs: 15_000,
  });
  const ms = performance.now() - t0;
  const status = (id: string) => res.providerStatus?.find(s => s.provider === id) ?? { provider: id, ok: false, candidates: 0, error: 'not run' };
  const usda = status('usda');
  const off = status('openfoodfacts');
  const sel = res.selected;
  const row: Row = {
    input: c.input,
    referenceKcal: c.referenceKcal,
    selectedKcal: sel?.calories ?? null,
    referenceError: sel ? Math.abs(sel.calories - c.referenceKcal) : null,
    confidence: res.confidence,
    needsConfirmation: res.requiresConfirmation,
    selectedSource: sel?.evidence.sourceName ?? null,
    sourceType: sel?.evidence.sourceType ?? null,
    matchedFood: sel?.evidence.matchedFood ?? null,
    servingDescription: sel?.servingDescription ?? null,
    servingGrams: sel?.consumedGrams,
    ms,
    usda: { ok: usda.ok, candidates: usda.candidates, error: usda.error, ms: usda.ms },
    off: { ok: off.ok, candidates: off.candidates, error: off.error, ms: off.ms },
    warnings: res.warnings,
  };
  rows.push(row);
  console.log(`\n${c.input}`);
  console.log(`  → ${row.selectedKcal ?? 'unresolved'} kcal (reference ${c.referenceKcal}), ${row.confidence}, confirm=${row.needsConfirmation}, ${ms.toFixed(0)} ms`);
  console.log(`  source: ${row.selectedSource ?? 'none'} [${row.sourceType ?? '-'}] · ${row.matchedFood ?? '-'} · serving: ${row.servingDescription ?? '-'}${row.servingGrams !== undefined ? ` (${row.servingGrams} g)` : ''}`);
  console.log(`  USDA: ${usda.ok ? 'ok' : 'FAIL'} ${usda.candidates} candidates${usda.error ? ` · ${usda.error}` : ''}`);
  console.log(`  OFF:  ${off.ok ? 'ok' : 'FAIL'} ${off.candidates} candidates${off.error ? ` · ${off.error}` : ''}`);
  if (row.warnings.length) console.log(`  warnings: ${row.warnings.join(' | ')}`);
  await sleep(350);
}

const resolved = rows.filter(r => r.selectedKcal !== null);
const errorRows = rows.filter(r => r.referenceError !== null);
const usdaCalls = rows.length;
const usdaFailures = rows.filter(r => !r.usda.ok).length;
const summary = {
  timestamp: new Date().toISOString(),
  usdaKeyMode: usdaKey ? 'custom' : 'DEMO_KEY',
  offProbe,
  geminiKeyPresent: !!geminiKey,
  cases: rows.length,
  resolved: resolved.length,
  usdaProviderFailures: usdaFailures,
  usdaProviderFailureRate: usdaFailures / usdaCalls,
  offCandidatesTotal: rows.reduce((s, r) => s + r.off.candidates, 0),
  calorieMAE: errorRows.length ? errorRows.reduce((s, r) => s + (r.referenceError ?? 0), 0) / errorRows.length : null,
  exactOrStrong: rows.filter(r => r.confidence === 'verified' || r.confidence === 'strong').length,
  rows,
};

console.log('\n--- Live evaluation summary ---');
console.log(JSON.stringify(summary, null, 2));

if (usdaFailures === usdaCalls) {
  console.warn('\nAll live USDA queries failed on this run; the upstream failure is recorded above, not replaced with estimates.');
}
