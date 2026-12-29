import type { AiProvider } from '../types';
import { MICRONUTRIENT_KEYS, type Micronutrients } from './micronutrients';

const GEMINI_API_URL_BASE = 'https://generativelanguage.googleapis.com/v1/models';
const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';

export const AI_PROVIDERS: Record<AiProvider, string> = {
  groq: 'Groq',
  gemini: 'Gemini',
};

/**
 * Groq text models available on the standard developer plan.
 * The Llama 3.x IDs are now enterprise-only and return 404 for normal keys.
 */
export const GROQ_MODELS: Record<string, string> = {
  'openai/gpt-oss-20b': 'GPT-OSS 20B · fastest',
  'openai/gpt-oss-120b': 'GPT-OSS 120B · balanced',
  'qwen/qwen3.8-27b': 'Qwen3.8 27B · detailed',
};

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';

/** Retired Groq IDs still stored in local settings or Supabase. */
const LEGACY_GROQ_MODELS: Record<string, string> = {
  'llama-3.1-8b-instant': 'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile': 'openai/gpt-oss-120b',
};

/** Gemini models currently offered in Settings. */
export const GEMINI_MODELS: Record<string, string> = {
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
};

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

/** Old IDs users may still have stored locally or in Supabase. */
const LEGACY_GEMINI_MODELS: Record<string, string> = {
  'gemini-3.5-flash': 'gemini-4-hydrogen',
  'gemini-3.1-flash-lite': 'gemini-3.5-flash-lite',
};

export const normalizeGroqModel = (model: string | null | undefined): string => {
  if (model && model in GROQ_MODELS) return model;
  if (model && model in LEGACY_GROQ_MODELS) return LEGACY_GROQ_MODELS[model];
  return DEFAULT_GROQ_MODEL;
};

/** Resolve any stored Gemini model ID to a currently supported one. */
export const normalizeGeminiModel = (model: string | null | undefined): string => {
  if (!model) return DEFAULT_GEMINI_MODEL;
  if (model in GEMINI_MODELS) return model;
  return LEGACY_GEMINI_MODELS[model] ?? DEFAULT_GEMINI_MODEL;
};

/** The subset of Settings the AI layer owns. Both keys are kept for failover. */
export interface StoredAiSettings {
  aiProvider: AiProvider;
  groqApiKey: string;
  groqModel: string;
  geminiApiKey: string;
  geminiModel: string;
}

/** Normalize AI fields at every persistence/network boundary. */
export const normalizeAiSettings = (s: Partial<StoredAiSettings> | null | undefined): StoredAiSettings => ({
  aiProvider: s?.aiProvider === 'gemini' ? 'gemini' : 'groq',
  groqApiKey: typeof s?.groqApiKey === 'string' ? s.groqApiKey : '',
  groqModel: normalizeGroqModel(s?.groqModel),
  geminiApiKey: typeof s?.geminiApiKey === 'string' ? s.geminiApiKey : '',
  geminiModel: normalizeGeminiModel(s?.geminiModel),
});

/** Only these statuses are worth retrying; ordinary client errors are not. */
const TRANSIENT_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
/** Capacity failures are provider-wide, so sibling models are skipped. */
const CAPACITY_STATUSES = new Set([429, 503]);
const REQUEST_TIMEOUT_MS: Record<AiProvider, number> = { groq: 20_000, gemini: 30_000 };
const MAX_RETRIES_PER_MODEL = 1;

class AiHttpError extends Error {
  readonly retryAfterMs: number;

  constructor(readonly provider: AiProvider, readonly status: number, detail: string, retryAfterMs = 0) {
    super(`${AI_PROVIDERS[provider]} API ${status}: ${detail}`);
    this.retryAfterMs = retryAfterMs;
  }
}

/** A 200 response with no usable content: skip this model, keep the fallbacks. */
class AiEmptyResponseError extends Error {
  constructor(readonly provider: AiProvider) {
    super(`Empty response from ${AI_PROVIDERS[provider]} API`);
  }
}

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
/** Exponential backoff with jitter, so concurrent clients do not retry in lockstep. */
const backoffMs = (attempt: number, retryAfterMs = 0): number => {
  const base = 700 * 2 ** attempt;
  const jittered = base + Math.random() * base * 0.5;
  return Math.max(jittered, Math.min(retryAfterMs, 8_000));
};

/** Every comma marks a new food item; the app splits before estimating. */
export const splitMealItems = (text: string): string[] =>
  text.split(',').map(part => part.trim()).filter(Boolean);

/** One comma-separated food item from a single submitted meal. */
export interface ParsedFoodItem {
  description: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  micronutrients?: Micronutrients;
}

type MicroFields = Partial<Record<(typeof MICRONUTRIENT_KEYS)[number], number>>;

