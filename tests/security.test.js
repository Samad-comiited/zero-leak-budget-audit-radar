const test = require('node:test');
const assert = require('node:assert/strict');
delete process.env.DATABASE_URL;
const { auditTransaction } = require('../lib/audit');
const { protect, limit, clientAddress, parsePayload, reservedKey, validEmail } = require('../lib/security');

test('API object validation preserves full imports and rejects unsafe structures', () => {
  const batch = { claims: Array(250).fill({ merchant: 'Cafe', amount: '20.00', reference: 'Invoice' }) };
  assert.deepEqual(parsePayload(JSON.stringify(batch)), batch);
  for (const key of ['constructor', 'prototype', '__proto__']) {
    assert.equal(reservedKey(key), true);
    assert.throws(() => parsePayload(JSON.stringify({ claims: [{ [key]: 'reserved' }] })));
  }
  assert.throws(() => parsePayload('[]'));
  assert.throws(() => parsePayload(JSON.stringify({ a: { b: { c: { d: { e: {} } } } } })));
});

test('registration applies bounded email rules without a special 52-character case', () => {
  assert.equal(validEmail('a'.repeat(52) + '@example.test'), true);
  assert.equal(validEmail('a'.repeat(65) + '@example.test'), false);
  assert.equal(validEmail('sam@exam\u200bple.test'), false);
  assert.equal(validEmail('sam@example..test'), false);
  assert.equal(validEmail('sam+audit@example.test'), true);
});

test('amounts must fit the input budget before parsing', () => {
  const { parseAmountToPaise } = require('../lib/audit');
  assert.ok(Number.isNaN(parseAmountToPaise('0'.repeat(33))));
  assert.equal(parseAmountToPaise('1,200.50'), 120050);
});

test('canonical references retain display formatting and prevent duplicate approvals', () => {
  const claim = { date: '2026-12-04', receiptDate: '2026-12-04', amount: '2', receiptAmount: '2', reference: 'UTR-１２３' };
  const first = auditTransaction(claim);
  assert.equal(first.status, 'approved');
  assert.equal(first.reference, claim.reference);
  const second = auditTransaction({ ...claim, reference: 'utr 1\u200b23' }, [first]);
  assert.equal(second.status, 'disputed');
  assert.match(second.auditReasons.join(' '), /Duplicate payment/);
  for (const field of ['receiptDate', 'receiptAmount']) {
    assert.equal(auditTransaction({ ...claim, [field]: null }).status, 'disputed');
  }
});

test('counter scopes are independent and reset at the next window', async (context) => {
  const clock = context.mock.method(Date, 'now', () => 1000);
  await limit('signup', 'one', 1, 60);
  await limit('guest', 'one', 1, 60);
  await assert.rejects(limit('signup', 'one', 1, 60), e => e.status === 429 && e.retryAfter > 0);
  clock.mock.mockImplementation(() => 60000);
  await limit('signup', 'one', 1, 60);
});

test('Vercel uses platform address and headers allow OCR workers', () => {
  const before = process.env.VERCEL;
  try {
    process.env.VERCEL = '1';
    assert.equal(clientAddress({ headers: { 'x-vercel-forwarded-for': '192.0.2.10' } }), '192.0.2.10');
    assert.equal(clientAddress({ headers: { 'x-forwarded-for': '192.0.2.11' } }), 'unknown');
    assert.equal(clientAddress({ headers: { 'x-vercel-forwarded-for': '192.0.2.10, 192.0.2.11' } }), 'unknown');
    delete process.env.VERCEL;
    assert.equal(clientAddress({ socket: { remoteAddress: '127.0.0.1' }, headers: {
      'x-vercel-forwarded-for': '192.0.2.10',
    } }), '127.0.0.1');
  } finally {
    if (before === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = before;
  }
  const headers = new Map();
  protect({ setHeader: (k,v) => headers.set(k,v) });
  assert.equal(headers.get('X-Frame-Options'), 'DENY');
  assert.equal(headers.get('Cache-Control'), 'no-store');
  assert.equal(headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
  assert.match(headers.get('Content-Security-Policy'), /worker-src 'self' blob:/);
});
