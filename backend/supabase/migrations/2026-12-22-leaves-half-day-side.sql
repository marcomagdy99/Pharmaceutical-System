-- A half-day leave now carries which half it takes off. Existing rows stay NULL and
-- are read as the company's halfDayPart setting, then the afternoon, so nothing has
-- to be backfilled.
ALTER TABLE leaves ADD COLUMN IF NOT EXISTS half_day_side TEXT;
ALTER TABLE leaves DROP CONSTRAINT IF EXISTS leaves_half_day_side_check;
ALTER TABLE leaves ADD CONSTRAINT leaves_half_day_side_check
  CHECK (half_day_side IS NULL OR half_day_side IN ('am', 'pm'));
