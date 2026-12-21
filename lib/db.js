const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { DEFAULT_BUDGET_PAISE } = require('./audit');
const { categorySettings } = require('./categories');
const DATA_DIR = process.env.ZERO_LEAK_DATA_DIR || path.join(__dirname, '..', 'data');
const LOCAL_FILE = path.join(DATA_DIR, 'transactions.json');
const DATABASE_CONFIGURED = Boolean(process.env.DATABASE_URL);
let pool;

const SEED_TRANSACTIONS = [
  { id:'ZL-1042', date:'2026-12-05', merchant:'Metro Rail', category:'Travel', reference:'6205103312', amountPaise:42000, receiptDate:'2026-12-05', receiptAmountPaise:42000, status:'approved', auditReasons:[], riskScore:0, createdAt:'2026-12-05T08:42:00.000Z' },
  { id:'ZL-1041', date:'2026-12-04', merchant:'Notion Labs', category:'Software', reference:'N-884021', amountPaise:149900, receiptDate:'2026-12-04', receiptAmountPaise:149900, status:'approved', auditReasons:[], riskScore:0, createdAt:'2026-12-04T13:10:00.000Z' },
  { id:'ZL-1040', date:'2026-12-04', merchant:'Green Bowl', category:'Meals', reference:'UPI-771930', amountPaise:86000, receiptDate:'2026-12-04', receiptAmountPaise:86000, status:'approved', auditReasons:[], riskScore:0, createdAt:'2026-12-04T12:05:00.000Z' },
  { id:'ZL-1039', date:'2026-12-03', merchant:'Cloud Nine Cabs', category:'Travel', reference:'6205103312', amountPaise:78000, receiptDate:'2026-12-02', receiptAmountPaise:78000, status:'disputed', auditReasons:['Duplicate payment reference already used by Metro Rail','Receipt date does not match claim date'], riskScore:70, createdAt:'2026-12-03T18:24:00.000Z' },
  { id:'ZL-1038', date:'2026-12-03', merchant:'Paper & Co.', category:'Supplies', reference:'P-912220', amountPaise:32800, receiptDate:'2026-12-03', receiptAmountPaise:35000, status:'disputed', auditReasons:['Receipt amount does not match claim total'], riskScore:24, createdAt:'2026-12-03T10:18:00.000Z' },
  { id:'ZL-1037', date:'2026-12-02', merchant:'Mango Tree', category:'Meals', reference:'UPI-660912', amountPaise:220000, receiptDate:'2026-12-02', receiptAmountPaise:220000, status:'approved', auditReasons:[], riskScore:0, createdAt:'2026-12-02T16:10:00.000Z' },
];

const USER_COLUMNS = 'id, email, name, salt, password_hash AS "passwordHash", budget_paise AS "budgetPaise", category_settings AS "categorySettings"';
const CLAIM_COLUMNS = 'id, claim_date::text AS date, merchant, category, reference, amount_paise, receipt_date::text, receipt_amount_paise, status, audit_reasons, risk_score, created_at, note';
const DEMO_ID = 'user_demo_aisha';
const localSessions = new Map();

function passwordHash(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function newUser(email, name, password, budgetPaise, id = crypto.randomUUID()) {
  const salt = crypto.randomBytes(24).toString('hex');
  return { id, email, name, salt, passwordHash: passwordHash(password, salt), budgetPaise };
}


function writeLocal(data) {
  const temporary = LOCAL_FILE + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, LOCAL_FILE);
}

function readLocal() {
  return JSON.parse(fs.readFileSync(LOCAL_FILE, 'utf8'));
}

function normalizeUser(user) {
  if (!user) return null;
  const guest = user.id.startsWith('guest_');
  return {
    ...user,
    budgetPaise: Number(user.budgetPaise ?? DEFAULT_BUDGET_PAISE),
    categorySettings: categorySettings(user.categorySettings),
    demo: guest || user.id === DEMO_ID,
    guest,
  };
}

function demoClaims(userId) {
  if (userId === DEMO_ID) return structuredClone(SEED_TRANSACTIONS);
  return SEED_TRANSACTIONS.map((claim) => ({
    ...claim,
    id: 'ZL-' + crypto.createHash('sha256').update(userId + claim.id).digest('hex').slice(0, 16).toUpperCase(),
  }));
}

