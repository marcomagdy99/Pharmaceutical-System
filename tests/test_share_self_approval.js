'use strict';
const assert = require('assert');
const path = require('path');

console.log('=== Fix 15 (M5): Share Self-Approval Block Tests ===');

const dbPath = path.resolve(__dirname, '../backend/src/config/db.js');
const authPath = path.resolve(__dirname, '../backend/src/middleware/auth.js');
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: { query: async () => ({ rows: [] }), writeAuditLog: async () => {}, pool: { connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }) } }
};
require.cache[authPath] = {
  id: authPath,
  filename: authPath,
  loaded: true,
  exports: {
    requireAuth: (_req, _res, next) => next(),
    requireRoles: () => (_req, _res, next) => next(),
    normalizeRole: (r) => String(r || '').toLowerCase(),
    getSubordinateIds: async () => ['u_rep1']
  }
};

delete require.cache[path.resolve(__dirname, '../backend/src/routes/state.js')];
const stateRouter = require('../backend/src/routes/state.js');
const { enforceMasterWriteGuards } = stateRouter._testHelpers;

(async () => {
  const baseService = {
    id: 'srv_sh_1',
    requesterId: 'u_rep1',
    lineId: 'L1',
    isShared: true,
    cost: 10000,
    status: 'pending_dm',
    shares: [
      { id: 'sh_self', lineId: 'L1', repId: 'u_dm1', dmId: 'u_dm1', shareAmount: 5000, status: 'pending_dm' },
      { id: 'sh_sub', lineId: 'L1', repId: 'u_rep1', dmId: 'u_dm1', shareAmount: 5000, status: 'pending_dm' }
    ]
  };
  const baseMaster = { users: [{ id: 'u_dm1', role: 'district_manager', lineId: 'L1' }, { id: 'u_rep1', role: 'medical_rep', managerId: 'u_dm1', lineId: 'L1' }], services: [baseService], areas: [], productLines: [] };

  // 1. DM approving share whose repId === u_dm1 -> blocked (403)
  const selfAttempt = {
    ...baseMaster,
    services: [{
      ...baseService,
      shares: [
        { ...baseService.shares[0], status: 'approved' },
        { ...baseService.shares[1] }
      ]
    }]
  };
  const res1 = await enforceMasterWriteGuards(selfAttempt, baseMaster, { id: 'u_dm1', role: 'district_manager', line_id: 'L1' });
  assert.strictEqual(res1.ok, undefined);
  assert.strictEqual(res1.statusCode, 403);

  // 2. DM advancing subordinate's share to the next chain step -> allowed
  // (pending_dm -> approved directly is a chain skip and is blocked)
  const subAttempt = {
    ...baseMaster,
    services: [{
      ...baseService,
      shares: [
        { ...baseService.shares[0] },
        { ...baseService.shares[1], status: 'pending_lm' }
      ]
    }]
  };
  const res2 = await enforceMasterWriteGuards(subAttempt, baseMaster, { id: 'u_dm1', role: 'district_manager', line_id: 'L1' });
  assert.strictEqual(res2.ok, true);

  console.log('test_share_self_approval.js PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
