-- Add nutrition provenance and barcode columns to synced entries.
-- All columns are nullable so existing rows and older clients remain valid.
ALTER TABLE public.entries
  ADD COLUMN IF NOT EXISTS barcode TEXT,
  ADD COLUMN IF NOT EXISTS nutrition_source TEXT,
  ADD COLUMN IF NOT EXISTS nutrition_basis TEXT,
  ADD COLUMN IF NOT EXISTS consumed_amount DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS confidence TEXT,
  ADD COLUMN IF NOT EXISTS source_name TEXT,
  ADD COLUMN IF NOT EXISTS source_url TEXT,
  ADD COLUMN IF NOT EXISTS resolution_method TEXT,
  ADD COLUMN IF NOT EXISTS evidence_json TEXT;
