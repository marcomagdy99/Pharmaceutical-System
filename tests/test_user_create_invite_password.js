'use strict';
const assert = require('assert');
const { loadRoute, callRoute } = require('./support/masterRouteStub');

console.log('=== Review M3: an account created without a password can be signed in to ===');

const created = {
  id: 'u_new', name: 'New Person', email: 'new@example.test', employee_code: null, role: 'medical_rep',
  title: 'medical_rep', manager_id: null, line_id: null, line_ids: [], area_id: null, area_ids: [],
  product_ids: [], phone: null, hire_date: null, daily_target: 8, leave_balance: null,
  status: 'Active', must_change_password: true
};

function stubUsersRoute() {
  return loadRoute('users', {
    query: async (sql) => {
      if (/INSERT INTO users/i.test(sql)) return { rows: [created], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  });
}

(async () => {
  const hadKey = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;

  // 1. No password, no mail delivery -> refused with an explanation, nothing created
  const noMail = stubUsersRoute();
  const refused = await callRoute(noMail.router, 'post', '/', {
    user: { id: 'u_admin', role: 'admin', email: 'admin@example.test' },
    body: { name: 'New Person', email: 'new@example.test', role: 'medical_rep' }
  });
  assert.strictEqual(refused.statusCode, 400, JSON.stringify(refused.body));
  assert.ok(/Supply a password/i.test(refused.body.error), refused.body.error);
  assert.ok(!noMail.queryCalls.some((c) => /INSERT INTO users/i.test(c.sql)), 'no account may be created');

  // 2. A supplied password still creates the account
  const withPassword = stubUsersRoute();
  const ok = await callRoute(withPassword.router, 'post', '/', {
    user: { id: 'u_admin', role: 'admin', email: 'admin@example.test' },
    body: { name: 'New Person', email: 'new@example.test', role: 'medical_rep', password: 'Passw0rd1' }
  });
  assert.strictEqual(ok.statusCode, 201, JSON.stringify(ok.body));

  // 3. With mail configured, a generated password is still allowed
  process.env.RESEND_API_KEY = 'test-key';
  const withMail = stubUsersRoute();
  const invite = await callRoute(withMail.router, 'post', '/', {
    user: { id: 'u_admin', role: 'admin', email: 'admin@example.test' },
    body: { name: 'New Person', email: 'new@example.test', role: 'medical_rep' }
  });
  assert.strictEqual(invite.statusCode, 201, JSON.stringify(invite.body));
  assert.strictEqual(invite.body.inviteRequired, true);

  if (hadKey === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = hadKey;

  console.log('PASS: no unusable account is created when mail delivery is not configured');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
