const CATEGORY_LIMITS = Object.freeze({
  Travel: 18000000,
  Meals: 9500000,
  Supplies: 8500000,
  Software: 12000000,
  Wellness: 6000000,
  Other: 5000000,
});
const DEFAULT_BUDGET_PAISE = 65000000;

const parseAmountToPaise = (value) => {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value !== 'string' || value.length > 32) return NaN;
  const raw = String(value ?? '').trim().replace(/[₹,\s]/g, '');
  if (!raw || !/^\d+(\.\d{1,2})?$/.test(raw)) return NaN;
  const [rupees, fraction = ''] = raw.split('.');
  return Number(rupees) * 100 + Number((fraction + '00').slice(0, 2));
};

const toDate = (value) => {
  const date = new Date(`${String(value ?? '').slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
};

const isSameDate = (a, b) => Boolean(a && b && String(a).slice(0, 10) === String(b).slice(0, 10));

function referenceKey(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function auditTransaction(input, existingTransactions = [], categoryLimits = CATEGORY_LIMITS, totalBudgetPaise = Infinity) {
  const receiptAmount = input.receiptAmountPaise ?? input.receiptAmount;
  const transaction = {
    ...input,
    amountPaise: parseAmountToPaise(input.amountPaise ?? input.amount),
    receiptAmountPaise: receiptAmount == null || receiptAmount === ''
      ? null
      : parseAmountToPaise(receiptAmount),
  };
  const reasons = [];
  if (!transaction.receiptDate || transaction.receiptAmountPaise == null) reasons.push('Receipt date and amount required for approval');
  if (!transaction.date || !toDate(transaction.date)) reasons.push('Invalid or missing transaction date');
  const reference = referenceKey(transaction.reference);
  if (!reference) reasons.push('Missing payment reference');
  if (!Number.isSafeInteger(transaction.amountPaise) || transaction.amountPaise <= 0) reasons.push('Amount must be a positive integer-paise value');
  if (transaction.receiptAmountPaise != null && transaction.receiptAmountPaise !== transaction.amountPaise) reasons.push('Receipt amount does not match claim total');
  if (transaction.receiptDate && !isSameDate(transaction.date, transaction.receiptDate)) reasons.push('Receipt date does not match claim date');

  const duplicate = reference && existingTransactions.find((item) => referenceKey(item.reference) === reference);
  if (duplicate) reasons.push(`Duplicate payment reference already used by ${duplicate.merchant || duplicate.id}`);

  const category = transaction.category || 'Other';
  const categoryTotal = existingTransactions
    .filter((item) => item.status === 'approved' && (item.category || 'Other') === category)
    .reduce((sum, item) => sum + (Number.isSafeInteger(item.amountPaise) ? item.amountPaise : parseAmountToPaise(item.amount)), 0) + (Number.isSafeInteger(transaction.amountPaise) ? transaction.amountPaise : 0);
  const limit = Object.hasOwn(categoryLimits, category) ? categoryLimits[category] : categoryLimits.Other;
  if (categoryTotal > limit) reasons.push(`${category} budget limit exceeded by ${categoryTotal - limit} paise`);
  const approvedPaise = calculateBalances(existingTransactions, totalBudgetPaise).approvedPaise;
  if (Number.isSafeInteger(transaction.amountPaise) && approvedPaise + transaction.amountPaise > totalBudgetPaise) {
    reasons.push(`Total budget exceeded by ${approvedPaise + transaction.amountPaise - totalBudgetPaise} paise`);
  }

  const status = reasons.length ? 'disputed' : 'approved';
  return {
    ...transaction,
    category,
    status,
    auditReasons: reasons,
    riskScore: Math.min(99, reasons.length * 24 + (duplicate ? 28 : 0) + (transaction.receiptDate && !isSameDate(transaction.date, transaction.receiptDate) ? 18 : 0)),
    createdAt: input.createdAt || new Date().toISOString(),
  };
}

function calculateBalances(transactions, totalBudgetPaise) {
  const approved = transactions.filter((item) => item.status === 'approved');
  const approvedPaise = approved.reduce((sum, item) => sum + (Number.isSafeInteger(item.amountPaise) ? item.amountPaise : parseAmountToPaise(item.amount)), 0);
  return {
    totalBudgetPaise,
    approvedPaise,
    availablePaise: totalBudgetPaise - approvedPaise,
    approvedCount: approved.length,
    disputedCount: transactions.length - approved.length,
  };
}

module.exports = { CATEGORY_LIMITS, DEFAULT_BUDGET_PAISE, parseAmountToPaise, auditTransaction, calculateBalances, isSameDate };
