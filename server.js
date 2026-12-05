const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const crypto = require('node:crypto');
const { auditTransaction, calculateBalances, CATEGORY_LIMITS, DEFAULT_BUDGET_PAISE, parseAmountToPaise } = require('./lib/audit');
const { RULES, evaluateScenarios } = require('./lib/demo');
const db = require('./lib/db');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_SECONDS = 86400;

function sessionCookieName(request) {
  return request.headers['x-zero-leak-workspace'] === 'demo' ? 'zero_leak_demo' : 'zero_leak_session';
}

function sessionHash(request) {
  const name = sessionCookieName(request) + '=';
  const token = request.headers.cookie?.split(';').map((entry) => entry.trim())
    .find((entry) => entry.startsWith(name))?.slice(name.length);
  return /^[a-f0-9]{64}$/.test(token || '') ? crypto.createHash('sha256').update(token).digest('hex') : null;
}

async function currentUser(request) {
  const hash = sessionHash(request);
  return hash ? db.sessionUser(hash) : null;
}

function publicUser(user) {
  return user && {
    name: user.name,
    email: user.guest ? undefined : user.email,
    demo: user.demo,
    guest: user.guest,
    budgetPaise: user.budgetPaise,
  };
}

function setSessionCookie(request, response, token, maxAge = SESSION_SECONDS) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  response.setHeader('Set-Cookie',
    sessionCookieName(request) + '=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + maxAge + secure);
}

async function startSession(request, response, user, status = 200) {
  const oldSession = sessionHash(request);
  if (oldSession) await db.deleteSession(oldSession);
  const token = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  await db.saveSession(hash, user.id, Date.now() + SESSION_SECONDS * 1000);
  setSessionCookie(request, response, token);
  return sendJson(response, status, { authenticated: true, user: publicUser(user) });
}
async function requireUser(request, response) { const user = await currentUser(request); if (!user) { sendJson(response, 401, { error: 'Authentication required' }); return null; } return user; }

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) reject(badRequest('Request too large.', 413));
    });
    request.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch { reject(badRequest('Invalid JSON.')); }
    });
    request.on('error', reject);
  });
}

function sendJson(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}

async function receiptIntelligence(payload) {
  if (!process.env.GROQ_API_KEY) return { available: false, message: 'Groq is not configured. Use the local receipt parser or manual fields.' };
  const model = process.env.GROQ_MODEL || 'llama-3.1-8b-instant';
  const prompt = `Extract receipt fields from the text below. Return JSON only with keys merchant, amount, date, reference, category, confidence. amount must be a decimal rupee number or null. Do not invent missing values. Text:\n${String(payload.text || '').slice(0, 12000)}`;
  const result = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({ model, temperature: 0, max_tokens: 300, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!result.ok) throw new Error(`Groq request failed with status ${result.status}`);
  const data = await result.json();
  const content = data.choices?.[0]?.message?.content || '{}';
  const cleaned = content.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  return { available: true, model, fields: JSON.parse(cleaned) };
}

function serveStatic(request, response, pathname) {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, requested));
  if (!filePath.startsWith(PUBLIC_DIR)) return sendJson(response, 403, { error: 'Forbidden' });
  fs.readFile(filePath, (error, content) => {
    if (error) return sendJson(response, 404, { error: 'Not found' });
    const ext = path.extname(filePath);
    const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
    response.writeHead(200, { 'Content-Type': `${types[ext] || 'application/octet-stream'}; charset=utf-8` });
    response.end(content);
  });
}

let databaseReady;
async function ensureDatabaseReady() { if (!databaseReady) databaseReady = db.init(); return databaseReady; }

function badRequest(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function readText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max + 1) : '';
}

function readBudget(value) {
  const budget = typeof value === 'string' ? parseAmountToPaise(value) : NaN;
  if (!Number.isSafeInteger(budget) || budget <= 0 || budget > 100000000000) {
    throw badRequest('Enter a total budget between ₹0.01 and ₹1,00,00,00,000.');
  }
  return budget;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(+parsed) && parsed.toISOString().slice(0, 10) === value && !value.startsWith('0000');
}

