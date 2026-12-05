(() => {
  const choices = document.getElementById('demoChoices');
  const decision = document.getElementById('demoDecision');
  const error = document.getElementById('scenarioError');
  const format = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

  function money(paise) {
    return format.format(paise / 100);
  }

  function date(value) {
    return value ? dateFormat.format(new Date(value + 'T00:00:00Z')) : 'Not supplied';
  }

  function getJson(url) {
    return fetch(url).then((response) => {
      if (!response.ok) throw new Error('The audit service is unavailable.');
      return response.json();
    });
  }

  let pendingScenarios;
  let requestNumber = 0;

  async function showScenario(choice) {
    const request = ++requestNumber;
    error.classList.add('hidden');
    pendingScenarios ||= getJson('/api/demo/scenarios');
    try {
      const { scenarios } = await pendingScenarios;
      if (request !== requestNumber) return;
      const sample = scenarios.find(({ key }) => key === choice.dataset.scenario);
      const claim = sample.claim;
      const approved = claim.status === 'approved';
      for (const button of choices.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(choice === button));
      }

      const fields = {
        demoMerchant: claim.merchant,
        demoAmount: money(claim.amountPaise),
        demoCategory: claim.category,
        demoReference: claim.reference || 'Missing',
        demoClaimDate: date(claim.date),
        demoReceiptDate: date(claim.receiptDate),
        demoReceiptAmount: claim.receiptAmountPaise == null ? 'Not supplied' : money(claim.receiptAmountPaise),
        demoCategoryLeft: money(sample.categoryAvailablePaise),
        demoStatus: approved ? 'Approved' : 'Sent to the Disputed Vault',
        demoResult: approved ? 'All checks passed.' : sample.name,
        demoBalance: money(sample.availableAfterPaise),
      };
      for (const [id, value] of Object.entries(fields)) document.getElementById(id).textContent = value;

      const reasons = approved
        ? ['The reference is new, the supplied receipt details match, and both budgets can cover the claim.']
        : claim.auditReasons.map((reason) => reason.replace(/(\d+) paise\b/g, (_, amount) => money(Number(amount))));
      document.getElementById('demoReasons').replaceChildren(...reasons.map((reason) => {
        const line = document.createElement('li');
        line.textContent = reason;
        return line;
      }));
      decision.dataset.status = claim.status;
      if (request > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        decision.getAnimations().forEach((animation) => animation.cancel());
        decision.animate([{ transform: 'translateY(5px)', opacity: .78 }, { transform: 'none', opacity: 1 }], {
          duration: 245, easing: 'cubic-bezier(.22,.75,.25,1)',
        });
      }
    } catch {
      pendingScenarios = null;
      if (request !== requestNumber) return;
      error.textContent = 'The audit service is unavailable. Select an example to retry.';
      error.classList.remove('hidden');
    }
  }

  choices.addEventListener('click', (event) => {
    const choice = event.target.closest('[data-scenario]');
    if (choice) showScenario(choice);
  });
  showScenario(choices.querySelector('[aria-pressed="true"]'));

  function renderDefinitionLists(selector, items) {
    for (const list of document.querySelectorAll(selector)) {
      list.replaceChildren(...items.map(([label, detail]) => {
        const pair = document.createElement('div');
        const title = document.createElement('dt');
        const description = document.createElement('dd');
        title.textContent = label;
        description.textContent = detail;
        pair.append(title, description);
        return pair;
      }));
    }
  }

  getJson('/api/audit/rules').then(({ rules, categoryLimits }) => {
    renderDefinitionLists('[data-rule-list]', rules.map(({ title, detail }) => [title, detail]));
    renderDefinitionLists('[data-category-caps]', Object.entries(categoryLimits).map(([name, limit]) => [name, money(limit)]));
  }).catch(() => {
    for (const list of document.querySelectorAll('[data-rule-list], [data-category-caps]')) {
      list.textContent = 'Rules are temporarily unavailable. Reload to try again.';
    }
  });

  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.02, rootMargin: '0px 0px 40px' });

    for (const panel of document.querySelectorAll('[data-reveal]')) {
      if (panel.getBoundingClientRect().top <= innerHeight * .9) continue;
      panel.classList.add('will-reveal');
      observer.observe(panel);
    }
  }

  const steps = [...document.querySelectorAll('[data-flow-step]')];
  const screen = document.querySelector('.walkthrough-screen');
  const desktop = matchMedia('(min-width: 821px)');
  let frame = 0;

  function updateWalkthrough() {
    frame = 0;
    if (!desktop.matches || !screen.getClientRects().length) return;
    const readingLine = innerHeight * .57;
    let selected = 0;
    for (const [index, step] of steps.entries()) {
      if (step.getBoundingClientRect().top <= readingLine) selected = index;
    }
    if (screen.dataset.stage !== String(selected)) screen.dataset.stage = selected;
  }

  function scheduleWalkthrough() {
    if (!frame) frame = requestAnimationFrame(updateWalkthrough);
  }

  window.addEventListener('scroll', scheduleWalkthrough, { passive: true });
  window.addEventListener('resize', scheduleWalkthrough);
  window.addEventListener('hashchange', scheduleWalkthrough);
  scheduleWalkthrough();
})();
