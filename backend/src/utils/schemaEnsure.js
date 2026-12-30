'use strict';
const { query } = require('../config/db');

let ensured = false;

async function ensureUserAuthColumns() {
  if (ensured) return;
  await query('ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0');
  await query('ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_url TEXT');
  ensured = true;
}

let visitColumnsEnsured = false;
async function ensureVisitColumns() {
  if (visitColumnsEnsured) return;
  await query(`ALTER TABLE visits ADD COLUMN IF NOT EXISTS double_with_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await query(`ALTER TABLE visits ADD COLUMN IF NOT EXISTS plan_stage TEXT`);
  await query(`ALTER TABLE visits ADD COLUMN IF NOT EXISTS plan_approvals JSONB NOT NULL DEFAULT '{}'::jsonb`);
  await query(`ALTER TABLE visits ADD COLUMN IF NOT EXISTS plan_chain JSONB`);
  await query(`ALTER TABLE visits ADD COLUMN IF NOT EXISTS approved_by TEXT`);
  await query(`ALTER TABLE visits ADD COLUMN IF NOT EXISTS rejection_reason TEXT`);
  await query(`ALTER TABLE visits ADD COLUMN IF NOT EXISTS rejected_by TEXT`);
  visitColumnsEnsured = true;
}

module.exports = {
  ensureUserAuthColumns,
  ensureVisitColumns
};
