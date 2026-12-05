const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { readClaimsCsv } = require('../public/csv');

test('personal claims and budgets persist separately from the sample and other accounts', async (context) => {
  const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-leak-test-'));
  process.env.ZERO_LEAK_DATA_DIR = dataDirectory;
  delete process.env.DATABASE_URL;
  delete process.env.NODE_ENV;
  const server = http.createServer(require('../server'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.unlinkSync(path.join(dataDirectory, 'transactions.json'));
    fs.rmdirSync(dataDirectory);
  });

  const origin = 'http://127.0.0.1:' + server.address().port;
  function client() {
    let cookie = '';
    return async (endpoint, method = 'GET', body) => {
      const headers = { Cookie: cookie };
      if (body) headers['Content-Type'] = 'application/json';
      const response = await fetch(origin + endpoint, { method, headers, body: body && JSON.stringify(body) });
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      return { status: response.status, body: await response.json() };
    };
  }

  const personal = client();
  assert.equal((await personal('/api/transactions')).status, 401);
  const newAccount = { email: 'rhea@example.test', name: 'Rhea', password: 'sample-pass123', budget: '500.75' };
  assert.equal((await personal('/api/auth/register', 'POST', newAccount)).status, 201);
  const empty = await personal('/api/transactions');
  assert.deepEqual(empty.body.transactions, []);
  assert.equal(empty.body.budgetPaise, 50075);

  const claim = {
    merchant: 'Studio Supply', amount: '125.50', date: '2026-12-05', reference: 'TEST-316',
    category: 'Supplies', receiptAmount: '125.50', receiptDate: '2026-12-05', note: 'Demo stationery',
  };
  const approved = await personal('/api/transactions', 'POST', claim);
  assert.equal(approved.status, 201);
  assert.equal(approved.body.transaction.amountPaise, 12550);
  assert.equal(approved.body.transaction.status, 'approved');

  const batch = await personal('/api/transactions/import', 'POST', {
    claims: [
      { ...claim, amount: '400.00', receiptDate: '2026-12-04' },
      { ...claim, amount: '375.25', reference: 'TEST-317', receiptAmount: '375.25' },
    ],
  });
  assert.equal(batch.status, 201);
  assert.equal(batch.body.transactions[0].status, 'disputed');
  assert.equal(batch.body.transactions[0].auditReasons.length, 4);
  assert.equal(batch.body.transactions[1].status, 'approved');
  assert.equal((await personal('/api/workspace/budget', 'PATCH', { budget: '500.74' })).status, 400);
  assert.equal((await personal('/api/workspace/budget', 'PATCH', { budget: '900.50' })).body.budgetPaise, 90050);
  assert.equal((await personal('/api/transactions', 'DELETE')).status, 403);
  assert.equal((await personal('/api/auth/logout', 'POST')).status, 200);
  assert.equal((await personal('/api/transactions')).status, 401);
  assert.equal((await personal('/api/auth/login', 'POST', newAccount)).status, 200);
  const persisted = await personal('/api/transactions');
  assert.equal(persisted.body.transactions.length, 3);
  assert.equal(persisted.body.budgetPaise, 90050);
  assert.ok(persisted.body.transactions.some((record) => record.note === 'Demo stationery'));

  const another = client();
  assert.equal((await another('/api/auth/register', 'POST', { ...newAccount, email: 'second@example.test' })).status, 201);
  assert.deepEqual((await another('/api/transactions')).body.transactions, []);
  const demo = client();
  assert.equal((await demo('/api/auth/login', 'POST', { email: 'demo@zeroleak.local', password: 'ZeroLeak@123' })).status, 200);
  assert.equal((await demo('/api/transactions')).body.transactions.length, 6);
});

test('CSV preserves quoted amounts, quotes, and line breaks and rejects malformed rows', () => {
  const claims = readClaimsCsv('\uFEFFmerchant,reference,amount,date,category,note\r\n"Paper, ""Ink""",ABC,"1,245.50",2026-12-05,Supplies,"Two\r\nboxes"\r\n');
  assert.equal(claims[0].merchant, 'Paper, "Ink"');
  assert.equal(claims[0].amount, '1,245.50');
  assert.equal(claims[0].note, 'Two\r\nboxes');
  assert.throws(() => readClaimsCsv('merchant,reference,amount,date,category\nPaper,ABC,100'), /wrong number of fields/);
});
