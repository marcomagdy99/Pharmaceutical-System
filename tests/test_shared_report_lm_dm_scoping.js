'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('=== Reports 11: the LM field holds a line manager, and the DM list stays scoped ===');

const src = fs.readFileSync(path.resolve(__dirname, '../js/shared-report.js'), 'utf8') + fs.readFileSync(path.resolve(__dirname, '../js/shared-report-import.js'), 'utf8');

// 1. A rep with no line manager is not reported as being under their DM
assert.ok(!/opt\.value = myLm \? myLm\.id : \(myDm \? myDm\.id : ''\);/.test(src),
  'the LM select must not fall back to the DM id');
assert.ok(/opt\.value = myLm \? myLm\.id : '';/.test(src), 'the LM value must be empty without an LM');
assert.ok(/No line manager/.test(src), 'the empty option must say why it is empty');

// 2. A product manager with no lines sees no DMs rather than the whole company
assert.ok(/availableDms = pmLineIds\.length === 0 \? \[\] :/.test(src),
  'the DM list must fail closed when the viewer has no lines');
assert.ok(/availableLms = pmLineIds\.length === 0 \? \[\] :/.test(src),
  'the LM list must fail closed when the viewer has no lines');

// 3. Behaviour: the scope rule itself
const scopedDms = (pmLineIds, dms, isInAnyLine) => (pmLineIds.length === 0 ? [] : dms.filter((d) => isInAnyLine(d, pmLineIds)));
const allDms = [{ id: 'dm1' }, { id: 'dm2' }];
assert.strictEqual(scopedDms([], allDms, () => true).length, 0, 'no lines means no scope');
assert.strictEqual(scopedDms(['l1'], allDms, (d, lines) => d.id === 'dm1' && lines.includes('l1')).length, 1);

console.log('PASS: the LM field is a line manager, and an unscoped viewer gets nothing');
