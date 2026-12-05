const state = { transactions: [], section: 'overview', user: null, budgetPaise: 0, database: false, categoryLimits: {}, categorySettings: {}, aiAvailable: false, receipt: null };
function money(paise){ const sign = paise < 0 ? '-' : ''; return `${sign}₹${Math.abs(Math.round(paise || 0) / 100).toLocaleString('en-IN',{minimumFractionDigits:0,maximumFractionDigits:2})}`; }
function displayReason(reason) {
  return reason.replace(/(\d+) paise\b/g, (_, amount) => money(Number(amount)));
}
function dateLabel(value){ return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}); }
function escapeHtml(value){ return String(value ?? '').replace(/[&<>'"]/g, (char)=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char])); }
function balances(){ const approved = state.transactions.filter(t=>t.status==='approved'); const disputed = state.transactions.filter(t=>t.status==='disputed'); return { approved, disputed, approvedPaise:approved.reduce((s,t)=>s+t.amountPaise,0), disputedPaise:disputed.reduce((s,t)=>s+t.amountPaise,0) }; }
function showToast(message, type='success'){ const node=document.createElement('div'); node.className=`toast ${type}`; node.textContent=message; document.getElementById('toastRegion').appendChild(node); setTimeout(()=>node.remove(),4200); }
function setSection(section) {
  state.section = section;
  const navSection = section === 'scanner' ? 'transactions' : section;
  const page = document.getElementById(section + 'Section');
  for (const candidate of document.querySelectorAll('.page-section')) {
    candidate.classList.toggle('active-section', candidate === page);
  }
  for (const item of document.querySelectorAll('.nav-item')) {
    const active = item.dataset.section === navSection;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  document.getElementById('sectionTitle').textContent =
    section === 'overview' ? 'Overview' : page.querySelector('h2').textContent;
  window.scrollTo({ top: 0, behavior: 'instant' });
  render();
}
function openClaim(receipt = null) {
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  element('claimForm').reset();
  element('claimDate').value = receipt?.date || localDate.toISOString().slice(0, 10);
  claimDateEdited = false;
  claimCategoryEdited = false;
  setReceiptPreview('claimReceiptPreview');
  showError('claimScanReview');
  element('claimScanStatus').textContent = 'A scan fills blank fields for you to review.';
  element('claimScanProgress').classList.add('hidden');
  if (receipt) {
    fillBlankReceiptFields(receipt);
    if (Object.hasOwn(state.categoryLimits, receipt.category)) element('claimCategory').value = receipt.category;
    element('claimScanStatus').textContent = 'Receipt suggestions added. Review them before saving.';
  }
  showError('claimError');
  showClaimLimits();
  document.getElementById('claimDialog').showModal();
}
function closeClaim(){ document.getElementById('claimDialog').close(); }
function render(){ renderMetrics(); renderChart(); renderTables(); renderRadar(); renderVault(); renderReports(); renderFilters(); renderAllocation(); }
function renderMetrics() {
  const { approved, disputed, approvedPaise, disputedPaise } = balances();
  const approvalRate = state.transactions.length
    ? Math.round(100 * approved.length / state.transactions.length)
    : 0;
  const summary = disputed.length === 1
    ? '1 claim needs review.'
    : disputed.length + ' claims need review.';

  document.getElementById('overviewSummary').textContent = disputed.length ? summary : state.transactions.length ? 'No claims in dispute.' : 'Add your first claim to start auditing.';
  document.getElementById('rulesBudget').textContent = 'Workspace total budget: ' + money(state.budgetPaise) + '.';
  document.getElementById('availableBudget').textContent = money(state.budgetPaise - approvedPaise);
  document.getElementById('budgetDelta').textContent = 'from ' + money(state.budgetPaise) + ' total budget';
  document.getElementById('approvedClaims').textContent = approved.length;
  document.getElementById('approvedAmount').textContent = money(approvedPaise) + ' approved';
  document.getElementById('disputedClaims').textContent = disputed.length;
  document.getElementById('disputedAmount').textContent = money(disputedPaise) + ' quarantined';
  document.getElementById('confidenceValue').textContent = state.transactions.length ? approvalRate + '%' : '—';
  document.getElementById('confidenceRing').parentElement.style.setProperty('--confidence', approvalRate + '%');
  document.getElementById('transactionBadge').textContent = state.transactions.length;
  document.getElementById('vaultBadge').textContent = disputed.length;
  document.getElementById('radarRiskCount').textContent = disputed.length;
  document.getElementById('radarScore').textContent = disputed.reduce((sum, claim) => sum + claim.riskScore, 0);
}
const chartPeriod = document.getElementById('periodSelect');

function renderChart() {
  const totals = new Map(Object.keys(state.categoryLimits).map((category) => [category, 0]));
  const month = new Date();
  month.setDate(1);
  if (chartPeriod.value === 'last') month.setMonth(month.getMonth() - 1);
  const monthKey = String(month.getFullYear()) + '-' + String(month.getMonth() + 1).padStart(2, '0');

  for (const claim of state.transactions) {
    if (claim.status !== 'approved' || !totals.has(claim.category)) continue;
    if (chartPeriod.value !== 'all' && !claim.date?.startsWith(monthKey)) continue;
    totals.set(claim.category, totals.get(claim.category) + claim.amountPaise);
  }

  const peak = Math.max(1, ...totals.values());
  function column([category, total]) {
    const height = total ? Math.max(2, total / peak * 112) : 0;
    return '<div class="chart-column" title="' + escapeHtml(category) + ': ' + money(total) + '">' +
      '<div class="chart-bar" style="height:' + height + 'px"><span>' + money(total) + '</span></div>' +
      '<div class="chart-label">' + escapeHtml(category) + '</div></div>';
  }

  document.getElementById('categoryChart').innerHTML = [...totals].map(column).join('');
  document.getElementById('chartLegend').innerHTML = [...totals].map(([category, total]) =>
    '<span class="legend-item"><i class="legend-dot"></i>' + escapeHtml(category) + ' · ' + money(total) + '</span>'
  ).join('');
}

chartPeriod.addEventListener('change', renderChart);
function statusBadge(t){ return `<span class="status-label ${t.status}"><span class="status-dot ${t.status==='approved'?'green':''}"></span>${t.status==='approved'?'Approved':'In dispute'}</span>`; }
function renderTables(){ const recent=[...state.transactions].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,5); document.getElementById('recentTable').innerHTML=recent.map(t=>`<tr><td><span class="claim-name">${t.id}</span><span class="claim-date">${dateLabel(t.date)}</span></td><td class="merchant-name">${escapeHtml(t.merchant)}</td><td>${escapeHtml(t.category)}</td><td class="ref-code">${escapeHtml(t.reference)}</td><td><strong>${money(t.amountPaise)}</strong></td><td>${statusBadge(t)}</td></tr>`).join('') || `<tr><td colspan="6" class="empty-state">No claims yet.</td></tr>`; const q=(document.getElementById('transactionSearch')?.value||'').toLowerCase(); const sf=document.getElementById('statusFilter')?.value||'all'; const cf=document.getElementById('categoryFilter')?.value||'all'; const rows=state.transactions.filter(t=>(sf==='all'||t.status===sf)&&(cf==='all'||t.category===cf)&&`${t.merchant} ${t.reference} ${t.id}`.toLowerCase().includes(q)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)); document.getElementById('transactionsTable').innerHTML=rows.map(t=>`<tr><td><span class="claim-name">${t.id}</span><span class="claim-date">${dateLabel(t.date)}</span></td><td class="merchant-name">${escapeHtml(t.merchant)}</td><td>${escapeHtml(t.category)}</td><td class="ref-code">${escapeHtml(t.reference)}</td><td><strong>${money(t.amountPaise)}</strong></td><td>${statusBadge(t)}</td></tr>`).join('') || `<tr><td colspan="6" class="empty-state">No claims match your filters.</td></tr>`; }
function renderRadar() {
  const disputed = balances().disputed;
  element('signalCountLabel').textContent = disputed.length;
  const list = element('signalList');
  list.innerHTML = disputed.length ? disputed.map((claim) =>
    '<div class="signal-item"><div class="signal-icon red">!</div><div><strong>' +
      escapeHtml(claim.merchant) + '</strong><p>' + escapeHtml(claim.auditReasons.map(displayReason).join(' · ')) +
      '</p></div><span class="score">' + claim.riskScore + ' risk</span></div>'
  ).join('') : '<div class="empty-state">No active signals. The radar is clear.</div>';

  const visibleSignals = disputed.slice(0, 18);
  for (const field of document.querySelectorAll('.radar-blips')) {
    field.replaceChildren(...visibleSignals.map((claim, index) => {
      const angle = index * 2.4 - .65;
      const radius = 23 + (index % 3) * 7;
      const point = document.createElement('span');
      point.className = claim.auditReasons.length > 1 ? 'radar-blip multiple' : 'radar-blip';
      point.style.left = (50 + Math.cos(angle) * radius) + '%';
      point.style.top = (50 + Math.sin(angle) * radius) + '%';
      return point;
    }));
  }
}
function renderVault(){ const disputed=balances().disputed; document.getElementById('vaultTotal').textContent=money(balances().disputedPaise); document.getElementById('vaultGrid').innerHTML=disputed.length?disputed.map(t=>`<article class="vault-card"><span class="status-label disputed">● Quarantined</span><h3>${escapeHtml(t.merchant)}</h3><div class="vault-amount">${money(t.amountPaise)}</div><p class="claim-date">${t.id} · ${dateLabel(t.date)} · ${escapeHtml(t.reference)}</p><ul class="reason-list">${t.auditReasons.map(r=>`<li>${escapeHtml(displayReason(r))}</li>`).join('')}</ul><div class="vault-meta"><span>Risk score</span><strong>${t.riskScore}/100</strong></div></article>`).join(''):`<div class="surface-card empty-state">Your disputed vault is empty. Clean submissions appear in the approved ledger.</div>`; }
function spentIn(category, approved = balances().approved) {
  return approved.filter((claim) => claim.category === category).reduce((sum, claim) => sum + claim.amountPaise, 0);
}

function renderReports() {
  const { approved, disputedPaise } = balances();
  const rate = state.transactions.length ? Math.round(100 * approved.length / state.transactions.length) : 0;
  element('approvalRate').textContent = state.transactions.length ? rate + '%' : '—';
  element('approvalProgress').style.width = rate + '%';
  element('protectedValue').textContent = money(disputedPaise);
  element('reportCategories').innerHTML = Object.entries(state.categoryLimits).map(([category, limit]) => {
    const percent = limit ? Math.round(100 * spentIn(category, approved) / limit) : 0;
    return '<div class="report-category"><span>' + escapeHtml(category) + '</span>' +
      '<div class="report-track"><i style="width:' + Math.min(100, percent) + '%"></i></div>' +
      '<strong>' + (limit ? percent + '%' : 'Paused') + '</strong></div>';
  }).join('');
  element('reportTable').innerHTML = [...state.transactions].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((claim) =>
    '<tr><td>' + new Date(claim.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) +
    '</td><td><strong>' + escapeHtml(claim.id) + '</strong> · ' + escapeHtml(claim.merchant) +
    '</td><td>' + statusBadge(claim) + '</td><td>' + claim.auditReasons.length + '</td></tr>'
  ).join('');
}

function renderFilters() {
  const options = Object.keys(state.categoryLimits);
  const filter = element('categoryFilter');
  const currentFilter = filter.value;
  const claim = element('claimCategory');
  const currentClaim = claim.value;
  filter.replaceChildren(new Option('All expense areas', 'all'), ...options.map((name) => new Option(name, name)));
  filter.value = options.includes(currentFilter) ? currentFilter : 'all';
  claim.replaceChildren(...options.map((name) => new Option(name, name)));
  if (options.includes(currentClaim)) claim.value = currentClaim;
}

function renderAllocation() {
  const { approved, approvedPaise } = balances();
  element('allocationTotal').textContent = money(state.budgetPaise);
  element('allocationRemaining').textContent = money(state.budgetPaise - approvedPaise) + ' available';
  const cards = [];
  const limits = [];
  for (const [name, entry] of Object.entries(state.categorySettings)) {
    const card = document.createElement('article');
    card.className = 'surface-card allocation-card';
    const heading = document.createElement('h3');
    heading.textContent = name;
    const totals = document.createElement('p');
    totals.textContent = money(spentIn(name, approved)) + ' approved · ' + money(entry.limitPaise) + ' cap';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'secondary-button';
    edit.textContent = 'Edit cap';
    edit.setAttribute('aria-label', 'Edit cap for ' + name);
    edit.dataset.editCategory = name;
    edit.disabled = !canEditAllocations();
    card.append(heading);
    if (entry.description) {
      const description = document.createElement('p');
      description.textContent = entry.description;
      card.append(description);
    }
    card.append(totals, edit);
    cards.push(card);
    const line = document.createElement('div');
    const label = document.createElement('dt');
    const amount = document.createElement('dd');
    label.textContent = name;
    amount.textContent = money(entry.limitPaise);
    line.append(label, amount);
    limits.push(line);
  }
  element('allocationGrid').replaceChildren(...cards);
  element('workspaceRuleCaps').replaceChildren(...limits);
}

const receiptFieldLabels = {
  merchant: 'Merchant', amount: 'Amount', date: 'Receipt date', reference: 'Payment reference',
  category: 'Suggested expense area',
};

function showExtraction(fields, status, conflicts = []) {
  state.receipt = fields;
  const hasValues = Object.keys(receiptFieldLabels).some((key) => fields[key]);
  const disputed = new Set(conflicts.map(({ key }) => key));
  element('useReceipt').classList.toggle('hidden', !hasValues && !conflicts.length);
  const badge = element('extractionStatus');
  badge.textContent = status;
  badge.className = 'status-label neutral';
  element('extractedFields').innerHTML = Object.entries(receiptFieldLabels).map(([key, label]) => {
    const value = fields[key];
    const display = disputed.has(key) ? 'Check image' : value && (key === 'amount' ? '₹' + value : value);
    return '<div class="extracted-field"><span>' + label + '</span><strong>' + escapeHtml(display || 'Not found') + '</strong></div>';
  }).join('');
  showError('receiptReview', reviewMessage(conflicts));
}
function exportCsv() {
  const columns = [
    'id', 'date', 'merchant', 'category', 'reference', 'amountPaise', 'receiptDate',
    'receiptAmountPaise', 'status', 'riskScore', 'auditReasons', 'note',
  ];
  const rows = state.transactions.map((record) => columns.map((field) => {
    const value = record[field];
    let cell = Array.isArray(value) ? value.join(' | ') : String(value ?? '');
    if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(','));
  const blob = new Blob([[columns.join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'zero-leak-audit-' + new Date().toISOString().slice(0, 10) + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  showToast('Audit CSV exported.');
}
const element = (id) => document.getElementById(id);
const landingView = element('landingView');
const loginView = element('loginView');
const appView = element('appView');
let authMode = 'sign-in';

async function api(url, { method = 'GET', body, demo = Boolean(state.user?.guest) } = {}) {
  const headers = {};
  if (demo) headers['X-Zero-Leak-Workspace'] = 'demo';
  const options = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'The request could not be completed.'), {
    existingCategory: result.existingCategory, match: result.match,
  });
  return result;
}

function showError(target, message = '') {
  element(target).textContent = message;
  element(target).classList.toggle('hidden', !message);
}

function showView(view) {
  for (const candidate of [landingView, loginView, appView]) {
    candidate.classList.toggle('hidden', candidate !== view);
  }
}

function showAuth(register) {
  authMode = register ? 'create-account' : 'sign-in';
  showView(loginView);
  showError('authError');
  element('signInTitle').textContent = register ? 'Create a workspace' : 'Sign in';
  element('authDescription').textContent = register
    ? 'Set your starting budget and open a workspace with an empty ledger.'
    : 'Sign in to access your claims and reports.';
  element('authSubmit').textContent = register ? 'Create workspace' : 'Sign in';
  element('authSwitch').href = register ? '#sign-in' : '#create-account';
  element('authSwitch').textContent = register ? 'I already have an account' : 'Create a workspace';
  element('loginPassword').autocomplete = register ? 'new-password' : 'current-password';
  element('loginPassword').minLength = register ? 8 : 0;
  for (const [wrapper, field] of [['signupName', 'loginName'], ['signupBudget', 'loginBudget']]) {
    element(wrapper).classList.toggle('hidden', !register);
    element(field).disabled = !register;
    element(field).required = register;
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
  element('signInTitle').focus({ preventScroll: true });
}

function showWorkspace() {
  const user = state.user;
  if (!user) return;
  const first = user.name.split(/\s+/)[0];
  element('welcomeTitle').textContent = user.guest ? 'Full demo workspace' : 'Welcome, ' + first + '.';
  element('workspaceAvatar').textContent = user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  element('workspaceName').textContent = user.demo ? 'Sample workspace' : 'Personal workspace';
  element('storageLabel').textContent = user.guest ? 'Sample data in this demo session' : user.demo ? 'Shared sample account' : state.database ? 'Saved to your account' : 'Saved on this server';
  element('resetDemo').classList.toggle('hidden', !user.demo);
  element('editBudget').classList.toggle('hidden', user.demo && !user.guest);
  element('editAllocationBudget').disabled = !canEditAllocations();
  element('addBudgetCategory').disabled = !canEditAllocations();
  element('addClaimCategory').classList.toggle('hidden', !canEditAllocations());
  element('sampleTools').classList.toggle('hidden', !user.demo);
  element('logoutButton').textContent = user.guest ? 'Leave demo' : 'Log out';
  for (const id of ['scannerMode', 'claimScannerMode']) {
    element(id).textContent = state.aiAvailable
      ? 'Uploading sends a resized image to Groq for AI autofill. ZERO LEAK saves only the claim fields you submit.'
      : 'Images are scanned in your browser.';
  }
  showView(appView);
  setSection('overview');
  element('welcomeTitle').focus({ preventScroll: true });
}

async function loadWorkspace(user) {
  const data = await api('/api/transactions', { demo: user.guest });
  state.user = user;
  state.transactions = data.transactions;
  state.budgetPaise = data.budgetPaise;
  state.database = data.database;
  state.categoryLimits = data.categoryLimits;
  state.categorySettings = data.categorySettings;
  state.aiAvailable = data.aiAvailable;
}

let openingDemo;

async function showRoute() {
  const name = location.hash.slice(1);
  if (name === 'sign-in' || name === 'create-account') {
    if (name === 'sign-in' && state.user && !state.user.guest) {
      location.replace('#workspace');
      return;
    }
    showAuth(name === 'create-account');
    return;
  }

  if (name === 'playground') {
    if (openingDemo) return;
    openingDemo = api('/api/auth/demo', { method: 'POST', demo: true });
    try {
      const session = await openingDemo;
      if (location.hash !== '#playground') return;
      await loadWorkspace(session.user);
      if (location.hash === '#playground') {
        resetWorkspaceInputs();
        showWorkspace();
      }
    } catch (error) {
      if (location.hash === '#playground') location.replace('#demo');
      showToast(error.message, 'warning');
    } finally {
      openingDemo = null;
    }
    return;
  }

  if (name === 'workspace') {
    if (!state.user || state.user.guest) {
      try {
        const session = await api('/api/auth/me', { demo: false });
        if (session.authenticated && location.hash === '#workspace') await loadWorkspace(session.user);
      } catch (error) {
        showToast(error.message, 'warning');
      }
    }
    if (location.hash !== '#workspace') return;
    if (state.user && !state.user.guest) showWorkspace();
    else location.replace('#sign-in');
    return;
  }

  const switchedView = landingView.classList.contains('hidden');
  showView(landingView);
  if (switchedView && ['demo', 'how-it-works', 'rules'].includes(name)) {
    const target = element(name);
    requestAnimationFrame(() => target.scrollIntoView({ block: 'start', behavior: 'instant' }));
  } else if (!name) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function resetWorkspaceInputs() {
  scanVersion += 1;
  element('receiptText').value = '';
  element('receiptImage').value = '';
  element('receiptScanStatus').textContent = '';
  element('receiptScanProgress').classList.add('hidden');
  setReceiptPreview('receiptPreview');
  setReceiptPreview('claimReceiptPreview');
  showError('receiptReview');
  element('extractionStatus').textContent = 'Waiting';
  element('extractionStatus').className = 'status-label neutral';
  element('useReceipt').classList.add('hidden');
  state.receipt = null;
  const empty = document.createElement('div');
  empty.className = 'empty-state';
  empty.textContent = 'Parse a receipt to preview its fields.';
  element('extractedFields').replaceChildren(empty);
  element('claimForm').reset();
  element('transactionSearch').value = '';
  element('statusFilter').value = 'all';
  element('categoryFilter').value = 'all';
}

async function authenticate(route, credentials) {
  const submit = element('authSubmit');
  submit.disabled = true;
  showError('authError');

  try {
    const result = await api('/api/auth/' + route, { method: 'POST', body: credentials, demo: false });
    await loadWorkspace(result.user);
    element('loginForm').reset();
    resetWorkspaceInputs();
    if (location.hash === '#workspace') showWorkspace();
    else location.hash = 'workspace';
  } catch (error) {
    showError('authError', error.message);
  } finally {
    submit.disabled = false;
  }
}

element('loginForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const register = authMode === 'create-account';
  const data = { email: element('loginEmail').value, password: element('loginPassword').value };
  if (register) {
    data.name = element('loginName').value;
    data.budget = element('loginBudget').value;
  }
  authenticate(register ? 'register' : 'login', data);
});

element('logoutButton').addEventListener('click', async () => {
  try {
    const guest = state.user?.guest;
    if (!guest) await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    state.transactions = [];
    location.hash = guest ? 'demo' : 'sign-in';
    if (!guest) showToast('Signed out.');
  } catch (error) {
    showToast(error.message, 'warning');
  }
});

element('resetDemo').addEventListener('click', async () => {
  if (!state.user?.demo || !confirm('Restore the sample claims and starting budget in this demo?')) return;
  try {
    const result = await api('/api/transactions', { method: 'DELETE' });
    state.transactions = result.transactions;
    state.budgetPaise = result.budgetPaise;
    state.categoryLimits = result.categoryLimits;
    state.categorySettings = result.categorySettings;
    render();
    showToast('Sample claims restored.');
  } catch (error) {
    showToast(error.message, 'warning');
  }
});

element('claimForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (scanInProgress && activeScan === 'claim') return;
  const button = event.submitter;
  button.disabled = true;
  const data = {
    merchant: element('claimMerchant').value,
    reference: element('claimReference').value,
    amount: element('claimAmount').value,
    date: element('claimDate').value,
    receiptDate: element('claimReceiptDate').value,
    receiptAmount: element('claimReceiptAmount').value,
    category: element('claimCategory').value,
    note: element('claimNote').value,
  };
  showError('claimError');
  try {
    const { transaction } = await api('/api/transactions', { method: 'POST', body: data });
    state.transactions.unshift(transaction);
    closeClaim();
    event.target.reset();
    const approved = transaction.status === 'approved';
    setSection(approved ? 'transactions' : 'vault');
    showToast(approved ? 'Claim approved and saved.' : 'Claim saved in the Disputed Vault.', approved ? 'success' : 'warning');
  } catch (error) {
    showError('claimError', error.message);
  } finally {
    button.disabled = false;
  }
});

async function importClaimsCsv(text) {
  const claims = readClaimsCsv(text);
  const { transactions } = await api('/api/transactions/import', { method: 'POST', body: { claims } });
  state.transactions.unshift(...transactions);
  render();
  return transactions;
}

element('csvInput').addEventListener('change', async (event) => {
  const input = event.target;
  const file = input.files[0];
  if (!file) return;
  input.disabled = true;
  try {
    if (file.size > 1_000_000) throw new Error('Choose a CSV file under 1 MB.');
    const transactions = await importClaimsCsv(await file.text());
    const disputed = transactions.filter((claim) => claim.status === 'disputed').length;
    showToast(transactions.length + ' imported · ' + disputed + ' in dispute', disputed ? 'warning' : 'success');
  } catch (error) {
    showToast(error.message, 'warning');
  } finally {
    input.value = '';
    input.disabled = false;
  }
});

element('runSampleCsv').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  const reference = 'SAMPLE-' + Date.now();
  const mealsCap = state.categoryLimits.Meals / 100;
  const input = [
    'merchant,reference,amount,date,category,receiptDate,receiptAmount,note',
    'Sample Metro,' + reference + ',1250.25,2026-12-05,Travel,2026-12-05,1250.25,Clean claim',
    'Sample Duplicate,' + reference + ',1250.25,2026-12-05,Travel,2026-12-05,1250.25,Reused reference',
    'Sample Stationery,' + reference + '-DATE,350.75,2026-12-05,Supplies,2026-12-04,350.75,Receipt date mismatch',
    'Sample Cafe,' + reference + '-AMOUNT,200.50,2026-12-05,Meals,2026-12-05,199.50,Receipt amount mismatch',
    'Sample Catering,' + reference + '-CAP,' + (mealsCap + 1).toFixed(2) + ',2026-12-05,Meals,,,Category cap exceeded',
  ].join('\n');
  try {
    const transactions = await importClaimsCsv(input);
    const disputed = transactions.filter((claim) => claim.status === 'disputed').length;
    setSection('transactions');
    showToast(transactions.length + ' sample claims audited · ' + disputed + ' sent to the vault', 'warning');
  } catch (error) {
    showToast(error.message, 'warning');
  } finally {
    button.disabled = false;
  }
});

function showClaimLimits() {
  const category = element('claimCategory').value;
  const totals = balances();
  const used = totals.approved.filter((claim) => claim.category === category)
    .reduce((sum, claim) => sum + claim.amountPaise, 0);
  element('claimLimits').textContent = category + ' remaining: '
    + money(state.categoryLimits[category] - used) + ' · Total remaining: ' + money(state.budgetPaise - totals.approvedPaise);
}
element('claimCategory').addEventListener('change', showClaimLimits);

function openBudget() {
  element('budgetAmount').value = (state.budgetPaise / 100).toFixed(2);
  showError('budgetError');
  element('budgetDialog').showModal();
}
for (const id of ['editBudget', 'editAllocationBudget']) element(id).addEventListener('click', openBudget);
element('closeBudget').addEventListener('click', () => element('budgetDialog').close());
element('budgetForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  showError('budgetError');
  try {
    const result = await api('/api/workspace/budget', { method: 'PATCH', body: { budget: element('budgetAmount').value } });
    state.budgetPaise = result.budgetPaise;
    element('budgetDialog').close();
    render();
    showToast('Budget updated.');
  } catch (error) {
    showError('budgetError', error.message);
  } finally {
    button.disabled = false;
  }
});

element('mainNav').addEventListener('click', (event) => {
  const item = event.target.closest('[data-section]');
  if (item) setSection(item.dataset.section);
});
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-go]');
  if (target) setSection(target.dataset.go);
});
for (const id of ['newClaimTop', 'newClaimButton']) element(id).addEventListener('click', () => openClaim());
for (const id of ['closeDialog', 'cancelDialog']) element(id).addEventListener('click', closeClaim);
for (const id of ['exportTop', 'exportReport']) element(id).addEventListener('click', exportCsv);
element('transactionSearch').addEventListener('input', renderTables);
element('statusFilter').addEventListener('change', renderTables);
element('categoryFilter').addEventListener('change', renderTables);
element('localParse').addEventListener('click', () => {
  const text = element('receiptText').value.trim();
  if (!text) return showToast('Paste receipt text first.', 'warning');
  showExtraction(ReceiptCapture.parseText(text), 'Local text');
  showToast('Local receipt parser completed.');
});
element('useReceipt').addEventListener('click', () => {
  if (state.receipt) {
    openClaim(state.receipt);
    showError('claimScanReview', element('receiptReview').textContent);
  }
});

