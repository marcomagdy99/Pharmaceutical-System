-- Phase 2 prerequisite: widen expenses and services status CHECK constraints
-- so normalized tables accept every status used by the workflow engine.
ALTER TABLE expenses DROP CONSTRAINT IF EXISTS expenses_status_check;
ALTER TABLE expenses ADD CONSTRAINT expenses_status_check CHECK (status IN (
  'draft', 'pending', 'pending_dm', 'pending_lm', 'pending_bu', 'pending_pm',
  'pending_hr', 'pending_admin', 'approved', 'disbursed', 'rejected', 'cancelled'
));

ALTER TABLE services DROP CONSTRAINT IF EXISTS services_status_check;
ALTER TABLE services ADD CONSTRAINT services_status_check CHECK (status IN (
  'draft', 'pending', 'pending_dm', 'pending_lm', 'pending_bu', 'pending_pm',
  'pending_hr', 'pending_admin', 'pending_shared', 'approved', 'rejected', 'cancelled'
));
