-- Rejected/approved plans are real visit statuses; the old CHECK refused them.
ALTER TABLE visits DROP CONSTRAINT IF EXISTS visits_status_check;
ALTER TABLE visits ADD CONSTRAINT visits_status_check
  CHECK (status IN ('planned', 'completed', 'missed', 'pending_approval', 'approved', 'rejected', 'cancelled'));