function canEditAllocations() {
  return Boolean(state.user && (!state.user.demo || state.user.guest));
}

const categoryEditor = { editing: '', fromClaim: false, conflict: '' };

function openCategoryEditor(name = '') {
  if (!canEditAllocations()) return;
  const entry = Object.hasOwn(state.categorySettings, name) ? state.categorySettings[name] : null;
  categoryEditor.editing = entry ? name : '';
  categoryEditor.fromClaim = element('claimDialog').open;
  categoryEditor.conflict = '';
  element('categoryForm').reset();
  element('categoryDialogTitle').textContent = entry ? 'Edit cap for ' + name : 'Add expense area';
  element('categoryName').value = entry ? name : '';
  element('categoryName').readOnly = Boolean(entry);
  element('categoryCap').value = entry ? (entry.limitPaise / 100).toFixed(2) : '';
  element('categoryDescription').value = entry?.description || '';
  element('categoryDescription').readOnly = Boolean(entry);
  element('categoryAiLabel').classList.toggle('hidden', !state.aiAvailable || Boolean(entry));
  element('useMatchedCategory').classList.add('hidden');
  element('categoryHelp').textContent = entry
    ? 'Approved spending already recorded in this area sets the minimum cap.'
    : 'Choose a distinct area. For example, Car and Auto fares belong under Travel.';
  showError('categoryError');
  element('categoryDialog').showModal();
}