function readClaim(input, index, batch) {
  const prefix = batch ? 'CSV row ' + (index + 2) + ': ' : '';
  const merchant = readText(input?.merchant, 120);
  const reference = readText(input?.reference, 128);
  const date = readText(input?.date, 10);
  const receiptDate = readText(input?.receiptDate, 10);
  const amount = typeof input?.amount === 'string' ? parseAmountToPaise(input.amount) : NaN;
  const receiptAmount = readText(input?.receiptAmount, 32);
  const note = readText(input?.note, 500);
  const category = readText(input?.category, 30) || 'Other';
  if (!merchant || merchant.length > 120 || reference.length > 128 || note.length > 500 || !validDate(date) || (receiptDate && !validDate(receiptDate))) {
    throw badRequest(prefix + 'Check the merchant, reference, and dates.');
  }
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100000000000) {
    throw badRequest(prefix + 'Enter a positive claim amount with up to two decimal places.');
  }
  const receiptPaise = receiptAmount ? parseAmountToPaise(receiptAmount) : null;
  if (receiptPaise != null && (!Number.isSafeInteger(receiptPaise) || receiptPaise > 100000000000)) {
    throw badRequest(prefix + 'Enter a valid receipt amount with up to two decimal places.');
  }
  const canonicalCategory = Object.keys(CATEGORY_LIMITS).find((name) => name.toLowerCase() === category.toLowerCase());
  if (!canonicalCategory) throw badRequest(prefix + 'Choose a supported category.');
  return {
    id: 'ZL-' + crypto.randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase(),
    merchant, reference, date, receiptDate: receiptDate || null,
    amountPaise: amount, receiptAmountPaise: receiptPaise, category: canonicalCategory, note,
  };
}

async function submitClaims(userId, inputs, batch) {
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 250) {
    throw badRequest('Provide between 1 and 250 claims.');
  }
  const claims = inputs.map((input, index) => readClaim(input, index, batch));
  return db.editWorkspace(userId, (user, existing) => {
    const ledger = [...existing];
    const added = [];
    for (const claim of claims) {
      const audited = auditTransaction(claim, ledger, CATEGORY_LIMITS, user.budgetPaise);
      ledger.push(audited);
      added.push(audited);
    }
    return { added, result: added };
  });
}