function toTransaction(row) {
  return {
    id: row.id, date: row.date, merchant: row.merchant, category: row.category,
    reference: row.reference, amountPaise: Number(row.amount_paise),
    receiptDate: row.receipt_date, receiptAmountPaise: row.receipt_amount_paise == null ? null : Number(row.receipt_amount_paise),
    status: row.status, auditReasons: row.audit_reasons, riskScore: row.risk_score, note: row.note,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function getPool() {
  if (!pool) {
    const { Pool } = require('pg');
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: true } : undefined,
    });
  }
  return pool;
}

async function insertUser(executor, user) {
  const result = await executor.query(
    'INSERT INTO users (id,email,name,salt,password_hash,budget_paise) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (email) DO NOTHING RETURNING id',
    [user.id, user.email, user.name, user.salt, user.passwordHash, user.budgetPaise]
  );
  return result.rowCount === 1;
}

async function insertClaim(executor, userId, claim) {
  await executor.query(
    'INSERT INTO transactions (id,user_id,claim_date,merchant,category,reference,amount_paise,receipt_date,receipt_amount_paise,status,audit_reasons,risk_score,created_at,note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
    [claim.id, userId, claim.date, claim.merchant, claim.category, claim.reference,
      claim.amountPaise, claim.receiptDate, claim.receiptAmountPaise, claim.status,
      JSON.stringify(claim.auditReasons), claim.riskScore, claim.createdAt, claim.note || '']
  );
}

async function init() {
  if (!DATABASE_CONFIGURED) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(LOCAL_FILE)) writeLocal({ users: [], transactions: [] });
    return;
  }

  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(711085)');
    await client.query(schema);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function createUser(email, name, password, budgetPaise) {
  const user = newUser(email, name, password, budgetPaise);
  if (DATABASE_CONFIGURED) {
    return await insertUser(getPool(), user) ? normalizeUser(user) : null;
  }
  const data = readLocal();
  if (data.users.some((existing) => existing.email === email)) return null;
  data.users.push(user);
  writeLocal(data);
  return normalizeUser(user);
}

