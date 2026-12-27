import type { FoodCategory, FoodIdentification, PortionUnit, PreparationStyle } from './types';

/**
 * Generic food vocabulary used only to separate a possible brand/restaurant
 * prefix from the dish. It deliberately contains no restaurant or brand names.
 */
const FOOD_WORDS = new Set([
  'roll', 'rolls', 'burger', 'burgers', 'pizza', 'pizzas', 'pasta', 'noodle', 'noodles', 'rice', 'biryani',
  'curry', 'dal', 'daal', 'paneer', 'paratha', 'parathas', 'parotta', 'roti', 'rotis', 'chapati', 'chapatis', 'chappati', 'chappatis', 'phulka', 'phulkas', 'naan', 'kulcha',
  'dosa', 'dosas', 'idli', 'idlis', 'vada', 'vadas', 'samosa', 'samosas', 'sandwich', 'sandwiches', 'wrap',
  'wraps', 'salad', 'salads', 'soup', 'soups', 'coffee', 'tea', 'chai', 'toast', 'bread', 'butter', 'cheese',
  'egg', 'eggs', 'chicken', 'mutton', 'beef', 'pork', 'fish', 'prawn', 'prawns', 'veg', 'vegetable',
  'vegetables', 'masala', 'gravy', 'bowl', 'bowls', 'meal', 'meals', 'combo', 'fries', 'coke', 'cola',
  'shake', 'milkshake', 'cake', 'cakes', 'cookie', 'cookies', 'biscuit', 'biscuits', 'chips', 'chocolate',
  'ice', 'cream', 'curd', 'yogurt', 'yoghurt', 'milk', 'lassi', 'smoothie', 'juice', 'water', 'oats',
  'cereal', 'muesli', 'pancake', 'pancakes', 'waffle', 'waffles', 'momo', 'momos', 'manchurian',
  'chowmein', 'chow', 'mein', 'nuggets', 'nugget', 'strips', 'popcorn', 'pudding', 'pie', 'tart',
  'aloo', 'gobi', 'chole', 'chana', 'rajma', 'kadhi', 'poha', 'upma', 'khichdi', 'sambar', 'rasam',
  'thali', 'pav', 'bhaji', 'misal', 'dhokla', 'khaman', 'thepla', 'uttapam', 'pongal', 'halwa', 'kheer',
  'ladoo', 'laddu', 'barfi', 'jalebi', 'pakora', 'pakoras', 'bhajji', 'bhajji', 'cutlet', 'cutlets',
  'tikka', 'tandoori', 'kebab', 'kebabs', 'shawarma', 'falafel', 'hummus', 'pita', 'taco', 'tacos',
  'burrito', 'quesadilla', 'nachos', 'sushi', 'ramen', 'pho', 'dumpling', 'dumplings', 'steak', 'bacon',
  'sausage', 'ham', 'turkey', 'duck', 'lamb', 'sauce', 'dip', 'dressing', 'jam', 'honey', 'sugar',
  'salt', 'pepper', 'oil', 'ghee', 'flour', 'atta', 'maida', 'semolina', 'sooji', 'besan', 'lentil',
  'lentils', 'beans', 'corn', 'peas', 'potato', 'potatoes', 'onion', 'onions', 'tomato', 'tomatoes',
  'spinach', 'palak', 'mushroom', 'mushrooms', 'capsicum', 'carrot', 'carrots', 'cucumber', 'lettuce',
  'fruit', 'fruits', 'apple', 'banana', 'orange', 'mango', 'berry', 'berries', 'nuts', 'almond',
  'almonds', 'cashew', 'cashews', 'peanut', 'peanuts', 'raisin', 'raisins', 'protein', 'powder',
  'bar', 'bars', 'granola', 'yoghurt', 'smoothie', 'latte', 'espresso', 'americano', 'cappuccino',
  'mocha', 'frappe', 'soda', 'beer', 'wine', 'whisky', 'vodka', 'rum', 'cocktail', 'mocktail',
]);