async function handleApi(request, response, pathname) {
  const { method } = request;
  if (method === 'POST' && pathname === '/api/auth/demo') {
    if (sessionCookieName(request) !== 'zero_leak_demo') throw badRequest('Open the public demo from the landing page.');
    const guest = await currentUser(request);
    if (guest?.guest) return sendJson(response, 200, { authenticated: true, user: publicUser(guest) });
    return await startSession(request, response, await db.createGuest(), 201);
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    const user = await currentUser(request);
    return sendJson(response, 200, { authenticated: Boolean(user), user: publicUser(user) });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    if (sessionCookieName(request) === 'zero_leak_demo') throw badRequest('Sign in to open your personal workspace.');
    const payload = await readBody(request);
    const email = readText(payload?.email, 254).toLowerCase();
    const password = typeof payload?.password === 'string' ? payload.password : '';
    if (!email || !password || password.length > 128) throw badRequest('Invalid email or password.', 401);
    const user = await db.findUserByEmail(email);
    const candidate = db.passwordHash(password, user?.salt || 'zero-leak-invalid-user-salt');
    if (!user || !crypto.timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(user.passwordHash, 'hex'))) {
      throw badRequest('Invalid email or password.', 401);
    }
    return startSession(request, response, user);
  }

  if (method === 'POST' && pathname === '/api/auth/register') {
    if (sessionCookieName(request) === 'zero_leak_demo') throw badRequest('Create your account from the landing page.');
    const payload = await readBody(request);
    const name = readText(payload?.name, 80);
    const email = readText(payload?.email, 254).toLowerCase();
    const password = typeof payload?.password === 'string' ? payload.password : '';
    if (!name || name.length > 80 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw badRequest('Enter a valid name and email address.');
    }
    if (password.length < 8 || password.length > 128) throw badRequest('Use a password with 8–128 characters.');
    const budget = readBudget(payload.budget);
    const user = await db.createUser(email, name, password, budget);
    if (!user) throw badRequest('An account already uses that email. Sign in instead.', 409);
    return startSession(request, response, user, 201);
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const hash = sessionHash(request);
    if (hash) await db.deleteSession(hash);
    setSessionCookie(request, response, '', 0);
    return sendJson(response, 200, { authenticated: false });
  }

  const user = await requireUser(request, response);
  if (!user) return;

  if (method === 'POST' && pathname === '/api/receipt-intelligence') {
    if (user.guest) return sendJson(response, 200, { available: false, message: 'The public demo uses the local receipt parser. Live Groq extraction is available after sign-in when configured.' });
    try {
      return sendJson(response, 200, await receiptIntelligence(await readBody(request)));
    } catch {
      return sendJson(response, 502, { available: false, message: 'Groq is unavailable. Try the local receipt parser.' });
    }
  }

  if (pathname === '/api/workspace/budget' && method === 'PATCH') {
    if (user.demo && !user.guest) throw badRequest('Budget settings are available in personal and guest workspaces.', 403);
    const budget = readBudget((await readBody(request)).budget);
    await db.editWorkspace(user.id, (account, claims) => {
      if (budget < calculateBalances(claims, budget).approvedPaise) {
        throw badRequest('The total budget cannot be lower than approved spending.');
      }
      return { budgetPaise: budget };
    });
    return sendJson(response, 200, { budgetPaise: budget });
  }

  if (pathname === '/api/transactions' && method === 'GET') {
    return sendJson(response, 200, {
      transactions: await db.listTransactions(user.id),
      budgetPaise: user.budgetPaise,
      categoryLimits: CATEGORY_LIMITS,
      database: db.DATABASE_CONFIGURED,
    });
  }

  if (pathname === '/api/transactions' && method === 'POST') {
    const [transaction] = await submitClaims(user.id, [await readBody(request)], false);
    return sendJson(response, 201, { transaction, database: db.DATABASE_CONFIGURED });
  }

  if (pathname === '/api/transactions/import' && method === 'POST') {
    const payload = await readBody(request);
    const transactions = await submitClaims(user.id, payload?.claims, true);
    return sendJson(response, 201, { transactions });
  }

  if (pathname === '/api/transactions' && method === 'DELETE') {
    if (!user.demo) throw badRequest('Only the demo workspace can be reset.', 403);
    const seed = db.demoClaims(user.id);
    const transactions = await db.editWorkspace(user.id, () => ({
      reset: true, added: seed, budgetPaise: DEFAULT_BUDGET_PAISE, result: seed,
    }));
    return sendJson(response, 200, { transactions, budgetPaise: DEFAULT_BUDGET_PAISE, database: db.DATABASE_CONFIGURED });
  }

  return sendJson(response, 404, { error: 'Not found' });
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/api/demo/scenarios') {
      return sendJson(response, 200, { scenarios: evaluateScenarios() });
    }
    if (request.method === 'GET' && url.pathname === '/api/audit/rules') {
      return sendJson(response, 200, { rules: RULES, categoryLimits: CATEGORY_LIMITS });
    }
    if (url.pathname.startsWith('/api/')) {
      if (request.method !== 'GET' && request.headers['sec-fetch-site'] === 'cross-site') {
        throw badRequest('This request must come from ZERO LEAK.', 403);
      }
      await ensureDatabaseReady();
      return await handleApi(request, response, url.pathname);
    }
    if (request.method !== 'GET') return sendJson(response, 405, { error: 'Method not allowed' });
    return serveStatic(request, response, url.pathname);
  } catch (error) {
    return sendJson(response, error.status || 500, { error: error.status ? error.message : 'The server could not complete this request.' });
  }
});

if (require.main === module) ensureDatabaseReady().then(() => server.listen(PORT, () => console.log(
  'ZERO LEAK running at http://localhost:' + PORT + (db.DATABASE_CONFIGURED ? ' · PostgreSQL connected' : ' · local JSON storage')
))).catch(() => {
  console.error('Database initialization failed. Check the configured database.');
  process.exitCode = 1;
});

module.exports = (request, response) => server.emit('request', request, response);