async function createGuest() {
  const id = 'guest_' + crypto.randomUUID();
  const user = newUser(id + '@example.invalid', 'Demo auditor', crypto.randomBytes(32).toString('hex'), DEFAULT_BUDGET_PAISE, id);
  const transactions = demoClaims(id);
  if (!DATABASE_CONFIGURED) {
    const data = readLocal();
    const expired = new Set(data.users
      .filter((account) => account.id.startsWith('guest_') && account.expiresAt < Date.now())
      .map((account) => account.id));
    data.users = data.users.filter((account) => !expired.has(account.id));
    data.transactions = data.transactions.filter((claim) => !expired.has(claim.userId));
    data.users.push({ ...user, expiresAt: Date.now() + 172800000 });
    data.transactions.unshift(...transactions.map((claim) => ({ ...claim, userId: id })));
    writeLocal(data);
    return normalizeUser(user);
  }

  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("DELETE FROM users WHERE left(id, 6) = 'guest_' AND created_at < NOW() - INTERVAL '2 days'");
    await insertUser(client, user);
    for (const claim of transactions) await insertClaim(client, id, claim);
    await client.query('COMMIT');
    return normalizeUser(user);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function findUserByEmail(email) {
  if (!DATABASE_CONFIGURED) return normalizeUser(readLocal().users.find((user) => user.email === email));
  const result = await getPool().query('SELECT ' + USER_COLUMNS + ' FROM users WHERE email=$1', [email]);
  return normalizeUser(result.rows[0]);
}

async function findUserById(id) {
  if (!DATABASE_CONFIGURED) return normalizeUser(readLocal().users.find((user) => user.id === id));
  const result = await getPool().query('SELECT ' + USER_COLUMNS + ' FROM users WHERE id=$1', [id]);
  return normalizeUser(result.rows[0]);
}

function ownedBy(claim, userId) {
  return (claim.userId || DEMO_ID) === userId;
}

async function listTransactions(userId, executor) {
  if (!DATABASE_CONFIGURED) {
    return readLocal().transactions.filter((claim) => ownedBy(claim, userId))
      .map(({ userId: owner, ...claim }) => claim);
  }
  const result = await (executor || getPool()).query(
    'SELECT ' + CLAIM_COLUMNS + ' FROM transactions WHERE user_id=$1 ORDER BY created_at DESC, id DESC',
    [userId]
  );
  return result.rows.map(toTransaction);
}

// The callback reads the latest approved ledger before proposing any changes.
async function editWorkspace(userId, edit) {
  if (!DATABASE_CONFIGURED) {
    const data = readLocal();
    const user = data.users.find((candidate) => candidate.id === userId);
    const existing = data.transactions.filter((claim) => ownedBy(claim, userId));
    const change = edit(normalizeUser(user), existing);
    if (change.budgetPaise != null) user.budgetPaise = change.budgetPaise;
    if (change.categorySettings != null) user.categorySettings = change.categorySettings;
    if (change.reset) data.transactions = data.transactions.filter((claim) => !ownedBy(claim, userId));
    data.transactions.unshift(...(change.added || []).map((claim) => ({ ...claim, userId })));
    writeLocal(data);
    return change.result;
  }

  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await client.query('SELECT ' + USER_COLUMNS + ' FROM users WHERE id=$1 FOR UPDATE', [userId]);
    const change = edit(normalizeUser(result.rows[0]), await listTransactions(userId, client));
    if (change.budgetPaise != null) {
      await client.query('UPDATE users SET budget_paise=$1 WHERE id=$2', [change.budgetPaise, userId]);
    }
    if (change.categorySettings != null) {
      await client.query('UPDATE users SET category_settings=$1 WHERE id=$2', [JSON.stringify(change.categorySettings), userId]);
    }
    if (change.reset) await client.query('DELETE FROM transactions WHERE user_id=$1', [userId]);
    for (const claim of change.added || []) await insertClaim(client, userId, claim);
    await client.query('COMMIT');
    return change.result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function saveSession(hash, userId, expires) {
  if (!DATABASE_CONFIGURED) {
    for (const [key, session] of localSessions) {
      if (session.expires <= Date.now()) localSessions.delete(key);
    }
    localSessions.set(hash, { userId, expires });
    return;
  }
  await getPool().query('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2,$3)', [hash, userId, new Date(expires)]);
}

async function sessionUser(hash) {
  if (!DATABASE_CONFIGURED) {
    const session = localSessions.get(hash);
    return session && session.expires > Date.now() ? findUserById(session.userId) : null;
  }
  const result = await getPool().query(
    'SELECT user_id FROM sessions WHERE token_hash=$1 AND expires_at > NOW()', [hash]
  );
  return result.rows[0] ? findUserById(result.rows[0].user_id) : null;
}

async function deleteSession(hash) {
  if (!DATABASE_CONFIGURED) return localSessions.delete(hash);
  await getPool().query('DELETE FROM sessions WHERE token_hash=$1', [hash]);
}

module.exports = {
  DATABASE_CONFIGURED, init, createUser, findUserByEmail, createGuest, demoClaims,
  listTransactions, editWorkspace, passwordHash, saveSession, sessionUser, deleteSession,
};

// Fixed UTC windows. PostgreSQL serializes concurrent reservations for each key.
const localBuckets = new Map();
async function consume(key, max, seconds) {
  const now = Math.floor(Date.now() / 1000);
  const ends = now - now % seconds + seconds;
  if (!DATABASE_CONFIGURED) {
    for (const [id, bucket] of localBuckets) {
      if (bucket.ends <= now) localBuckets.delete(id);
    }
    const bucket = localBuckets.get(key) || { ends, hits: 0 };
    if (bucket.hits >= max) return ends - now;
    bucket.hits++;
    localBuckets.set(key, bucket);
    return 0;
  }
  const pool = getPool();
  if (Math.random() < 0.02) {
    await pool.query('DELETE FROM request_limits WHERE ends_at <= NOW()');
  }
  const result = await pool.query(`
    INSERT INTO request_limits AS r (bucket, ends_at, hits)
    VALUES ($1, to_timestamp($2), 1)
    ON CONFLICT (bucket) DO UPDATE SET
      hits = CASE WHEN r.ends_at < EXCLUDED.ends_at THEN 1 ELSE r.hits + 1 END,
      ends_at = EXCLUDED.ends_at
    WHERE r.ends_at < EXCLUDED.ends_at OR (r.ends_at = EXCLUDED.ends_at AND r.hits < $3)
    RETURNING hits`, [key, ends, max]);
  return result.rowCount ? 0 : ends - now;
}
module.exports.consume = consume;
