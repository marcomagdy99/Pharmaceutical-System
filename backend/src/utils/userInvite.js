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

function isStrongPassword(pw) {
  if (typeof pw !== 'string') return false;
  if (pw.length < 8) return false;
  if (Buffer.byteLength(pw, 'utf8') > 72) return false;
  if (!/[a-zA-Z]/.test(pw)) return false;
  if (!/[0-9]/.test(pw)) return false;
  return true;
}

module.exports = {
  resolveInitialPassword,
  generateRandomInitialPassword,
  isStrongPassword
};
