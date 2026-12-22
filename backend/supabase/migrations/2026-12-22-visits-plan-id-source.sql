-- A planned visit used to lose the plan it came from on the way to the server: the
-- screens show "Planned & Executed" from visit.planId / visit.source, and neither was
-- stored, so a reloaded visit looked like "Actual without Plan".
-- Existing rows stay NULL and read as an unplanned visit, which is what they were.
ALTER TABLE visits ADD COLUMN IF NOT EXISTS plan_id TEXT;
ALTER TABLE visits ADD COLUMN IF NOT EXISTS source TEXT;
