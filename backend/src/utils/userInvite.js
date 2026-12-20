'use strict';
const crypto = require('crypto');

function resolveInitialPassword(input = {}) {
  const raw = input && input.password !== undefined && input.password !== null
    ? String(input.password)
    : '';
  if (raw.length > 0) {
    return { generated: false, mustChangePassword: true };
  }
  return { generated: true, mustChangePassword: true };
}

function generateRandomInitialPassword() {
  return crypto.randomBytes(32).toString('base64url');
}

module.exports = {
  resolveInitialPassword,
  generateRandomInitialPassword
};
