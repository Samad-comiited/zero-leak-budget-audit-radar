const { test } = require('node:test');
const assert = require('node:assert/strict');
const { categorySettings, overlapWith, resolveCategory } = require('../lib/categories');
const { compareExpenseAreas } = require('../lib/groq');
const { mergeFields, parseText } = require('../public/receipts');

test('category checks detect aliases, punctuation and custom subcategories across expense families', () => {
  const settings = categorySettings({
    'Event Publicity': { limitPaise: 1000, description: 'Campaigns and promotion' },
  });
  assert.equal(overlapWith(settings, 'CAR / AUTO'), 'Travel');
  assert.equal(overlapWith(settings, 'Staff Lunch Coupons'), 'Meals');
  assert.equal(overlapWith(settings, 'Event-Publicity'), 'Event Publicity');
  assert.equal(overlapWith(settings, 'Digital Event Publicity'), 'Event Publicity');
  assert.equal(overlapWith(settings, 'Stage Decorations'), undefined);
  assert.equal(resolveCategory(settings, 'Taxi fare'), 'Travel');
});

test('AI overlap suggestions only select an existing specific area with a definite match', async () => {
  const settings = categorySettings({ 'Event Publicity': { limitPaise: 1000, description: 'Campaigns and promotion' } });
  const mockCompare = (relationship, confidence, target) => async (_, { categories }) => ({
    result: { relationship, confidence, existingId: categories.find(({ name }) => name === target)?.id ?? 99 },
  });
  const candidate = { name: 'Brand Awareness', description: '' };
  assert.equal(await compareExpenseAreas(settings, candidate, mockCompare('same', .94, 'Event Publicity')), 'Event Publicity');
  assert.equal(await compareExpenseAreas(settings, candidate, mockCompare('same', .5, 'Event Publicity')), null);
  assert.equal(await compareExpenseAreas(settings, candidate, mockCompare('same', .94, 'Other')), null);
  assert.equal(await compareExpenseAreas(settings, candidate, mockCompare('broader', .94, 'unknown')), null);
});

test('receipt parsing recognizes labeled INR totals and Indian dates without treating subtotal as total', () => {
  const result = parseText('METRO RAIL\nReceipt date: 05/12/2026\nUPI Ref: 6205103312\nSubtotal: INR 1,200.00\nTax: INR 85.75\nGrand total: INR 1,285.75');
  assert.deepEqual(result, {
    merchant: 'METRO RAIL', date: '2026-12-05', amount: '1285.75',
    reference: '6205103312', category: '', confidence: null,
  });
  assert.equal(parseText('CORNER STORE\nSubtotal: INR 12.00\nTax: INR 1.00').amount, '');
  assert.equal(parseText('Date: 31/02/2026').date, '');
  const scan = mergeFields(result, { amount: '10.00', category: 'Travel' });
  assert.equal(scan.fields.category, 'Travel');
  assert.deepEqual(scan.conflicts, [{ key: 'amount', local: '1285.75', ai: '10.00' }]);
  assert.equal(mergeFields({ ...result, reference: '' }, { reference: 'UPI-ABCD1234' }).fields.reference, 'UPI-ABCD1234');
});

test('UPI parsing favors the recipient and bank reference over payer and app transaction details', () => {
  const receipt = parseText('Google Pay\nPayment successful\nPaid to\nMetro Rail\nINR 420.00\n5 December 2026, 10:42 AM\nGoogle transaction ID: APP12765\nUPI transaction ID\n6205103312');
  assert.deepEqual(receipt, {
    merchant: 'Metro Rail', date: '2026-12-05', amount: '420.00',
    reference: '6205103312', category: '', confidence: null,
  });
  assert.equal(parseText('Payment successful\n₹120.00\n₹100.00').amount, '');
});
