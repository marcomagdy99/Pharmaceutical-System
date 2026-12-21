-- Widen the leaves status CHECK so the table accepts the statuses the workflow
-- engine produces. The app already emits pending_dm / pending_lm / pending_bu /
-- pending_hr and cancelled; the original constraint only allowed pending,
-- approved and rejected, so the first writer that persists a workflow status
-- fails on the constraint.
ALTER TABLE leaves DROP CONSTRAINT IF EXISTS leaves_status_check;
ALTER TABLE leaves ADD CONSTRAINT leaves_status_check CHECK (status IN (
  'draft', 'pending', 'pending_dm', 'pending_lm', 'pending_bu', 'pending_pm',
  'pending_hr', 'pending_admin', 'approved', 'rejected', 'cancelled'
));
