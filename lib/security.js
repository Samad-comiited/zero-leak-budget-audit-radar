const { createHash } = require('node:crypto');
const { isIP } = require('node:net');
const db = require('./db');

function clientAddress(request) {
  const ip = process.env.VERCEL === '1'
    ? String(request.headers['x-vercel-forwarded-for'] || '').trim()
    : request.socket.remoteAddress;
  if (!ip || ip.includes('%') || !isIP(ip)) return 'unknown';
  return isIP(ip) === 6 ? new URL('http://[' + ip + ']').hostname : ip;
}

const reserved = new Set(['__proto__', 'constructor', 'prototype']);
function reservedKey(key) {
  return reserved.has(key.normalize('NFKC').toLowerCase());
}

// The API accepts one object, optionally containing an array of claim objects.
function parsePayload(text) {
  const value = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected object');
  const pending = [[value, 0]];
  let fields = 0;
  while (pending.length) {
    const [item, depth] = pending.pop();
    if (depth > 4) throw new Error('Too deeply nested');
    for (const key of Object.keys(item)) {
      if (++fields > 5000 || key.length > 80 || reservedKey(key)) throw new Error('Invalid field');
      if (item[key] && typeof item[key] === 'object') pending.push([item[key], depth + 1]);
    }
  }
  return value;
}

function validEmail(email) {
  if (!email || email.length > 254 || /[\s\p{Cc}\p{Cf}]/u.test(email)) return false;
  const parts = email.split('@');
  if (parts.length !== 2 || !parts[0] || parts[0].length > 64) return false;
  const labels = parts[1].split('.');
  return labels.length > 1 && labels.every(label => label.length > 0 && label.length <= 63);
}

async function limit(scope, identity, max, seconds) {
  const key = createHash('sha256').update(scope + ':' + identity).digest('hex');
  const retry = await db.consume(key, max, seconds);
  if (retry) throw Object.assign(new Error('Request limit reached. Try again later.'), {
    status: 429, retryAfter: retry,
  });
}

async function reserveAi(userId) {
  await limit('ai-user', userId, 20, 86400);
  await limit('ai-global', 'all', 300, 86400);
}

function protect(response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "worker-src 'self' blob:", "connect-src 'self' blob: data:",
    "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
  ].join('; '));
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Permissions-Policy', 'microphone=(), geolocation=(), camera=(self)');
}

module.exports = { clientAddress, limit, reserveAi, protect, reservedKey, parsePayload, validEmail };
