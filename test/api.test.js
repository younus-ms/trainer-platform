'use strict';
const os = require('node:os'), path = require('node:path'), fs = require('node:fs'), http = require('node:http');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-'));
process.env.DATA_DIR = dir;
process.env.LLM_TIMEOUT_MS = '1500';
const test = require('node:test'), assert = require('node:assert/strict');
const { createServer } = require('../src/server');
const { db } = require('../src/db');
const S = require('../src/service');

let base, srv, llmSrv, llmMode = 'good';
const jar = {};
async function call(who, method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: jar[who] || '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  let j = null; try { j = await r.json(); } catch (_) {}
  return { status: r.status, body: j };
}
test.before(async () => {
  llmSrv = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      if (llmMode === 'down') { res.writeHead(500); return res.end('x'); }
      if (req.url.endsWith('/models')) { res.writeHead(200); return res.end('{}'); }
      const msg = JSON.parse(b).messages;
      const user = msg[msg.length - 1].content;
      let content;
      if (llmMode === 'good' && user.startsWith('احتياج')) {
        const ids = [...user.matchAll(/"id":(\d+)/g)].map(m => Number(m[1]));
        content = JSON.stringify({ summary: 'ملخص', picks: [{ id: ids[0], reason: 'سبب أ' }, { id: 999999, reason: 'مدرب وهمي' }] });
      } else if (llmMode === 'halluc') content = JSON.stringify({ summary: 'x', picks: [{ id: 999999, reason: 'وهمي' }] });
      else content = 'خطة: ركز على المساء';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
  });
  await new Promise(r => llmSrv.listen(0, '127.0.0.1', r));
  process.env.LLM_BASE_URL = `http://127.0.0.1:${llmSrv.address().port}/v1`;
  srv = createServer(); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  const { hashPassword } = require('../src/auth');
  db.prepare(`INSERT INTO users(email,name,pass_hash,role) VALUES('admin@t.com','Admin',?,'admin')`).run(hashPassword('adminpass1'));
});
test.after(() => { srv.close(); llmSrv.close(); });