for (const id of ['addBudgetCategory', 'addClaimCategory']) {
  element(id).addEventListener('click', () => openCategoryEditor());
}
element('allocationGrid').addEventListener('click', (event) => {
  const action = event.target.closest('[data-edit-category]');
  if (action) openCategoryEditor(action.dataset.editCategory);
});
element('closeCategory').addEventListener('click', () => element('categoryDialog').close());
element('useMatchedCategory').addEventListener('click', () => {
  const match = categoryEditor.conflict;
  element('categoryDialog').close();
  if (categoryEditor.fromClaim && element('claimDialog').open) {
    element('claimCategory').value = match;
    showClaimLimits();
  } else {
    openCategoryEditor(match);
  }
});
element('categoryForm').addEventListener('input', () => {
  categoryEditor.conflict = '';
  element('useMatchedCategory').classList.add('hidden');
  showError('categoryError');
});
element('categoryForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  const editing = Boolean(categoryEditor.editing);
  const fields = {
    name: element('categoryName').value, limit: element('categoryCap').value,
    description: element('categoryDescription').value, useAi: !editing && state.aiAvailable && element('categoryAi').checked,
  };
  button.disabled = true;
  button.textContent = editing ? 'Saving…' : 'Checking overlap…';
  element('useMatchedCategory').classList.add('hidden');
  showError('categoryError');
  try {
    const result = await api('/api/workspace/categories', { method: editing ? 'PATCH' : 'POST', body: fields });
    state.categoryLimits = result.categoryLimits;
    state.categorySettings = result.categorySettings;
    element('categoryDialog').close();
    render();
    if (categoryEditor.fromClaim && element('claimDialog').open) {
      element('claimCategory').value = result.name;
      showClaimLimits();
    }
    const checks = result.check === 'ai' ? ' · local and AI overlap checks passed'
      : result.check === 'fallback' ? ' · local checks passed (Groq unavailable)' : '';
    showToast((editing ? 'Category cap saved' : 'Expense area added') + checks);
  } catch (error) {
    if (error.existingCategory) {
      categoryEditor.conflict = error.existingCategory;
      element('useMatchedCategory').textContent = 'Use ' + error.existingCategory;
      element('useMatchedCategory').classList.remove('hidden');
    }
    showError('categoryError', (error.match === 'ai' ? 'AI overlap check. ' : '') + error.message);
  } finally {
    button.disabled = false;
    button.textContent = 'Save expense area';
  }
});