/** Flavor/variant words that belong to the dish, not to the brand prefix. */
export const FLAVOR_WORDS = new Set([
  'vanilla', 'chocolate', 'strawberry', 'mango', 'butterscotch', 'pistachio', 'pista',
  'kesar', 'saffron', 'caramel', 'coffee', 'cappuccino', 'mocha', 'cookies', 'berry', 'berries',
  'fruit', 'banana', 'orange', 'lemon', 'lime', 'rose', 'elaichi', 'cardamom', 'badam', 'almond',
  'coconut', 'hazelnut', 'peanut', 'peanuts', 'tender',
]);

/** Modifier words that may sit inside the dish name without turning it into a brand. */
const MODIFIER_WORDS = new Set([
  'veg', 'vegetarian', 'nonveg', 'non', 'vegan', 'egg', 'eggless', 'cheese', 'cheesy', 'butter',
  'buttery', 'plain', 'dry', 'spicy', 'sweet', 'hot', 'cold', 'iced', 'fresh', 'grilled', 'fried',
  'baked', 'steamed', 'boiled', 'roasted', 'raw', 'homemade', 'home', 'made', 'extra', 'large',
  'medium', 'small', 'single', 'double', 'mini', 'jumbo', 'classic', 'original', 'crispy', 'creamy',
  'masala', 'tandoori', 'peri', 'peri-peri', 'barbeque', 'bbq', 'smoked', 'whole', 'wheat',
  'multigrain', 'brown', 'white', 'red', 'green', 'black', 'sweet', 'salted', 'unsalted', 'low', 'fat',
  'sugar', 'free', 'diet', 'zero', 'lite', 'light', 'regular', 'special', 'deluxe', 'premium',
  ...FLAVOR_WORDS,
]);

const VARIANT_WORDS = new Set([
  'veg', 'vegetarian', 'nonveg', 'non-veg', 'vegan', 'egg', 'eggless', 'cheese', 'cheesy', 'butter',
  'buttery', 'spicy', 'sweet', 'sugar', 'sugarless', 'plain', 'dry', 'extra', 'large', 'medium',
  'small', 'single', 'double', 'mini', 'jumbo', 'classic', 'original', 'crispy', 'creamy', 'grilled',
  'fried', 'baked', 'steamed', 'boiled', 'roasted', 'raw', 'tandoori', 'smoked', 'whole', 'wheat',
  'multigrain', 'brown', 'diet', 'zero', 'lite', 'light', 'premium', 'deluxe',
  ...FLAVOR_WORDS,
]);

const PREPARATION_WORDS: Record<string, PreparationStyle> = {
  fried: 'fried', fry: 'fried', grilled: 'grilled', grill: 'grilled', baked: 'baked', bake: 'baked',
  steamed: 'steamed', steam: 'steamed', boiled: 'boiled', boil: 'boiled', roasted: 'roasted',
  roast: 'roasted', raw: 'raw', homemade: 'homemade', 'home-made': 'homemade',
};

const COMPOUND_PHRASES = [
  'mac and cheese', 'fish and chips', 'bread and butter', 'peanut butter and jelly',
  'salt and pepper', 'rice and beans', 'chicken and waffles', 'surf and turf',
];

const COUNTRY_WORDS: Record<string, string> = {
  india: 'IN', indian: 'IN', usa: 'US', us: 'US', america: 'US', american: 'US', uk: 'GB',
  britain: 'GB', british: 'GB', canada: 'CA', canadian: 'CA', australia: 'AU', australian: 'AU',
  uae: 'AE', dubai: 'AE', singapore: 'SG', japan: 'JP', japanese: 'JP', china: 'CN', chinese: 'CN',
  italy: 'IT', italian: 'IT', mexico: 'MX', mexican: 'MX', thai: 'TH', thailand: 'TH',
};