let trainerId, traineeId, otherId;
test('تسجيل مدرب ومتدربين وتسجيل الدخول', async () => {
  let r = await call('tr', 'POST', '/api/register', { name: 'مدرب بايثون', email: 'tr@t.com', password: 'password1', role: 'trainer' });
  assert.equal(r.status, 201); trainerId = r.body.id;
  r = await call('te', 'POST', '/api/register', { name: 'متدرب', email: 'te@t.com', password: 'password1' }); assert.equal(r.status, 201); traineeId = r.body.id;
  r = await call('ot', 'POST', '/api/register', { name: 'متدرب٢', email: 'ot@t.com', password: 'password1' }); otherId = r.body.id;
  assert.equal((await call('x', 'POST', '/api/register', { name: 'xx', email: 'te@t.com', password: 'password1' })).status, 409);
  assert.equal((await call('x', 'POST', '/api/register', { name: 'xx', email: 'bad', password: 'password1' })).status, 400);
  assert.equal((await call('x', 'POST', '/api/register', { name: 'xx', email: 'a@b.cc', password: 'short' })).status, 400);
  assert.equal((await call('x', 'POST', '/api/login', { email: 'te@t.com', password: 'wrong' })).status, 401);
  assert.equal((await call('x', 'POST', '/api/login', { email: 'te@t.com', password: 'password1' })).status, 200);
  assert.equal((await call('x', 'GET', '/api/me')).body.role, 'trainee');
});
test('الصلاحيات حسب الدور', async () => {
  assert.equal((await call('anon', 'GET', '/api/me/bookings')).status, 401);
  assert.equal((await call('te', 'PUT', '/api/me/trainer', { hourly_rate: 100 })).status, 403);
  assert.equal((await call('te', 'GET', '/api/admin/stats')).status, 403);
  assert.equal((await call('tr', 'POST', '/api/bookings', { trainer_id: trainerId, day: '2030-01-01', hour: 10 })).status, 403);
});
test('ملف المدرب والمواعيد', async () => {
  const eng = db.prepare(`SELECT id FROM specialties WHERE slug='technology'`).get().id;
  let r = await call('tr', 'PUT', '/api/me/trainer', { headline: 'مدرب برمجة بايثون', bio: 'خبرة', skills: 'Python, AI', city: 'القاهرة', languages: 'ar', hourly_rate: 400, years_exp: 6, specialties: [eng] });
  assert.equal(r.status, 200); assert.equal(r.body.hourly_rate, 400);
  assert.equal((await call('tr', 'PUT', '/api/me/trainer', { hourly_rate: 0, specialties: [eng] })).status, 400);
  assert.equal((await call('tr', 'PUT', '/api/me/availability', { slots: [{ weekday: 1, start_hour: 10, end_hour: 9 }] })).status, 400);
  const slots = [0, 1, 2, 3, 4, 5, 6].map(weekday => ({ weekday, start_hour: 10, end_hour: 14 }));
  assert.equal((await call('tr', 'PUT', '/api/me/availability', { slots })).status, 200);
});
let slot;
test('الحجز: ساعات فاضية، حجز، ومنع الحجز المزدوج', async () => {
  const r = await call('te', 'GET', `/api/trainers/${trainerId}/slots?days=7`);
  const d = r.body.find(x => x.hours.length); assert.ok(d); slot = { day: d.day, hour: d.hours[d.hours.length - 1] };
  const b = await call('te', 'POST', '/api/bookings', { trainer_id: trainerId, ...slot, topic: 'بايثون' });
  assert.equal(b.status, 201); assert.equal(b.body.price, 400);
  assert.equal((await call('ot', 'POST', '/api/bookings', { trainer_id: trainerId, ...slot })).status, 409, 'نفس الساعة لمتدرب تاني');
  const after = await call('te', 'GET', `/api/trainers/${trainerId}/slots?from=${slot.day}&days=1`);
  assert.ok(!after.body[0].hours.includes(slot.hour));
  assert.equal((await call('te', 'POST', '/api/bookings', { trainer_id: trainerId, day: slot.day, hour: 3 })).status, 400, 'خارج المواعيد');
  assert.equal((await call('te', 'POST', '/api/bookings', { trainer_id: trainerId, day: '2020-01-01', hour: 10 })).status, 400, 'ماضي');
  assert.equal((await call('te', 'POST', '/api/bookings', { trainer_id: trainerId, day: 'x', hour: 10 })).status, 400);
});
test('حجز متزامن لنفس الساعة ينجح مرة واحدة', async () => {
  const d = (await call('te', 'GET', `/api/trainers/${trainerId}/slots?days=7`)).body.find(x => x.hours.length);
  const hour = d.hours[0];
  const reg = await Promise.all([1, 2, 3, 4, 5, 6].map(async i => { await call('c' + i, 'POST', '/api/register', { name: 'concurrent' + i, email: `c${i}@t.com`, password: 'password1' }); return i; }));
  const res = await Promise.all(reg.map(i => call('c' + i, 'POST', '/api/bookings', { trainer_id: trainerId, day: d.day, hour })));
  assert.equal(res.filter(x => x.status === 201).length, 1);
  assert.equal(res.filter(x => x.status === 409).length, 5);
});
test('الإلغاء والخصوصية بين المستخدمين', async () => {
  const mine = (await call('te', 'GET', '/api/me/bookings')).body[0];
  assert.equal((await call('ot', 'POST', `/api/bookings/${mine.id}/cancel`)).status, 404);
  assert.equal((await call('ot', 'GET', '/api/me/bookings')).body.length, 0);
  const c = await call('te', 'POST', `/api/bookings/${mine.id}/cancel`); assert.equal(c.status, 200);
  assert.equal((await call('te', 'POST', `/api/bookings/${mine.id}/cancel`)).status, 409);
  assert.equal((await call('ot', 'POST', '/api/bookings', { trainer_id: trainerId, ...slot })).status, 201, 'الساعة رجعت متاحة بعد الإلغاء');
});
test('التقييم بعد اكتمال الجلسة فقط ويحدث متوسط المدرب', async () => {
  const ins = db.prepare(`INSERT INTO bookings(trainer_id,trainee_id,day,hour,price,status) VALUES(?,?,?,?,?,?)`);
  const past = S.addDays(S.nowLocal().day, -3);
  const b1 = Number(ins.run(trainerId, traineeId, past, 11, 400, 'booked').lastInsertRowid);
  assert.equal((await call('te', 'POST', `/api/bookings/${b1}/review`, { rating: 5 })).status, 400, 'لسه ما اكتملتش');
  assert.equal((await call('tr', 'POST', `/api/bookings/${b1}/complete`)).status, 200);
  assert.equal((await call('ot', 'POST', `/api/bookings/${b1}/review`, { rating: 5 })).status, 404, 'متدرب تاني');
  assert.equal((await call('te', 'POST', `/api/bookings/${b1}/review`, { rating: 9 })).status, 400);
  assert.equal((await call('te', 'POST', `/api/bookings/${b1}/review`, { rating: 4, comment: 'ممتاز' })).status, 200);
  assert.equal((await call('te', 'POST', `/api/bookings/${b1}/review`, { rating: 4 })).status, 409, 'تقييم مكرر');
  const t = (await call('anon', 'GET', `/api/trainers/${trainerId}`)).body;
  assert.equal(t.rating, 4); assert.equal(t.rating_count, 1); assert.equal(t.reviews[0].comment, 'ممتاز'); assert.equal(t.hours_taught, 1);
});
test('البحث والترقيم والفلاتر', async () => {
  for (let i = 0; i < 30; i++) {
    const id = Number(db.prepare(`INSERT INTO users(email,name,pass_hash,role) VALUES(?,?,'x','trainer')`).run(`bulk${i}@t.com`, 'مدرب ' + i).lastInsertRowid);
    db.prepare(`INSERT INTO trainers(user_id,headline,skills,hourly_rate) VALUES(?,?,?,?)`).run(id, i % 2 ? 'مدرب إدارة مشاريع' : 'مدرب فوتوشوب', 'x', 100 + i * 10);
    db.prepare(`INSERT INTO trainer_specialties VALUES(?,?)`).run(id, i % 2 ? 1 : 8);
  }
  let r = (await call('anon', 'GET', '/api/trainers?page_size=10&page=2')).body;
  assert.equal(r.page, 2); assert.equal(r.trainers.length, 10); assert.equal(r.total, 31);
  r = (await call('anon', 'GET', '/api/trainers?specialty=design&page_size=50')).body; assert.equal(r.total, 15);
  r = (await call('anon', 'GET', '/api/trainers?max_price=150&page_size=50')).body; assert.ok(r.trainers.every(t => t.hourly_rate <= 150));
  r = (await call('anon', 'GET', "/api/trainers?q=' OR 1=1 --")).body; assert.equal(r.total, 0);
  assert.equal((await call('anon', 'GET', '/api/trainers/99999')).status, 404);
});
test('ترشيح LLM: صالح، مدرب وهمي مرفوض، والعودة للقواعد', async () => {
  llmMode = 'good';
  let r = (await call('te', 'POST', '/api/ai/recommend', { text: 'عايز اتعلم بايثون وذكاء اصطناعي' })).body;
  assert.equal(r.source, 'llm'); assert.equal(r.picks.length, 1, 'المدرب الوهمي اتشال'); assert.equal(r.picks[0].reason, 'سبب أ');
  assert.equal(r.picks[0].trainer.id, trainerId);
  llmMode = 'halluc';
  r = (await call('te', 'POST', '/api/ai/recommend', { text: 'عايز اتعلم بايثون' })).body; assert.equal(r.source, 'rules'); assert.ok(r.picks.length >= 1);
  llmMode = 'down';
  r = (await call('te', 'POST', '/api/ai/recommend', { text: 'عايز اتعلم بايثون' })).body; assert.equal(r.source, 'rules'); assert.equal(r.picks[0].trainer.id, trainerId);
  assert.equal((await call('te', 'POST', '/api/ai/recommend', { text: 'a' })).status, 400);
});
test('مساعد المدرب: أرقام وتوصيات', async () => {
  llmMode = 'good';
  const r = await call('tr', 'GET', '/api/ai/trainer-insights');
  assert.equal(r.status, 200); assert.equal(r.body.source, 'llm'); assert.ok(r.body.plan.includes('خطة'));
  assert.equal(r.body.stats.rate, 400); assert.ok(r.body.stats.offered_hours_per_week === 28); assert.ok(r.body.tips.length >= 1);
  llmMode = 'down';
  const r2 = await call('tr', 'GET', '/api/ai/trainer-insights'); assert.equal(r2.body.source, 'rules'); assert.equal(r2.body.plan, null);
  assert.equal((await call('te', 'GET', '/api/ai/trainer-insights')).status, 403);
});
test('لوحة الإدارة وإيقاف مدرب', async () => {
  await call('ad', 'POST', '/api/login', { email: 'admin@t.com', password: 'adminpass1' });
  const s = (await call('ad', 'GET', '/api/admin/stats')).body; assert.ok(s.trainers >= 31);
  assert.equal((await call('ad', 'POST', `/api/admin/trainers/${trainerId}/active`, { active: false })).status, 200);
  assert.equal((await call('anon', 'GET', `/api/trainers/${trainerId}`)).status, 404);
  assert.equal((await call('te', 'POST', '/api/bookings', { trainer_id: trainerId, ...slot })).status, 404);
});
test('الملفات الثابتة وحماية المسارات', async () => {
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/app.js')).status, 200);
  assert.equal((await fetch(base + '/..%2fsrc%2fdb.js')).status, 404);
  assert.equal((await fetch(base + '/%2e%2e/package.json')).status, 404);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil.example' }, body: '{}' });
  assert.equal(r.status, 403);
});
