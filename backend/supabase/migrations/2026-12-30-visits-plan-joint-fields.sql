-- Joint companions, plan approval stage/history and approver were dropped on save.
ALTER TABLE visits ADD COLUMN IF NOT EXISTS double_with_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE visits ADD COLUMN IF NOT EXISTS plan_stage TEXT;
ALTER TABLE visits ADD COLUMN IF NOT EXISTS plan_approvals JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE visits ADD COLUMN IF NOT EXISTS approved_by TEXT;
