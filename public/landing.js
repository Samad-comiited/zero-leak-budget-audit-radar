(() => {
  const exampleBudget = 5000000;
  const base = {
    merchant: 'Metro Rail', amount: 125000, category: 'Travel',
    reference: 'UPI-425109', claimDate: '05 Dec 2026', receiptDate: '05 Dec 2026',
  };
  const scenarios = {
    clean: {
      ...base, status: 'approved', result: 'All checks passed.',
      reasons: ['The reference is new, the receipt matches, and the claim is within budget.'],
    },
    duplicate: {
      ...base, status: 'disputed', result: 'This reference was already used.',
      reasons: ['UPI-425109 appears on an earlier claim.', 'The vault keeps this claim out of approved spending.'],
    },
    receipt: {
      ...base, merchant: 'Studio Supply', category: 'Supplies', amount: 158975, reference: 'UPI-625930',
      receiptDate: '04 Dec 2026', status: 'disputed', result: 'The receipt date differs.',
      reasons: ['The claim is dated 5 December. The receipt is dated 4 December.'],
    },
    budget: {
      ...base, merchant: 'City Conference Centre', amount: 5250000, category: 'Travel',
      reference: 'UPI-943802', status: 'disputed', result: 'The claim exceeds the budget.',
      reasons: ['The claim is ₹2,500.00 over the available total.'],
    },
  };
  const decision = document.getElementById('demoDecision');
  const choices = document.getElementById('demoChoices');
  const format = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

  choices.addEventListener('click', (event) => {
    const choice = event.target.closest('[data-scenario]');
    if (!choice || choice.getAttribute('aria-pressed') === 'true') return;
    const sample = scenarios[choice.dataset.scenario];
    const approved = sample.status === 'approved';
    for (const button of choices.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(choice === button));
    }

    const fields = {
      demoMerchant: sample.merchant,
      demoAmount: format.format(sample.amount / 100),
      demoCategory: sample.category,
      demoReference: sample.reference,
      demoClaimDate: sample.claimDate,
      demoReceiptDate: sample.receiptDate,
      demoStatus: approved ? 'Approved' : 'Sent to the Disputed Vault',
      demoResult: sample.result,
      demoBalance: format.format((exampleBudget - (approved ? sample.amount : 0)) / 100),
    };
    for (const [id, value] of Object.entries(fields)) document.getElementById(id).textContent = value;
    document.getElementById('demoReasons').replaceChildren(...sample.reasons.map((reason) => {
      const line = document.createElement('li');
      line.textContent = reason;
      return line;
    }));
    decision.dataset.status = sample.status;
    decision.dataset.animate = decision.dataset.animate === 'first' ? 'again' : 'first';
  });

  if (!('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-revealed');
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.08 });

  for (const section of document.querySelectorAll('[data-reveal]')) {
    section.classList.add('will-reveal');
    observer.observe(section);
  }
})();
