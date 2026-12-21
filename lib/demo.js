const { auditTransaction, calculateBalances, CATEGORY_LIMITS } = require('./audit');

const RULES = [
  { title: 'Payment reference', detail: 'A payment reference is required. The engine compares it with every earlier claim in this workspace, ignoring letter case, spaces and punctuation.' },
  { title: 'Receipt date', detail: 'The receipt date is required and must match the claim date exactly. Dates are compared by calendar day.' },
  { title: 'Receipt amount', detail: 'The receipt amount is required and must equal the claim amount down to the paise.' },
  { title: 'Category limit', detail: 'The claim plus approved spending in its category must fit within that category’s cap. Spending exactly up to the cap is allowed.' },
  { title: 'Total budget', detail: 'The claim plus all approved spending must fit within the workspace budget. The amount is counted only if every rule passes.' },
];

const baseline = {
  id: 'EX-001', merchant: 'Metro Rail', amountPaise: 125000, receiptAmountPaise: 125000,
  category: 'Travel', reference: 'UPI-425109', date: '2026-12-05', receiptDate: '2026-12-05',
};
const available = 5000000;
const scenarios = [
  { key: 'clean', name: 'Clean claim' },
  { key: 'duplicate', name: 'Duplicate reference', prior: { ...baseline, id: 'EX-000' } },
  { key: 'date', name: 'Receipt date mismatch', claim: { receiptDate: '2026-12-04' } },
  { key: 'amount', name: 'Receipt amount mismatch', claim: { receiptAmountPaise: 124975 } },
  { key: 'category', name: 'Category limit breach',
    prior: { id: 'EX-000', merchant: 'Fest Catering', amountPaise: 9495000, category: 'Meals', reference: 'UPI-083249' },
    claim: { merchant: 'Canteen counter', category: 'Meals', amountPaise: 15000, receiptAmountPaise: 15000 } },
  { key: 'budget', name: 'Total budget breach',
    claim: { merchant: 'Convention Centre', amountPaise: 5250000, receiptAmountPaise: 5250000 } },
  { key: 'missing', name: 'Missing reference', claim: { reference: '' } },
];

function evaluateScenarios() {
  return scenarios.map(({ key, name, prior, claim }) => {
    const existing = prior ? [{ ...prior, status: 'approved' }] : [];
    const budgetPaise = available + (prior?.amountPaise ?? 0);
    const outcome = auditTransaction({ ...baseline, ...claim }, existing, CATEGORY_LIMITS, budgetPaise);
    const categoryUsed = prior?.category === outcome.category ? prior.amountPaise : 0;
    return {
      key, name, claim: outcome,
      categoryAvailablePaise: CATEGORY_LIMITS[outcome.category] - categoryUsed,
      availableBeforePaise: available,
      availableAfterPaise: calculateBalances([...existing, outcome], budgetPaise).availablePaise,
    };
  });
}

module.exports = { RULES, evaluateScenarios };
