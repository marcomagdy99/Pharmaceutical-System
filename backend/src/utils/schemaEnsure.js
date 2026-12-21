'use strict';
const { query } = require('../config/db');

let ensured = false;

async function ensureUserAuthColumns() {
  if (ensured) return;
  await query('ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0');
  ensured = true;
}

module.exports = {
  ensureUserAuthColumns
};
