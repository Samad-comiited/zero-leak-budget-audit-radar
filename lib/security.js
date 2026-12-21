const { createHash } = require('node:crypto');
const { isIP } = require('node:net');
const db = require('./db');

function clientAddress(request) {
  const ip = process.env.VERCEL === '1'
    ? String(request.headers['x-vercel-forwarded-for'] || '').split(',')[0].trim()
    : request.socket.remoteAddress;
  return isIP(ip || '') ? ip : 'unknown';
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

module.exports = { clientAddress, limit, reserveAi, protect };
