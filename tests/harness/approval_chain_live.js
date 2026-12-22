/**
 * The five approval paths, over real HTTP against real PostgreSQL.
 * No stubs: users, settings and the master payload are real rows.
 *
 * This is not part of run_all.js because it needs a live server and a live database. To run
 * it, start PostgreSQL, then:
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:55432/postgres \
 *   NODE_PATH=backend/node_modules TZ=Africa/Cairo \
 *   node tests/harness/approval_chain_live.js
 *
 * The script starts the server itself on port 4601, seeds six users and the company
 * settings, and prints one PASS or FAIL line per check.
 */
const { spawn } = require('child_process');
const path = require('path');
const jwt = require('jsonwebtoken');
const { Client } = require('pg');

const REPO = '/tmp/repo';
const DATABASE_URL = 'postgresql://postgres@127.0.0.1:55432/postgres';
const PORT = 4601;
const BASE = `http://127.0.0.1:${PORT}`;
const JWT_SECRET = 'approval-harness-secret';

const results = [];
let failures = 0;
function check(label, ok, detail) {
  results.push({ label, ok, detail });
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  <- ${detail}`}`);
}

async function call(method, url, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch (e) { parsed = text; }
  return { status: res.status, body: parsed };
}

const USERS = [
  ['u_gm', 'general_manager', null],
  ['u_hr', 'hr', null],
  ['u_ad', 'admin', null],
  ['u_lm', 'line_manager', null],
  ['u_dm', 'district_manager', 'u_lm'],
  ['u_rep', 'medical_rep', 'u_dm']
];

async function seed(db) {
  for (const [id, role, manager] of USERS) {
    await db.query(
      `INSERT INTO users (id, name, email, password_hash, role, status, token_version, manager_id, line_id)
       VALUES ($1, $2, $3, 'x', $4, 'Active', 0, $5, 'l1')
       ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, status = 'Active', manager_id = EXCLUDED.manager_id, line_id = 'l1', token_version = 0`,
      [id, id, `${id}@example.test`, role, manager]
    );
  }
  await db.query(
    `INSERT INTO company_settings (id, settings, version)
     VALUES ('default', $1::jsonb, 1)
     ON CONFLICT (id) DO UPDATE SET settings = EXCLUDED.settings`,
    [JSON.stringify({ approvalWorkflows: { leaves: { requireDM: true, requireLM: true, requireHR: true } } })]
  );
  const skeleton = {
    users: USERS.map(([id, role, manager]) => ({ id, name: id, role, status: 'Active', lineId: 'l1', managerId: manager })),
    productLines: [{ id: 'l1', name: 'Line 1' }],
    areas: [],
    doctors: [],
    pharmacies: [],
    hospitals: [],
    expenses: [],
    services: [],
    leaves: [],
    visits: [],
    notifications: [],
    distributors: [],
    companySettings: { approvalWorkflows: { leaves: { requireDM: true, requireLM: true, requireHR: true } } }
  };
  await db.query(`INSERT INTO app_state (key, payload, updated_at, updated_by) VALUES ('master_data', $1::jsonb, NOW(), 'seed')
                  ON CONFLICT (key) DO UPDATE SET payload = $1::jsonb, updated_at = NOW()`, [JSON.stringify(skeleton)]);
}

