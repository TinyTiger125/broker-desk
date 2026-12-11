-- Independent from the flat C3 field catalog. Old records have no grouped review state.
ALTER TABLE properties ADD COLUMN IF NOT EXISTS review_state JSONB;
