'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('./db');
const A = require('./auth');
const S = require('./service');
const AI = require('./ai');
const llm = require('./llm');

const PUB = path.join(__dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > 100000) { reject(new S.HttpError(413, 'الطلب كبير')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (_) { reject(new S.HttpError(400, 'JSON غير صحيح')); } });
    req.on('error', reject);
  });
}
function send(res, status, obj, headers = {}) {
  const b = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(b);
}
function need(user, ...roles) {
  if (!user) throw new S.HttpError(401, 'سجل دخولك أولا');
  if (roles.length && !roles.includes(user.role)) throw new S.HttpError(403, 'غير مسموح');
  return user;
}
function cookie(token, maxAge) {
  return `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

route('GET', '/api/health', async () => ({ ok: true }));
route('GET', '/api/specialties', async () => db.prepare('SELECT id,slug,name_ar name,name_en FROM specialties ORDER BY id').all());
route('GET', '/api/ai/status', async () => llm.status());

route('POST', '/api/register', async ({ body, res }) => {
  const name = S.str(body.name, 80), email = S.str(body.email, 254).toLowerCase(), pw = String(body.password || '');
  const role = body.role === 'trainer' ? 'trainer' : 'trainee';
  if (name.length < 2) throw new S.HttpError(400, 'الاسم قصير');
  if (!EMAIL_RE.test(email)) throw new S.HttpError(400, 'البريد غير صحيح');
  if (pw.length < 8 || pw.length > 200) throw new S.HttpError(400, 'كلمة المرور 8 حروف على الأقل');
  let id;
  try {
    id = Number(db.prepare('INSERT INTO users(email,name,pass_hash,role) VALUES(?,?,?,?)').run(email, name, A.hashPassword(pw), role).lastInsertRowid);
  } catch (e) { if (/UNIQUE/i.test(e.message)) throw new S.HttpError(409, 'البريد مسجل من قبل'); throw e; }
  if (role === 'trainer') {
    db.prepare('INSERT INTO trainers(user_id,active) VALUES(?,1)').run(id);
    const first = db.prepare('SELECT id FROM specialties ORDER BY id LIMIT 1').get();
    db.prepare('INSERT INTO trainer_specialties VALUES(?,?)').run(id, first.id);
  }
  const token = A.createSession(id);
  return { status: 201, headers: { 'set-cookie': cookie(token, 7 * 86400) }, body: { id, name, email, role } };
});
route('POST', '/api/login', async ({ body, req }) => {
  const email = S.str(body.email, 254).toLowerCase(), key = req.socket.remoteAddress + '|' + email;
  if (!A.loginAllowed(key)) throw new S.HttpError(429, 'محاولات كتير، جرب بعد شوية');
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!u || !A.verifyPassword(String(body.password || ''), u.pass_hash)) { A.loginFailed(key); throw new S.HttpError(401, 'البريد أو كلمة المرور غلط'); }
  const token = A.createSession(u.id);
  return { headers: { 'set-cookie': cookie(token, 7 * 86400) }, body: { id: u.id, name: u.name, email: u.email, role: u.role } };
});
route('POST', '/api/logout', async ({ token }) => { if (token) A.destroySession(token); return { headers: { 'set-cookie': cookie('', 0) }, body: { ok: true } }; });
route('GET', '/api/me', async ({ user }) => user || null);

route('GET', '/api/trainers', async ({ query }) => S.searchTrainers(query));
route('GET', '/api/trainers/:id', async ({ params }) => S.getTrainer(+params.id));
route('GET', '/api/trainers/:id/slots', async ({ params, query }) => S.freeSlots(+params.id, query.from, query.days));

route('POST', '/api/bookings', async ({ user, body }) => ({ status: 201, body: S.createBooking(need(user), body) }));
route('GET', '/api/me/bookings', async ({ user }) => S.myBookings(need(user)));
route('POST', '/api/bookings/:id/cancel', async ({ user, params }) => S.cancelBooking(need(user), +params.id));
route('POST', '/api/bookings/:id/complete', async ({ user, params }) => S.completeBooking(need(user, 'trainer'), +params.id));
route('POST', '/api/bookings/:id/review', async ({ user, params, body }) => S.addReview(need(user, 'trainee'), +params.id, body));

route('GET', '/api/me/trainer', async ({ user }) => S.getMyTrainer(need(user, 'trainer')));
route('PUT', '/api/me/trainer', async ({ user, body }) => S.updateMyTrainer(need(user, 'trainer'), body));
route('PUT', '/api/me/availability', async ({ user, body }) => S.setAvailability(need(user, 'trainer'), body.slots));

const aiLimit = new Map();
function aiAllowed(key) {
  const now = Date.now(), a = (aiLimit.get(key) || []).filter(t => now - t < 60000);
  if (a.length >= 12) { aiLimit.set(key, a); return false; }
  a.push(now); aiLimit.set(key, a); return true;
}
route('POST', '/api/ai/recommend', async ({ req, user, body }) => {
  if (!aiAllowed('r|' + (user ? user.id : req.socket.remoteAddress))) throw new S.HttpError(429, 'استخدام كتير، استنى دقيقة');
  return AI.recommend(body.text);
});
route('GET', '/api/ai/trainer-insights', async ({ user }) => {
  need(user, 'trainer');
  if (!aiAllowed('i|' + user.id)) throw new S.HttpError(429, 'استخدام كتير، استنى دقيقة');
  return AI.trainerInsights(user.id);
});

route('GET', '/api/admin/stats', async ({ user }) => (need(user, 'admin'), S.adminStats()));
route('GET', '/api/admin/trainers', async ({ user, query }) => (need(user, 'admin'), S.adminTrainers(query)));
route('POST', '/api/admin/trainers/:id/active', async ({ user, params, body }) => (need(user, 'admin'), S.adminToggle(+params.id, !!body.active)));

async function handleApi(req, res, url) {
  const cookies = A.parseCookies(req.headers.cookie), token = cookies.sid;
  const user = A.userFromToken(token);
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = r.re.exec(url.pathname);
    if (!m) continue;
    if (req.method !== 'GET') {
      const o = req.headers.origin;
      if (o && new URL(o).host !== req.headers.host) throw new S.HttpError(403, 'origin غير مسموح');
    }
    const body = req.method === 'GET' ? {} : await readBody(req);
    const out = await r.fn({ req, res, user, token, body, params: m.groups || {}, query: Object.fromEntries(url.searchParams) });
    if (out && out.body !== undefined && (out.status || out.headers)) return send(res, out.status || 200, out.body, out.headers);
    return send(res, 200, out === undefined ? null : out);
  }
  throw new S.HttpError(404, 'غير موجود');
}

function serveStatic(req, res, url) {
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'x-content-type-options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}

function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
      else serveStatic(req, res, url);
    } catch (e) {
      if (e instanceof S.HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      send(res, 500, { error: 'خطأ في الخادم' });
    }
  });
}
module.exports = { createServer };
if (require.main === module) {
  const port = Number(process.env.PORT || 3000), host = process.env.HOST || '127.0.0.1';
  createServer().listen(port, host, () => console.log(`المنصة تعمل على http://${host}:${port}`));
}