const PACKAGING_CUES = /\b(packet|pack|pouch|sachet|bottle|can|tin|jar|box|bar|biscuit|cookie|chips|namkeen|instant|ready to eat|ready-to-eat|net wt|serving pack|tetra|carton|k-cup|pod)\b/i;
const PACKAGE_WORDS = /\b(packet|pack|pouch|sachet|bottle|can|tin|jar|box|tetra|carton)\b/gi;
const RESTAURANT_CUES = /\b(restaurant|ristorante|cafe|coffee shop|kitchen|bistro|diner|menu|outlet|fast food|takeaway|take-out|takeout|delivery|food court|cloud kitchen)\b/i;
const HOMEMADE_CUES = /\b(home ?made|homemade|ghar ka|ghar ki|at home|my own|leftover|left over)\b/i;

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, half: 0.5, quarter: 0.25, 'a half': 0.5, 'one and a half': 1.5,
  'two and a half': 2.5, couple: 2, few: 3,
};

const UNIT_ALIASES: [RegExp, PortionUnit][] = [
  [/^(kg|kgs|kilogram|kilograms)$/i, 'kilogram'],
  [/^(g|gm|gms|gram|grams)$/i, 'gram'],
  [/^(ml|millilitre|millilitres|milliliter|milliliters)$/i, 'millilitre'],
  [/^(l|lt|ltr|litre|litres|liter|liters)$/i, 'litre'],
  [/^(cup|cups|katori|katoris)$/i, 'cup'],
  [/^(tbsp|tablespoon|tablespoons)$/i, 'tablespoon'],
  [/^(tsp|teaspoon|teaspoons)$/i, 'teaspoon'],
  [/^(slice|slices)$/i, 'slice'],
  [/^(piece|pieces|pc|pcs|nos|no)$/i, 'piece'],
  [/^(bowl|bowls)$/i, 'bowl'],
  [/^(plate|plates|thali|thalis)$/i, 'plate'],
  [/^(pack|packs|packet|packets|box|boxes)$/i, 'pack'],
  [/^(serving|servings|portion|portions)$/i, 'serving'],
  [/^(glass|glasses)$/i, 'glass'],
  [/^(can|cans|bottle|bottles)$/i, 'can'],
];

export function parseQuantity(input: string): { quantity: number; unit: PortionUnit; explicit: boolean; text?: string; rest: string } {
  let text = input.trim();
  let quantity = 1;
  let unit: PortionUnit = 'unknown';
  let explicit = false;
  let consumed = '';

  // "1.5", "2", "2 x", "1/2", "one and a half", "two"
  const numberPattern = /^((?:\d+(?:[.,]\d+)?)|(?:\d+\s*\/\s*\d+)|(?:one and a half)|(?:two and a half)|(?:a half)|(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|quarter|couple|few))\b/i;
  const numberMatch = text.match(numberPattern);
  if (numberMatch) {
    const raw = numberMatch[1].toLowerCase().replace(',', '.');
    let value: number;
    if (/^\d+\s*\/\s*\d+$/.test(raw)) {
      const [a, b] = raw.split('/').map(Number);
      value = b ? a / b : NaN;
    } else {
      value = NUMBER_WORDS[raw] ?? Number(raw);
    }
    if (Number.isFinite(value) && value > 0) {
      quantity = value;
      explicit = true;
      consumed = numberMatch[0];
      text = text.slice(numberMatch[0].length).trim();
      text = text.replace(/^x\s+/i, '').trim();

      const multi = text.match(/^x?\s*(\d+(?:[.,]\d+)?)\s*(kg|g|gm|gms|grams?|ml|millilitres?|milliliters?|l|litres?|liters?)\b/i);
      if (multi) {
        quantity *= Number(multi[1].replace(',', '.'));
        for (const [re, u] of UNIT_ALIASES) {
          if (re.test(multi[2])) { unit = u; break; }
        }
        consumed += ` ${multi[0].trim()}`;
        text = text.slice(multi[0].length).trim();
      } else {
        const unitMatch = text.match(/^([a-zA-Z]+)\b/);
        if (unitMatch) {
          for (const [re, u] of UNIT_ALIASES) {
            if (re.test(unitMatch[1])) {
              unit = u;
              consumed += ` ${unitMatch[1]}`;
              text = text.slice(unitMatch[1].length).trim();
              break;
            }
          }
        }
      }
    }
  } else {
    // A trailing/embedded count with a portion unit: "Pizza 2 slices".
    const countMatch = text.match(/\b(\d+(?:[.,]\d+)?)\s*(slices?|pieces?|pcs?|bowls?|plates?|cups?|servings?|packs?|packets?|glasses?|cans?|bottles?)\b/i);
    if (countMatch) {
      const value = Number(countMatch[1].replace(',', '.'));
      if (Number.isFinite(value) && value > 0) {
        quantity = value;
        explicit = true;
        for (const [re, u] of UNIT_ALIASES) {
          if (re.test(countMatch[2])) { unit = u; break; }
        }
        consumed = countMatch[0];
        text = text.replace(countMatch[0], ' ').replace(/\s+/g, ' ').trim();
      }
    }
    // A bare weight/volume anywhere, e.g. "paneer 200 g" or "250ml lassi".
    if (!explicit) {
      const weightMatch = text.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|g|gm|gms|grams?|ml|millilitres?|l|litres?|liters?)\b/i);
      if (weightMatch) {
        quantity = Number(weightMatch[1].replace(',', '.'));
        for (const [re, u] of UNIT_ALIASES) {
          if (re.test(weightMatch[2])) { unit = u; break; }
        }
        explicit = Number.isFinite(quantity) && quantity > 0;
        consumed = weightMatch[0];
        text = text.replace(weightMatch[0], ' ').replace(/\s+/g, ' ').trim();
      }
    }
  }

  // Plural dish nouns imply pieces: "two paneer parathas".
  if (explicit && unit === 'unknown' && /\b\w+s\b/i.test(text) && !/\b(less|glass|bass|dress)\b/i.test(text)) {
    unit = 'piece';
  }
  return { quantity, unit, explicit, text: consumed || undefined, rest: text };
}

