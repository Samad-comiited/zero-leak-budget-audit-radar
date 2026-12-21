const test = require('node:test');
const assert = require('node:assert/strict');
const { auditTransaction, calculateBalances, parseAmountToPaise } = require('../lib/audit');

test('converts rupees to exact integer paise without floating point math', () => {
  assert.equal(parseAmountToPaise('1,234.50'), 123450);
  assert.equal(parseAmountToPaise('99'), 9900);
});

test('approves a clean claim and counts it in approved balances', () => {
  const claim = auditTransaction({ id: 'T-1', date: '2026-12-04', merchant: 'Metro', reference: 'UPI-1', amount: '1250.25', receiptDate: '2026-12-04', receiptAmountPaise: '1250.25', category: 'Travel' });
  assert.equal(claim.status, 'approved');
  assert.equal(claim.amountPaise, 125025);
  assert.equal(calculateBalances([claim], 1000000).approvedPaise, 125025);
});

test('disputes duplicate references and does not affect approved balance', () => {
  const first = { id: 'T-1', status: 'approved', merchant: 'Metro', reference: 'UPI-1', amountPaise: 10000, category: 'Travel' };
  const second = auditTransaction({ id: 'T-2', date: '2026-12-04', merchant: 'Cafe', reference: 'upi-1', amount: '500', category: 'Meals' }, [first]);
  assert.equal(second.status, 'disputed');
  assert.match(second.auditReasons.join(' '), /Duplicate payment reference/);
  assert.equal(calculateBalances([first, second], 1000000).approvedPaise, 10000);
});

test('disputes receipt date mismatch and category overspend', () => {
  const existing = { id: 'T-1', status: 'approved', category: 'Meals', amountPaise: 9100000, reference: 'A' };
  const claim = auditTransaction({ id: 'T-2', date: '2026-12-04', receiptDate: '2026-12-03', merchant: 'Bistro', reference: 'B', receiptAmount: '5000', amount: '5000', category: 'Meals' }, [existing]);
  assert.equal(claim.status, 'disputed');
  assert.equal(claim.auditReasons.length, 2);
});
