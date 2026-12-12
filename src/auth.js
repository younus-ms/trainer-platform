'use strict';
const crypto = require('node:crypto');
const { db } = require('./db');

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 32);
  return 's1$' + salt.toString('hex') + '$' + h.toString('hex');
}
function verifyPassword(pw, stored) {
  const [v, salt, h] = String(stored).split('$');
  if (v !== 's1') return false;
  const x = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 32);
  return crypto.timingSafeEqual(x, Buffer.from(h, 'hex'));
}
function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)')
    .run(token, userId, Math.floor(Date.now() / 1000) + 7 * 86400);
  return token;
}
function userFromToken(token) {
  if (!token) return null;
  return db.prepare(`SELECT u.id,u.email,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token=? AND s.expires_at>?`).get(token, Math.floor(Date.now() / 1000)) || null;
}
function destroySession(token) { db.prepare('DELETE FROM sessions WHERE token=?').run(token); }
function parseCookies(h) {
  const o = {};
  for (const p of String(h || '').split(';')) {
    const i = p.indexOf('=');
    if (i > 0) { try { o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch (_) {} }
  }
  return o;
}
const attempts = new Map();
function loginAllowed(key) {
  const now = Date.now(); const a = (attempts.get(key) || []).filter(t => now - t < 15 * 60000);
  attempts.set(key, a); return a.length < 10;
}
function loginFailed(key) { const a = attempts.get(key) || []; a.push(Date.now()); attempts.set(key, a); }
module.exports = { hashPassword, verifyPassword, createSession, userFromToken, destroySession, parseCookies, loginAllowed, loginFailed };