function fillBlankReceiptFields(fields) {
  const targets = {
    claimMerchant: fields.merchant, claimReference: fields.reference, claimAmount: fields.amount,
    claimReceiptDate: fields.date, claimReceiptAmount: fields.amount,
  };
  for (const [id, value] of Object.entries(targets)) {
    if (!element(id).value.trim() && value) element(id).value = value;
  }
}

let scanVersion = 0;
let scanInProgress = false;
let activeScan = '';
let claimDateEdited = false;
let claimCategoryEdited = false;

function setReceiptPreview(id, canvas) {
  const preview = element(id);
  preview.classList.toggle('hidden', !canvas);
  if (canvas) preview.src = canvas.toDataURL('image/jpeg', .7);
  else preview.removeAttribute('src');
}

function reviewMessage(conflicts) {
  if (!conflicts.length) return '';
  const pairs = conflicts.map(({ key, local, ai }) =>
    receiptFieldLabels[key] + ' reads “' + local + '” or “' + ai + '”'
  );
  return 'Check the image and enter these fields yourself. ' + pairs.join('. ') + '.';
}

async function scanReceipt(image, source) {
  if (!image || scanInProgress) return;
  const claim = source === 'claim';
  const status = element(claim ? 'claimScanStatus' : 'receiptScanStatus');
  const progress = element(claim ? 'claimScanProgress' : 'receiptScanProgress');
  const preview = claim ? 'claimReceiptPreview' : 'receiptPreview';
  const useAi = state.aiAvailable && image instanceof Blob;
  const version = ++scanVersion;
  const isCurrent = () => version === scanVersion && (!claim || element('claimDialog').open);
  scanInProgress = true;
  activeScan = source;
  const controls = ['receiptImage', 'claimImage', 'sampleReceipt', 'localParse'].map(element);
  controls.forEach((control) => { control.disabled = true; });
  const submit = element('claimForm').querySelector('button[type="submit"]');
  if (claim) submit.disabled = true;
  progress.value = 0;
  progress.classList.remove('hidden');
  status.textContent = 'Starting the image scanner…';
  setReceiptPreview(preview);
  if (claim) showError('claimScanReview');
  else {
    element('receiptText').value = '';
    showExtraction({}, 'Scanning');
  }
  try {
    const canvas = await ReceiptCapture.prepare(image);
    if (!isCurrent()) return;
    setReceiptPreview(preview, canvas);
    const localScan = ReceiptCapture.scan(canvas, ({ status: stage, progress: part }) => {
      if (!isCurrent()) return;
      const reading = stage === 'recognizing text';
      progress.value = reading ? Math.round(34 + 64 * part) : Math.max(progress.value, Math.round(30 * part));
      status.textContent = reading ? 'Reading receipt text… ' + Math.round(part * 100) + '%' : 'Preparing the receipt scanner…';
    });
    const jpeg = useAi ? ReceiptCapture.visionPayload(canvas) : '';
    const aiScan = jpeg ? api('/api/receipts/scan', { method: 'POST', body: { image: jpeg } }) : null;
    const [local, ai] = await Promise.allSettled([localScan, aiScan]);
    if (!isCurrent()) return;

    const { fields, conflicts } = ReceiptCapture.mergeFields(local.value?.fields, ai.value?.fields);
    for (const { key } of conflicts) fields[key] = '';
    const hasValues = Object.keys(receiptFieldLabels).some((key) => fields[key]);
    progress.value = 100;
    if (claim) {
      fillBlankReceiptFields(fields);
      if (!claimDateEdited && fields.date) element('claimDate').value = fields.date;
      if (!claimCategoryEdited && Object.hasOwn(state.categoryLimits, fields.category)) {
        element('claimCategory').value = fields.category;
        showClaimLimits();
      }
      showError('claimScanReview', reviewMessage(conflicts));
    } else {
      element('receiptText').value = local.value?.text || '';
      showExtraction(fields, hasValues || conflicts.length ? 'Review fields' : 'Try another image', conflicts);
    }
    status.textContent = hasValues || conflicts.length
      ? 'Scan complete. Review the merchant, amount, date and reference against the image.'
      : 'No claim details found. Try a clearer image or enter the fields manually.';
  } catch (error) {
    if (isCurrent()) {
      status.textContent = error.message || 'The image could not be read. Try a sharper image.';
      if (!claim) showExtraction({}, 'Try another image');
    }
  } finally {
    if (isCurrent()) progress.classList.add('hidden');
    if (claim) submit.disabled = false;
    activeScan = '';
    scanInProgress = false;
    controls.forEach((control) => { control.disabled = false; });
  }
}

element('receiptImage').addEventListener('change', (event) => {
  const image = event.target.files[0];
  event.target.value = '';
  scanReceipt(image, 'scanner');
});
element('claimImage').addEventListener('change', (event) => {
  const image = event.target.files[0];
  event.target.value = '';
  scanReceipt(image, 'claim');
});
element('sampleReceipt').addEventListener('click', () => scanReceipt(ReceiptCapture.sampleImage(), 'scanner'));
element('claimDate').addEventListener('input', () => { claimDateEdited = true; });
element('claimCategory').addEventListener('change', () => { claimCategoryEdited = true; });
element('claimDialog').addEventListener('close', () => {
  if (activeScan === 'claim') scanVersion += 1;
  setReceiptPreview('claimReceiptPreview');
});
window.addEventListener('hashchange', showRoute);
showRoute();
