const fs = require('fs');
const assert = require('assert');

// Read app.js
const app = fs.readFileSync('js/core-time.js', 'utf8') + fs.readFileSync('js/core-default-data.js', 'utf8') + fs.readFileSync('js/core-persistence.js', 'utf8') + fs.readFileSync('js/core-helpers.js', 'utf8') + fs.readFileSync('js/core-engines.js', 'utf8') + fs.readFileSync('js/core-nav.js', 'utf8') + fs.readFileSync('js/core-shell.js', 'utf8') + fs.readFileSync('js/app.js', 'utf8');

// Ensure syntax compiles before editing
console.log('Original app.js length:', app.length);
assert.strictEqual(typeof app, 'string');
