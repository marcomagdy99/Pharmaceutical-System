'use strict';
const assert = require('assert');
const {
  mapLeafRow,
  mapExpenseRow,
  mapServiceRow
} = require('../backend/src/utils/seedMappers');

console.log('=== Fix 20: Initial Seed snake_case to camelCase Mapping Tests ===');

function assertNoSnakeKeys(obj, label) {
  for (const [k, v] of Object.entries(obj)) {
    assert.strictEqual(k.includes('_'), false, `${label} must not contain snake_case key '${k}'`);
    if (Array.isArray(v)) {
      v.forEach((item, idx) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          assertNoSnakeKeys(item, `${label}.${k}[${idx}]`);
        }
      });
    }
  }
}

// 1. Expense row mapping
const rawExpense = {
  id: 'exp_100',
  requester_id: 'u_rep1',
  line_id: 'L1',
  area_id: 'A1',
  category: 'travel',
  amount: '450.50',
  expense_date: '2026-11-15T00:00:00.000Z',
  status: 'pending_dm',
  next_approver_id: 'u_dm1',
  receipt_url: 'https://example.supabase.co/storage/v1/object/sign/receipts/u_rep1/r.jpg',
  receipt_path: 'receipts/u_rep1/r.jpg',
  rejection_reason: null,
  history: JSON.stringify([{ action: 'submitted', by: 'u_rep1' }]),
  created_at: new Date('2026-11-15T10:20:30.000Z'),
  updated_at: new Date('2026-11-15T10:20:30.000Z')
};
const mappedExp = mapExpenseRow(rawExpense);
assertNoSnakeKeys(mappedExp, 'mappedExp');
assert.strictEqual(mappedExp.requesterId, 'u_rep1');
assert.strictEqual(mappedExp.nextApproverId, 'u_dm1');
assert.strictEqual(mappedExp.lineId, 'L1');
assert.strictEqual(mappedExp.areaId, 'A1');
assert.strictEqual(mappedExp.amount, 450.5);
assert.strictEqual(mappedExp.date, '2026-11-15');
assert.strictEqual(mappedExp.receiptPath, 'receipts/u_rep1/r.jpg');
assert.strictEqual(Array.isArray(mappedExp.history), true);
assert.strictEqual(mappedExp.history[0].action, 'submitted');

// 2. Service row mapping with stringified shares and product_ids
const rawService = {
  id: 'srv_200',
  requester_id: 'u_rep1',
  department: 'sales',
  line_id: 'L1',
  area_id: 'A1',
  target_type: 'doctor',
  target_id: 'doc_1',
  target_name: 'Dr. Hassan',
  category: 'Workshop',
  title: 'Diabetes Round Table',
  cost: '12000.00',
  service_date: '2026-11-20',
  is_shared: true,
  status: 'pending_dm',
  next_approver_id: 'u_dm1',
  products: '["Prod A"]',
  product_ids: '["p_1"]',
  shares: JSON.stringify([
    {
      id: 'sh_1',
      service_id: 'srv_200',
      line_id: 'L1',
      area_id: 'A1',
      rep_id: 'u_rep1',
      dm_id: 'u_dm1',
      lm_id: 'u_lm1',
      share_percent: '60.00',
      share_amount: '7200.00',
      status: 'pending_dm',
      next_approver_id: 'u_dm1',
      approved_by: '["u_dm0"]'
    }
  ]),
  created_at: '2026-11-20T09:00:00.000Z',
  updated_at: '2026-11-20T09:00:00.000Z'
};
const mappedSrv = mapServiceRow(rawService);
assertNoSnakeKeys(mappedSrv, 'mappedSrv');
assert.strictEqual(mappedSrv.requesterId, 'u_rep1');
assert.strictEqual(mappedSrv.targetId, 'doc_1');
assert.strictEqual(mappedSrv.targetType, 'doctor');
assert.strictEqual(mappedSrv.cost, 12000);
assert.strictEqual(Array.isArray(mappedSrv.shares), true);
assert.strictEqual(mappedSrv.shares.length, 1);
assert.strictEqual(mappedSrv.shares[0].shareAmount, 7200);
assert.strictEqual(mappedSrv.shares[0].dmId, 'u_dm1');
assert.strictEqual(mappedSrv.shares[0].lmId, 'u_lm1');
assert.deepStrictEqual(mappedSrv.shares[0].approvedBy, ['u_dm0']);
assert.deepStrictEqual(mappedSrv.productIds, ['p_1']);

// 3. Leave row mapping with stringified approvals
const rawLeave = {
  id: 'lv_300',
  user_id: 'u_rep1',
  type: 'annual',
  day_duration: 'full',
  days: '3.0',
  start_date: '2026-12-01',
  end_date: '2026-12-03',
  reason: 'Family trip',
  attachment_url: null,
  status: 'pending',
  approvals: JSON.stringify({ dm: { status: 'pending' }, lm: { status: 'pending' } }),
  rejection_reason: null,
  created_at: '2026-11-25T12:00:00.000Z',
  updated_at: '2026-11-25T12:00:00.000Z'
};
const mappedLeave = mapLeafRow(rawLeave);
assertNoSnakeKeys(mappedLeave, 'mappedLeave');
assert.strictEqual(mappedLeave.userId, 'u_rep1');
assert.strictEqual(mappedLeave.days, 3);
assert.strictEqual(mappedLeave.startDate, '2026-12-01');
assert.strictEqual(mappedLeave.endDate, '2026-12-03');
assert.strictEqual(mappedLeave.approvals.dm.status, 'pending');

console.log('test_seed_mapping.js PASSED');
