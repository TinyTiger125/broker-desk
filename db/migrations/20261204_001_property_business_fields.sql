-- C3 property business fields. Keep the legacy columns for compatibility with
-- quotations, imports and older records while storing the source-aligned rows
-- as a tenant-scoped JSON object.
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS business_fields JSONB NOT NULL DEFAULT '{}'::jsonb;