function token(userId) {
  return jwt.sign({ sub: userId, tv: 0 }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
}

async function readState(db) {
  const res = await db.query(`SELECT payload, updated_at FROM app_state WHERE key = 'master_data'`);
  return { payload: (res.rows[0] && res.rows[0].payload) || {}, updatedAt: res.rows[0] && res.rows[0].updated_at };
}

/** Save the whole payload as this user, the way the client does. */
async function saveAs(db, userId, mutate) {
  const { payload, updatedAt } = await readState(db);
  const next = JSON.parse(JSON.stringify(payload));
  next.leaves = Array.isArray(next.leaves) ? next.leaves : [];
  mutate(next);
  const res = await call('PUT', '/api/state/master', { token: token(userId), body: { payload: next, baseUpdatedAt: updatedAt } });
  return res;
}

async function leaveById(db, id) {
  const { payload } = await readState(db);
  return (payload.leaves || []).find((l) => l && l.id === id) || null;
}

(async () => {
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();
  await seed(db);

  const child = spawn(process.execPath, ['api/index.js'], {
    cwd: path.join(REPO, 'backend'),
    env: { ...process.env, NODE_ENV: 'development', PORT: String(PORT), DATABASE_URL, JWT_SECRET, JWT_EXPIRES_IN: '1h' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const logLines = [];
  child.stdout.on('data', (d) => logLines.push(String(d)));
  child.stderr.on('data', (d) => logLines.push(String(d)));

  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`server exited: ${logLines.join('')}`);
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) break; } catch (e) {}
    await new Promise((r) => setTimeout(r, 200));
  }

  try {
    // 1. A GM's own leave auto-approves and says why.
    let res = await saveAs(db, 'u_gm', (p) => p.leaves.push({ id: 'lv-gm', requesterId: 'u_gm', status: 'pending_dm', days: 2 }));
    let row = await leaveById(db, 'lv-gm');
    check('1. GM leave auto-approves', res.status === 200 && row && row.status === 'approved', `http ${res.status} status ${row && row.status} ${JSON.stringify(res.body).slice(0, 200)}`);
    check('1b. the record says it was automatic', row && row.autoApproval && row.autoApproval.reason === 'self_approval_bypass' && Boolean(row.autoApproval.decidedAt), JSON.stringify(row && row.autoApproval));

    // 2. An HR leave does the same.
    res = await saveAs(db, 'u_hr', (p) => p.leaves.push({ id: 'lv-hr', requesterId: 'u_hr', status: 'pending_dm', days: 1 }));
    row = await leaveById(db, 'lv-hr');
    check('2. HR leave auto-approves', res.status === 200 && row && row.status === 'approved', `http ${res.status} status ${row && row.status}`);
    check('2b. the record says it was automatic', row && row.autoApproval && row.autoApproval.reason === 'self_approval_bypass', JSON.stringify(row && row.autoApproval));

    // 3. A rep's leave walks dm, lm, hr, and refuses skips and backwards moves.
    res = await saveAs(db, 'u_rep', (p) => p.leaves.push({ id: 'lv-rep', requesterId: 'u_rep', status: 'approved', days: 3 }));
    row = await leaveById(db, 'lv-rep');
    check('3. a rep leave starts on the first step, not on the status the client asked for', res.status === 200 && row && row.status === 'pending_dm', `http ${res.status} status ${row && row.status}`);

    res = await saveAs(db, 'u_dm', (p) => { const l = p.leaves.find((x) => x.id === 'lv-rep'); l.status = 'approved'; });
    row = await leaveById(db, 'lv-rep');
    check('3b. the DM cannot skip to approved', res.status >= 400 && row && row.status === 'pending_dm', `http ${res.status} ${JSON.stringify(res.body).slice(0, 160)} status ${row && row.status}`);

    res = await saveAs(db, 'u_dm', (p) => { const l = p.leaves.find((x) => x.id === 'lv-rep'); l.status = 'pending_lm'; });
    row = await leaveById(db, 'lv-rep');
    check('3c. the DM approval advances to pending_lm', res.status === 200 && row && row.status === 'pending_lm', `http ${res.status} ${JSON.stringify(res.body).slice(0, 160)} status ${row && row.status}`);

    res = await saveAs(db, 'u_lm', (p) => { const l = p.leaves.find((x) => x.id === 'lv-rep'); l.status = 'pending_dm'; });
    row = await leaveById(db, 'lv-rep');
    check('3d. the LM cannot move it backwards', res.status >= 400 && row && row.status === 'pending_lm', `http ${res.status} ${JSON.stringify(res.body).slice(0, 160)} status ${row && row.status}`);

    res = await saveAs(db, 'u_lm', (p) => { const l = p.leaves.find((x) => x.id === 'lv-rep'); l.status = 'pending_hr'; });
    row = await leaveById(db, 'lv-rep');
    check('3e. the LM approval advances to pending_hr', res.status === 200 && row && row.status === 'pending_hr', `http ${res.status} ${JSON.stringify(res.body).slice(0, 160)} status ${row && row.status}`);

    res = await saveAs(db, 'u_hr', (p) => { const l = p.leaves.find((x) => x.id === 'lv-rep'); l.status = 'approved'; });
    row = await leaveById(db, 'lv-rep');
    check('3f. HR closes it', res.status === 200 && row && row.status === 'approved', `http ${res.status} ${JSON.stringify(res.body).slice(0, 160)} status ${row && row.status}`);

    // 4. With no line manager active, the step is skipped.
    await db.query(`UPDATE users SET status = 'Inactive' WHERE id = 'u_lm'`);
    res = await saveAs(db, 'u_rep', (p) => p.leaves.push({ id: 'lv-nolm', requesterId: 'u_rep', status: 'pending_dm', days: 1 }));
    row = await leaveById(db, 'lv-nolm');
    const chainAfterCreate = row && Object.keys(row.approvals || {});
    console.log('DEBUG lv-nolm:', JSON.stringify(row));
    check('4. the missing LM is not in the chain', res.status === 200 && row && row.status === 'pending_dm' && !chainAfterCreate.includes('lm'), `http ${res.status} chain ${JSON.stringify(chainAfterCreate)}`);
    res = await saveAs(db, 'u_dm', (p) => { const l = p.leaves.find((x) => x.id === 'lv-nolm'); l.status = 'pending_hr'; });
    row = await leaveById(db, 'lv-nolm');
    check('4b. the DM approval lands on HR, skipping the vacant LM', res.status === 200 && row && row.status === 'pending_hr', `http ${res.status} ${JSON.stringify(res.body).slice(0, 160)} status ${row && row.status}`);
    await db.query(`UPDATE users SET status = 'Active' WHERE id = 'u_lm'`);

    // 5. With every step switched off, the leave parks on the admin and is never approved.
    await db.query(
      `UPDATE company_settings SET settings = $1::jsonb WHERE id = 'default'`,
      [JSON.stringify({ approvalWorkflows: { leaves: { requireDM: false, requireLM: false, requireHR: false } } })]
    );
    res = await saveAs(db, 'u_rep', (p) => p.leaves.push({ id: 'lv-empty', requesterId: 'u_rep', status: 'pending_dm', days: 1 }));
    row = await leaveById(db, 'lv-empty');
    check('5. an empty chain parks on the admin', res.status === 200 && row && row.status === 'pending_admin', `http ${res.status} status ${row && row.status}`);
    check('5b. it is never auto-approved', row && row.status !== 'approved', `status ${row && row.status}`);
  } finally {
    child.kill();
    await db.end();
  }

  console.log(`\n===== approval harness: ${results.length} checks, failures: ${failures} =====`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(async (err) => {
  console.error('harness error:', err && err.stack || err);
  process.exit(1);
});