function titleCase(s: string): string {
  return s.replace(/\b[a-z]/g, c => c.toUpperCase());
}

function isFoodish(token: string): boolean {
  const t = token.toLowerCase().replace(/[^a-z0-9'-]/g, '');
  return FOOD_WORDS.has(t) || MODIFIER_WORDS.has(t) || PREPARATION_WORDS[t] !== undefined;
}

/** Split a possible brand/restaurant prefix from the dish using generic vocabulary. */
export function splitEntity(text: string): { entity?: string; item: string } {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { item: text.trim() };

  // Possessive brand: "Brand's Item name".
  const possessive = words.findIndex(w => /'s$/i.test(w) || /’s$/i.test(w));
  if (possessive >= 0 && possessive < words.length - 1) {
    return {
      entity: words.slice(0, possessive + 1).join(' '),
      item: words.slice(possessive + 1).join(' '),
    };
  }

  // Leading run before a suffix made entirely of food/modifier words.
  for (let i = 1; i < words.length; i++) {
    if (isFoodish(words[i]) && words.slice(i).every(isFoodish)) {
      const prefix = words.slice(0, i);
      // Prefix must contain a brand-like token; an all-food phrase like
      // "paneer parathas" or "cheese roll" has no entity.
      if (!prefix.some(w => !isFoodish(w))) break;
      return { entity: prefix.join(' '), item: words.slice(i).join(' ') };
    }
  }
  return { item: text.trim() };
}

export function splitComponents(text: string): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (COMPOUND_PHRASES.some(p => normalized.toLowerCase().includes(p))) {
    // Still allow a comma or plus-separated second component.
    const parts = normalized.split(/\s*[,+&]\s*/).map(s => s.trim()).filter(Boolean);
    return parts.length > 1 ? parts : [normalized];
  }
  const parts = normalized
    .split(/\s*(?:,|\+|&|\bwith\b|\band\b)\s*/i)
    .map(s => s.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts : [normalized];
}

function extractVariants(text: string): string[] {
  const tokens = text.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const out = new Set<string>();
  for (const token of tokens) {
    const clean = token.replace(/[^a-z0-9-]/g, '');
    if (VARIANT_WORDS.has(clean)) out.add(clean);
  }
  const negatives = text.match(/\b(no|without)\s+([a-z-]+)/gi);
  if (negatives) for (const n of negatives) out.add(n.toLowerCase().replace(/\s+/g, ' '));
  return [...out];
}

/** Common home-cooked staples; branded/packaged versions still use normal providers. */
const HOME_COOKED_STAPLES = new Set([
  'roti', 'rotis', 'chapati', 'chapatis', 'phulka', 'phulkas', 'fulka', 'fulkas',
  'chutney', 'chutneys',
]);

function isDefaultHomemade(item: string): boolean {
  const words = item.toLowerCase().split(/[\s-]+/).map(w => w.replace(/[^a-z]/g, '')).filter(Boolean);
  if (words.length === 0) return false;
  return words.some(w => HOME_COOKED_STAPLES.has(w))
    && words.every(w => HOME_COOKED_STAPLES.has(w) || MODIFIER_WORDS.has(w) || FOOD_WORDS.has(w));
}

function extractPreparation(text: string): PreparationStyle {
  for (const token of text.toLowerCase().split(/[\s,]+/)) {
    const clean = token.replace(/[^a-z-]/g, '');
    if (PREPARATION_WORDS[clean]) return PREPARATION_WORDS[clean];
  }
  return 'unknown';
}

function extractCountry(text: string): string | undefined {
  for (const token of text.toLowerCase().split(/[\s,]+/)) {
    const clean = token.replace(/[^a-z]/g, '');
    if (COUNTRY_WORDS[clean]) return COUNTRY_WORDS[clean];
  }
  return undefined;
}

export function identifyFood(input: string, countryHint?: string): FoodIdentification {
  const original = input.trim();
  const parsed = parseQuantity(original);
  const variants = extractVariants(original);
  const country = extractCountry(original) ?? countryHint;
  const ambiguities: string[] = [];

  // Remove packaging/restaurant/homemade cues from the dish name.
  let working = parsed.rest
    .replace(PACKAGE_WORDS, ' ')
    .replace(RESTAURANT_CUES, ' ')
    .replace(HOMEMADE_CUES, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  working = working.replace(/^[-–—:]+|[-–—:]+$/g, '').trim();
  if (!working) working = parsed.rest || original;

  const { entity, item } = splitEntity(working);
  const foodName = titleCase(item);
  const defaultHomemade = !entity && !PACKAGING_CUES.test(original) && isDefaultHomemade(item);
  const preparation: PreparationStyle = HOMEMADE_CUES.test(original)
    ? 'homemade'
    : defaultHomemade ? 'homemade' : extractPreparation(original);

  let category: FoodCategory;
  if (splitComponents(original).length > 1) category = 'mixed';
  else if (preparation === 'homemade' || HOMEMADE_CUES.test(original)) category = 'homemade';
  else if (PACKAGING_CUES.test(original)) category = 'packaged';
  else if (entity || RESTAURANT_CUES.test(original)) category = 'restaurant';
  else category = 'generic';

  if (!parsed.explicit) ambiguities.push('portion size not specified');
  if (entity) ambiguities.push('entity inferred from text; not yet confirmed by a source');
  if (category === 'mixed') ambiguities.push('meal contains multiple components; resolved separately');

  const searchTerms = [...new Set([
    entity ? `${entity} ${foodName}` : '',
    foodName,
    item,
    parsed.rest.replace(/\s+/g, ' ').trim(),
    original,
  ].filter(Boolean))];

  return {
    original,
    foodName,
    entity,
    entitySource: entity ? 'text' : 'none',
    menuItem: entity ? foodName : undefined,
    category,
    preparation,
    variants,
    quantity: parsed.quantity,
    unit: parsed.unit,
    quantityExplicit: parsed.explicit,
    country,
    searchTerms,
    ambiguities,
    components: category === 'mixed' ? splitComponents(original) : undefined,
  };
}
