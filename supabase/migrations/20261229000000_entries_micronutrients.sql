-- Persist per-entry micronutrient values as a JSON object keyed by nutrient.
-- Nullable so existing rows and older clients remain valid.
ALTER TABLE public.entries
  ADD COLUMN IF NOT EXISTS micronutrients_json TEXT;
