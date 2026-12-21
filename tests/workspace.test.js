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
    const cookies = new Map();
    return async (endpoint, method = 'GET', body, demo = false) => {
      const headers = { Cookie: [...cookies.values()].join('; ') };
      if (demo) headers['X-Zero-Leak-Workspace'] = 'demo';
      if (body) headers['Content-Type'] = 'application/json';
      const response = await fetch(origin + endpoint, { method, headers, body: body && JSON.stringify(body) });
      if (response.headers.has('set-cookie')) {
        const cookie = response.headers.get('set-cookie').split(';')[0];
        cookies.set(cookie.split('=')[0], cookie);
      }
      return { status: response.status, body: await response.json() };
    };
  }

  const personal = client();
  const unsupported = await fetch(origin + '/api/auth/register', { method: 'POST', body: 'plain text' });
  assert.equal(unsupported.status, 415);
  await unsupported.text();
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
  const db = require('../lib/db');
  const legacy = { id: 'user_demo_aisha', demo: true, guest: false, salt: 'old-demo' };
  legacy.passwordHash = db.passwordHash('retired-account', legacy.salt);
  const legacyLogin = context.mock.method(db, 'findUserByEmail', async () => legacy);
  assert.equal((await demo('/api/auth/login', 'POST', { email: 'demo@zeroleak.local', password: 'retired-account' })).status, 401);
  legacyLogin.mock.restore();
  const legacySession = context.mock.method(db, 'sessionUser', async () => legacy);
  assert.equal((await personal('/api/transactions')).status, 401);
  legacySession.mock.restore();
  assert.equal((await demo('/api/transactions')).status, 401);

  const scenarioResponse = await another('/api/demo/scenarios');
  const scenarios = new Map(scenarioResponse.body.scenarios.map((scenario) => [scenario.key, scenario]));
  assert.equal(scenarios.size, 7);
  assert.equal(scenarios.get('clean').availableAfterPaise, 4875000);
  assert.deepEqual(scenarios.get('category').claim.auditReasons, ['Meals budget limit exceeded by 10000 paise']);
  assert.equal(scenarios.get('category').availableAfterPaise, 5000000);
  assert.deepEqual(scenarios.get('budget').claim.auditReasons, ['Total budget exceeded by 250000 paise']);
  assert.deepEqual(scenarios.get('missing').claim.auditReasons, ['Missing payment reference']);
  assert.equal((await client()('/api/audit/rules')).body.categoryLimits.Meals, 9500000);

  const openGuest = await personal('/api/auth/demo', 'POST', undefined, true);
  assert.equal(openGuest.status, 201);
  assert.equal(openGuest.body.user.guest, true);
  const overLimit = await personal('/api/transactions/import', 'POST', {
    claims: Array(195).fill(claim),
  }, true);
  assert.equal(overLimit.status, 409);
  assert.equal((await personal('/api/transactions', 'GET', undefined, true)).body.transactions.length, 6);
  assert.equal((await personal('/api/transactions', 'POST', claim, true)).body.transaction.status, 'approved');
  assert.equal((await personal('/api/workspace/budget', 'PATCH', { budget: '39999.50' }, true)).status, 200);
  assert.equal((await personal('/api/auth/demo', 'POST', undefined, true)).status, 200);
  assert.equal((await personal('/api/transactions', 'GET', undefined, true)).body.transactions.length, 7);
  assert.equal((await personal('/api/transactions')).body.budgetPaise, 90050);
  assert.equal((await another('/api/auth/demo', 'POST', undefined, true)).status, 201);
  assert.equal((await another('/api/transactions', 'GET', undefined, true)).body.transactions.length, 6);
  assert.equal((await personal('/api/transactions', 'DELETE', undefined, true)).body.budgetPaise, 65000000);
  assert.equal((await personal('/api/transactions')).body.transactions.length, 3);

  const overlap = await personal('/api/workspace/categories', 'POST', { name: 'Car / Auto', limit: '100' });
  assert.equal(overlap.status, 409);
  assert.equal(overlap.body.existingCategory, 'Travel');
  const aliasClaim = await personal('/api/transactions', 'POST', { ...claim, reference: 'ALIAS-TEST-102', category: 'Car / Auto' });
  assert.equal(aliasClaim.body.transaction.category, 'Travel');

  const category = { name: 'Stage Production', limit: '201.15', description: 'Staging, sound and event production' };
  assert.equal((await personal('/api/workspace/categories', 'POST', category)).status, 201);
  const subcategory = await personal('/api/workspace/categories', 'POST', { name: 'Stage Productions Rental', limit: '30' });
  assert.equal(subcategory.status, 409);
  assert.equal(subcategory.body.existingCategory, 'Stage Production');
  assert.ok(!Object.hasOwn((await another('/api/transactions')).body.categoryLimits, 'Stage Production'));

  const stage = {
    ...claim, category: 'stage production', reference: 'STAGE-001', receiptAmount: '201.15', amount: '201.15',
  };
  const exact = await personal('/api/transactions', 'POST', stage);
  assert.equal(exact.body.transaction.status, 'approved');
  const breach = await personal('/api/transactions/import', 'POST', {
    claims: [{ ...stage, reference: 'STAGE-002', amount: '0.01', receiptAmount: '0.01' }],
  });
  assert.deepEqual(breach.body.transactions[0].auditReasons, ['Stage Production budget limit exceeded by 1 paise']);
  assert.equal((await personal('/api/workspace/categories', 'PATCH', { ...category, limit: '201.14' })).status, 400);
  assert.equal((await personal('/api/workspace/categories', 'PATCH', { ...category, limit: '350.00' })).body.categoryLimits['Stage Production'], 35000);
  assert.equal((await personal('/api/transactions')).body.categorySettings['Stage Production'].description, category.description);

  const nativeFetch = global.fetch;
  process.env.GROQ_API_KEY = 'mock-key-for-unit-tests';
  context.mock.method(global, 'fetch', (url, options) => {
    if (url !== 'https://api.groq.com/openai/v1/chat/completions') return nativeFetch(url, options);
    const { messages } = JSON.parse(options.body);
    const { proposed, categories } = JSON.parse(messages[1].content);
    const existingId = categories.find(({ name }) => name === 'Stage Production').id;
    assert.equal(proposed.name, 'Show Design');
    return Promise.resolve(Response.json({
      choices: [{ message: { content: JSON.stringify({ relationship: 'subcategory', existingId, confidence: .96 }) } }],
    }));
  });
  const aiOverlap = await personal('/api/workspace/categories', 'POST', { name: 'Show Design', limit: '100.00', useAi: true });
  assert.equal(aiOverlap.status, 409);
  assert.equal(aiOverlap.body.match, 'ai');
  assert.equal(aiOverlap.body.existingCategory, 'Stage Production');
  assert.equal((await personal('/api/transactions')).body.categorySettings['Show Design'], undefined);
  delete process.env.GROQ_API_KEY;

  const language = await fetch(origin + '/ocr-assets/eng.traineddata.gz');
  assert.match(language.headers.get('content-security-policy'), /wasm-unsafe-eval/);
  const home = await fetch(origin + '/');
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  await home.text();
  assert.equal(language.ok, true);
  assert.ok((await language.arrayBuffer()).byteLength > 1000000);
});

test('CSV preserves quoted amounts, quotes, and line breaks and rejects malformed rows', () => {
  const claims = readClaimsCsv('\uFEFFmerchant,reference,amount,date,category,note\r\n"Paper, ""Ink""",ABC,"1,245.50",2026-12-05,Supplies,"Two\r\nboxes"\r\n');
  assert.equal(claims[0].merchant, 'Paper, "Ink"');
  assert.equal(claims[0].amount, '1,245.50');
  assert.equal(claims[0].note, 'Two\r\nboxes');
  assert.throws(() => readClaimsCsv('merchant,reference,amount,date,category\nPaper,ABC,100'), /wrong number of fields/);
});
