const fs = require('fs');

const app = fs.readFileSync('js/core-time.js', 'utf8') + fs.readFileSync('js/core-default-data.js', 'utf8') + fs.readFileSync('js/core-persistence.js', 'utf8') + fs.readFileSync('js/core-helpers.js', 'utf8') + fs.readFileSync('js/core-engines.js', 'utf8') + fs.readFileSync('js/core-nav.js', 'utf8') + fs.readFileSync('js/core-shell.js', 'utf8') + fs.readFileSync('js/app.js', 'utf8');
const dataStr = app.substring(app.indexOf('DEFAULT_MASTER_DATA ='), app.indexOf('loadDataFromStorage'));
const jsonStr = dataStr.substring(dataStr.indexOf('{'), dataStr.lastIndexOf('};') + 1);
const data = eval('(' + jsonStr + ')');

console.log('=== All Reps in DEFAULT_MASTER_DATA ===');
const reps = data.users.filter(u => u.role === 'medical_rep' || u.role === 'rep');
reps.forEach(r => {
  console.log(`${r.id} | ${r.employeeCode} | ${r.name} | ${r.email}`);
});

console.log('\nAreas for rep1 old check:');
console.log(data.areas.map(a => `${a.name}: repId=${a.repId}`));