interface MacroItemResponse extends MicroFields {
  name?: string;
  edible?: boolean;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  micronutrients?: Record<string, unknown>;
}

interface MacroResponse extends MicroFields {
  edible?: boolean;
  items?: MacroItemResponse[];
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

const buildPrompt = (text: string): string => `You are a strict food classifier and macro estimator for a calorie-tracking app.

Step 1: Determine if the user's input describes something edible (a food, drink, ingredient, meal, or supplement meant for human consumption).

- If the input is NOT edible (examples: metal, plastic, rocks, wood, glass, paper, dirt, sand, poison, cleaning supplies, inedible objects, random non-food nouns with no edible interpretation), you MUST set "edible" to false and return all macro fields as 0.
- If the input IS edible, set "edible" to true and provide a reasonable macro estimate using typical serving sizes. If the description is vague, assume an average single-person portion.

Step 2: Interpret food and drink as the finished item a person would normally be served, not as its raw ingredients.

- Use the common preparation for the named item and include the things normally served with it:
  - Coffee, filter coffee, instant coffee, cold coffee or iced coffee → prepared with milk and sugar, not dry powder or water alone.
  - Tea or chai → includes milk and sugar.
  - Toast → bread with butter; add jam if a spread is named.
  - Sandwich, burger or wrap → bread or bun plus its usual fillings and sauces.
  - Pasta or noodles → cooked, with the typical sauce, oil or cheese for that dish.
  - Salad → includes dressing; cereal → includes milk; pizza → includes cheese and toppings.
  - Omelette, paratha, dosa or similar cooked dishes → include the oil, butter or ghee used to cook them.
  - Curry, dal or stir-fry served with rice or roti → include both the dish and the accompaniment.
- Only use the plain, dry or unsweetened version when the user explicitly says so: "plain", "dry", "black", "no milk", "no sugar", "no butter", "no dressing", "unsweetened", "americano" or "espresso".
- Never estimate a finished dish as only one raw component (e.g. coffee powder, dry bread, plain flour, raw rice) when the input names the prepared dish.
- Respect explicit quantities and units. Return the total nutrition for the entire amount named, not for one unit, unless no amount is given. Examples: "5 chapati" means the total for 5 chapatis; "2 eggs" means the total for 2 eggs; "200 g paneer" means the total for 200 g. Do not multiply the quantity twice.
- Use realistic standard portions. For common Indian home-cooked foods: 1 chapati/roti/phulka (~30-35 g whole wheat) is about 100-120 kcal, 1 plain paratha about 170 kcal, 1 idli about 50 kcal, 1 plain dosa about 130 kcal. Scale these by the stated quantity.
- Do not add side dishes or accompaniments unless they are named or part of the dish (for example, do not add curry or rice to plain roti/chapati).
- If no quantity, portion, cup or slice size is given, assume a typical single serving (about 200-300 ml for drinks, 1 slice for bread, 1 bowl for cereal or salad).

Step 3: This input is exactly one food item.

- The app splits comma-separated foods into separate requests before sending them to you, so estimate only the item below.
- Do not merge it with anything else, even if the text contains "and".
- Do not return an "items" array or a list; one short flat object only.

Step 4: Estimate the vitamins and minerals for the same serving using typical food-composition values.

- Give realistic per-serving amounts for the total quantity named, in the units listed below.
- Use 0 only when a food genuinely has none or a negligible amount. Do not omit any field.

User input: "${text}"

Respond with ONLY a raw JSON object in this exact shape, no markdown, no prose, no code fences:
{"edible": <true|false>, "calories": <number>, "protein": <number>, "carbs": <number>, "fat": <number>, "vitaminA": <number>, "vitaminC": <number>, "vitaminD": <number>, "vitaminE": <number>, "vitaminK": <number>, "thiamin": <number>, "riboflavin": <number>, "niacin": <number>, "vitaminB6": <number>, "folate": <number>, "vitaminB12": <number>, "calcium": <number>, "iron": <number>, "magnesium": <number>, "phosphorus": <number>, "potassium": <number>, "sodium": <number>, "zinc": <number>, "copper": <number>, "manganese": <number>, "selenium": <number>}

Set "edible" to false and all fields to 0 for non-food input. All fields are required. Units: calories kcal; protein/carbs/fat g; vitaminA µg RAE; vitaminC mg; vitaminD µg; vitaminE mg; vitaminK µg; thiamin mg; riboflavin mg; niacin mg; vitaminB6 mg; folate µg DFE; vitaminB12 µg; calcium mg; iron mg; magnesium mg; phosphorus mg; potassium mg; sodium mg; zinc mg; copper mg; manganese mg; selenium µg.`;

interface AiTarget {
  provider: AiProvider;
  model: string;
  apiKey: string;
}

/** One HTTP attempt. Provider differences are confined to this function. */
const requestText = async ({ provider, model, apiKey }: AiTarget, prompt: string): Promise<string> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS[provider]);
  try {
    let response: Response;
    let textOut: string | undefined;

    if (provider === 'groq') {
      response = await fetch(GROQ_CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0,
          // GPT-OSS spends tokens on hidden reasoning first; leave enough room
          // for the JSON answer so the content field is never empty.
          max_completion_tokens: model.includes('gpt-oss') ? 1600 : 1000,
          ...(model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = await response.text();
        throw new AiHttpError(provider, response.status, detail.slice(0, 200), retryAfterMs(response));
      }
      const data = await response.json();
      textOut = data?.choices?.[0]?.message?.content;
      if (!textOut) throw new AiEmptyResponseError(provider);
    } else {
      response = await fetch(`${GEMINI_API_URL_BASE}/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = await response.text();
        throw new AiHttpError(provider, response.status, detail.slice(0, 200), retryAfterMs(response));
      }
      const data = await response.json();
      textOut = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!textOut) throw new AiEmptyResponseError(provider);
    }
    return textOut;
  } finally {
    clearTimeout(timer);
  }
};

const retryAfterMs = (response: Response): number => {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) ? seconds * 1000 : 0;
};

/** Grab the first complete JSON object, including nested `items` arrays. */
const extractJsonObject = (text: string): string => {
  const start = text.indexOf('{');
  if (start < 0) return '';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
};

/** Recover the flat fields when a response was cut off before its closing brace. */
const salvageTruncatedResponse = (text: string): MacroResponse | null => {
  const edible = /"edible"\s*:\s*false/i.test(text)
    ? false
    : /"edible"\s*:\s*true/i.test(text) ? true : undefined;
  const numberFor = (key: string): number | undefined => {
    const match = new RegExp(`"${key}"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)`).exec(text);
    return match ? Number(match[1]) : undefined;
  };
  const result: MacroResponse = { edible };
  let found = false;
  for (const key of ['calories', 'protein', 'carbs', 'fat'] as const) {
    const value = numberFor(key);
    if (value !== undefined) {
      result[key] = value;
      found = true;
    }
  }
  for (const key of MICRONUTRIENT_KEYS) {
    const value = numberFor(key);
    if (value !== undefined && value >= 0) result[key] = value;
  }
  if (edible === false) return { edible: false };
  return found ? result : null;
};

/** Read micronutrients from either the flat response or a nested object. */
const parseEstimatedMicronutrients = (item: MacroItemResponse): Micronutrients | undefined => {
  const source = item.micronutrients && typeof item.micronutrients === 'object' && !Array.isArray(item.micronutrients)
    ? item.micronutrients
    : item as Record<string, unknown>;
  const out: Micronutrients = {};
  for (const key of MICRONUTRIENT_KEYS) {
    const raw = source[key];
    const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
    if (Number.isFinite(value) && value >= 0 && value < 1_000_000) {
      out[key] = Math.round(value * 1000) / 1000;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
};

const parseMacroResponse = (
  textOut: string,
  userInput: string,
  provider: AiProvider,
): ParsedFoodItem[] => {
  const raw = textOut.replace(/```(?:json)?/gi, '');
  const json = extractJsonObject(raw) || raw;

  let parsed: MacroResponse;
  try {
    parsed = JSON.parse(json);
  } catch {
    const salvaged = salvageTruncatedResponse(raw);
    if (!salvaged) throw new Error(`Failed to parse ${AI_PROVIDERS[provider]} JSON: ${raw.slice(0, 120)}`);
    parsed = salvaged;
  }

  // Older models may still answer with a single flat object; keep that working.
  const hasItems = Array.isArray(parsed.items) && parsed.items.length > 0;
  const responses: MacroItemResponse[] = hasItems
    ? parsed.items!
    : parsed.calories !== undefined || parsed.protein !== undefined || parsed.carbs !== undefined || parsed.fat !== undefined
      ? [parsed as MacroItemResponse]
      : [];

  if (parsed.edible === false || responses.length === 0) {
    throw new Error(`"${userInput}" is not an edible item. Only food, drinks, and supplements can be logged.`);
  }

  const fallbackNames = userInput.split(',').map(part => part.trim()).filter(Boolean);
  return responses.map((item, index) => {
    if (item.edible === false) {
      throw new Error(`"${item.name || userInput}" is not an edible item. Only food, drinks, and supplements can be logged.`);
    }
    const micronutrients = parseEstimatedMicronutrients(item);
    return {
      description: String(item.name || fallbackNames[index] || userInput).trim(),
      calories: Math.max(0, Math.round(Number(item.calories) || 0)),
      protein: Math.max(0, Math.round(Number(item.protein) || 0)),
      carbs: Math.max(0, Math.round(Number(item.carbs) || 0)),
      fat: Math.max(0, Math.round(Number(item.fat) || 0)),
      ...(micronutrients ? { micronutrients } : {}),
    };
  });
};

const isTransient = (error: unknown): boolean =>
  error instanceof AiHttpError
    ? TRANSIENT_STATUSES.has(error.status)
    : error instanceof TypeError || (error instanceof Error && error.name === 'AbortError');

const modelsFor = (provider: AiProvider, ai: StoredAiSettings): string[] => {
  const configured = provider === 'groq' ? ai.groqModel : ai.geminiModel;
  const all = Object.keys(provider === 'groq' ? GROQ_MODELS : GEMINI_MODELS);
  return [configured, ...all.filter(id => id !== configured)];
};

/**
 * Send a prompt through the configured AI provider with the same model and
 * provider failover used for estimates. Returns raw model text.
 */
export const generateAiText = async (
  prompt: string,
  settings: Partial<StoredAiSettings>,
): Promise<{ text: string; provider: AiProvider }> => {
  const ai = normalizeAiSettings(settings);
  const primary = ai.aiProvider;
  const secondary: AiProvider = primary === 'groq' ? 'gemini' : 'groq';
  const plans: AiTarget[] = [];

  const addPlan = (provider: AiProvider) => {
    const apiKey = provider === 'groq' ? ai.groqApiKey : ai.geminiApiKey;
    if (apiKey.trim()) {
      plans.push({ provider, apiKey: apiKey.trim(), model: provider === 'groq' ? ai.groqModel : ai.geminiModel });
    }
  };
  addPlan(primary);
  addPlan(secondary);

  if (plans.length === 0) {
    throw new Error('No AI API key configured. Add a Groq key (recommended) or a Gemini key in Settings.');
  }

  let lastFailure = '';
  let attempts = 0;

  for (const plan of plans) {
    let abandonProvider = false;
    for (let modelIndex = 0; modelIndex < modelsFor(plan.provider, ai).length && !abandonProvider; modelIndex++) {
      const model = modelsFor(plan.provider, ai)[modelIndex];
      const retries = modelIndex === 0 ? MAX_RETRIES_PER_MODEL : 0;
      let capacityExhausted = false;

      for (let retry = 0; retry <= retries; retry++) {
        attempts++;
        try {
          const output = await requestText({ ...plan, model }, prompt);
          return { text: output, provider: plan.provider };
        } catch (error) {
          if (error instanceof AiHttpError && (error.status === 401 || error.status === 403)) {
            lastFailure = error.message;
            abandonProvider = true; // Bad key: sibling models will fail too.
            break;
          }
          if (error instanceof AiHttpError && (error.status === 400 || error.status === 404)) {
            lastFailure = error.message;
            break; // Model-level problem: try another model with the same key.
          }
          if (error instanceof AiEmptyResponseError) {
            lastFailure = error.message;
            break; // Model returned nothing: try another model, then the fallback provider.
          }
          if (!(error instanceof AiHttpError) && !isTransient(error)) throw error;

          lastFailure = error instanceof Error ? error.message : String(error);
          const status = error instanceof AiHttpError ? error.status : 0;
          const retryAfter = error instanceof AiHttpError ? error.retryAfterMs : 0;

          if (CAPACITY_STATUSES.has(status)) {
            if (retry < retries) await sleep(backoffMs(retry, retryAfter));
            else capacityExhausted = true; // Provider-wide congestion; skip sibling models.
          } else if (retry < retries) {
            await sleep(backoffMs(retry, retryAfter));
          }
        }
      }
      if (capacityExhausted) abandonProvider = true;
    }
  }

  const subject = plans.length > 1 ? 'Both AI providers are' : `${AI_PROVIDERS[plans[0].provider]} is`;
  throw new Error(
    `${subject} temporarily unavailable after ${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}. ` +
    `${lastFailure.slice(0, 140)} Try again in a minute, or switch providers in Settings.`,
  );
};

/**
 * Estimate one item. The configured provider is tried first; if it is
 * unavailable, the other provider's key (when present) is used as a fallback.
 * Only transient failures are retried, and capacity failures skip siblings.
 */
const parseSingleFood = async (
  text: string,
  settings: StoredAiSettings,
): Promise<ParsedFoodItem> => {
  const { text: output, provider } = await generateAiText(buildPrompt(text), settings);
  return parseMacroResponse(output, text, provider)[0];
};

/**
 * Each comma-separated food is its own item. Asking for one short, flat
 * estimate per item avoids long JSON arrays getting truncated by the model.
 */
export const parseFoodWithAI = async (
  text: string,
  settings: StoredAiSettings,
): Promise<ParsedFoodItem[]> => {
  const segments = splitMealItems(text);
  if (segments.length === 0) throw new Error('Nothing to log.');
  return Promise.all(segments.map(segment => parseSingleFood(segment, settings)));
};
