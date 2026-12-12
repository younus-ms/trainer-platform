'use strict';
const { db, tx } = require('./db');

const TZ = process.env.TZ_NAME || 'Africa/Cairo';
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function nowLocal() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false })
    .formatToParts(new Date()).reduce((a, x) => (a[x.type] = x.value, a), {});
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}
function addDays(day, n) { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function weekdayOf(day) { return new Date(day + 'T12:00:00Z').getUTCDay(); }
function validDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T12:00:00Z')); }
function str(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }
function int(v, d, lo, hi) { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; }

function specialtiesOf(ids) {
  if (!ids.length) return {};
  const rows = db.prepare(`SELECT ts.trainer_id, s.id, s.slug, s.name_ar FROM trainer_specialties ts JOIN specialties s ON s.id=ts.specialty_id
    WHERE ts.trainer_id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  const m = {};
  for (const r of rows) (m[r.trainer_id] ||= []).push({ id: r.id, slug: r.slug, name: r.name_ar });
  return m;
}
function shapeTrainer(r, specs) {
  return {
    id: r.id, name: r.name, headline: r.headline, city: r.city, languages: r.languages, hourly_rate: r.hourly_rate,
    years_exp: r.years_exp, rating: r.rating_count ? Math.round(r.rating_sum / r.rating_count * 10) / 10 : null,
    rating_count: r.rating_count, hours_taught: r.hours_taught, skills: r.skills ? r.skills.split(',').map(s => s.trim()).filter(Boolean) : [],
    specialties: specs[r.id] || []
  };
}

// البحث: ترقيم بالصفحات ومؤشرات، يتحمل أعداد كبيرة من المدربين
function searchTrainers(q) {
  const page = int(q.page, 1, 1, 100000), size = int(q.page_size, 12, 1, 50);
  const where = ['t.active=1'], args = [];
  if (q.specialty) {
    where.push('EXISTS(SELECT 1 FROM trainer_specialties ts JOIN specialties s ON s.id=ts.specialty_id WHERE ts.trainer_id=t.user_id AND s.slug=?)');
    args.push(str(q.specialty, 40));
  }
  if (q.q) {
    const like = '%' + str(q.q, 60).replace(/[%_]/g, '') + '%';
    where.push('(u.name LIKE ? OR t.headline LIKE ? OR t.skills LIKE ? OR t.bio LIKE ?)'); args.push(like, like, like, like);
  }
  if (q.max_price) { where.push('t.hourly_rate<=?'); args.push(int(q.max_price, 100000, 0, 1e7)); }
  if (q.min_rating) { where.push('t.rating_count>0 AND (t.rating_sum*1.0/t.rating_count)>=?'); args.push(Number(q.min_rating) || 0); }
  const order = {
    rating: '(t.rating_sum+4.0*3)/(t.rating_count+3) DESC, t.rating_count DESC',
    price_asc: 't.hourly_rate ASC', price_desc: 't.hourly_rate DESC', popular: 't.hours_taught DESC'
  }[q.sort] || '(t.rating_sum+4.0*3)/(t.rating_count+3) DESC, t.rating_count DESC';
  const from = 'FROM trainers t JOIN users u ON u.id=t.user_id WHERE ' + where.join(' AND ');
  const total = db.prepare('SELECT count(*) c ' + from.replace('JOIN users u ON u.id=t.user_id', 'JOIN users u ON u.id=t.user_id')).get(...args).c;
  const rows = db.prepare(`SELECT t.*, t.user_id id, u.name ${from} ORDER BY ${order}, t.user_id LIMIT ? OFFSET ?`).all(...args, size, (page - 1) * size);
  const specs = specialtiesOf(rows.map(r => r.id));
  return { total, page, page_size: size, pages: Math.ceil(total / size), trainers: rows.map(r => shapeTrainer(r, specs)) };
}

function getTrainer(id) {
  const r = db.prepare('SELECT t.*, t.user_id id, u.name FROM trainers t JOIN users u ON u.id=t.user_id WHERE t.user_id=? AND t.active=1').get(id);
  if (!r) throw new HttpError(404, 'المدرب غير موجود');
  const out = shapeTrainer(r, specialtiesOf([r.id]));
  out.bio = r.bio;
  out.reviews = db.prepare(`SELECT v.rating, v.comment, v.created_at, u.name trainee FROM reviews v JOIN users u ON u.id=v.trainee_id
    WHERE v.trainer_id=? ORDER BY v.id DESC LIMIT 20`).all(id);
  return out;
}

function freeSlots(trainerId, from, days) {
  const now = nowLocal();
  from = validDay(from) ? from : now.day;
  days = int(days, 7, 1, 28);
  const end = addDays(from, days - 1);
  const av = db.prepare('SELECT weekday,start_hour,end_hour FROM availability WHERE trainer_id=?').all(trainerId);
  const taken = new Set(db.prepare(`SELECT day||'#'||hour k FROM bookings WHERE trainer_id=? AND status<>'cancelled' AND day BETWEEN ? AND ?`)
    .all(trainerId, from, end).map(r => r.k));
  const out = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(from, i), wd = weekdayOf(day), hours = [];
    for (const a of av) if (a.weekday === wd)
      for (let h = a.start_hour; h < a.end_hour; h++) {
        if (day < now.day || (day === now.day && h <= now.hour)) continue;
        if (!taken.has(day + '#' + h) && !hours.includes(h)) hours.push(h);
      }
    hours.sort((a, b) => a - b);
    out.push({ day, weekday: wd, hours });
  }
  return out;
}

function createBooking(user, body) {
  if (user.role !== 'trainee') throw new HttpError(403, 'الحجز متاح للمتدربين فقط');
  const trainerId = int(body.trainer_id, 0, 0, 1e12), day = str(body.day, 10), hour = int(body.hour, -1, -1, 23);
  if (!validDay(day) || hour < 0) throw new HttpError(400, 'تاريخ أو ساعة غير صحيحة');
  return tx(() => {
    const t = db.prepare('SELECT hourly_rate, active FROM trainers WHERE user_id=?').get(trainerId);
    if (!t || !t.active) throw new HttpError(404, 'المدرب غير موجود');
    if (trainerId === user.id) throw new HttpError(400, 'لا يمكن حجز نفسك');
    const now = nowLocal();
    if (day < now.day || (day === now.day && hour <= now.hour)) throw new HttpError(400, 'هذا الموعد انتهى');
    if (day > addDays(now.day, 90)) throw new HttpError(400, 'الحجز متاح حتى 90 يوم قدام');
    const wd = weekdayOf(day);
    const ok = db.prepare('SELECT 1 FROM availability WHERE trainer_id=? AND weekday=? AND start_hour<=? AND end_hour>?').get(trainerId, wd, hour, hour);
    if (!ok) throw new HttpError(400, 'المدرب غير متاح في هذا الموعد');
    const busy = db.prepare(`SELECT 1 FROM bookings WHERE trainee_id=? AND day=? AND hour=? AND status<>'cancelled'`).get(user.id, day, hour);
    if (busy) throw new HttpError(409, 'عندك حجز تاني في نفس الساعة');
    try {
      const r = db.prepare('INSERT INTO bookings(trainer_id,trainee_id,day,hour,price,topic) VALUES(?,?,?,?,?,?)')
        .run(trainerId, user.id, day, hour, t.hourly_rate, str(body.topic, 200));
      return { id: Number(r.lastInsertRowid), trainer_id: trainerId, day, hour, price: t.hourly_rate, status: 'booked' };
    } catch (e) {
      if (/UNIQUE/i.test(e.message)) throw new HttpError(409, 'تم حجز هذه الساعة قبل قليل');
      throw e;
    }
  });
}

function myBookings(user) {
  if (user.role === 'trainee')
    return db.prepare(`SELECT b.id,b.day,b.hour,b.price,b.status,b.topic,b.trainer_id,u.name trainer_name,
      (SELECT rating FROM reviews v WHERE v.booking_id=b.id) rating FROM bookings b JOIN users u ON u.id=b.trainer_id
      WHERE b.trainee_id=? ORDER BY b.day DESC,b.hour DESC LIMIT 200`).all(user.id);
  if (user.role === 'trainer')
    return db.prepare(`SELECT b.id,b.day,b.hour,b.price,b.status,b.topic,b.trainee_id,u.name trainee_name
      FROM bookings b JOIN users u ON u.id=b.trainee_id WHERE b.trainer_id=? ORDER BY b.day DESC,b.hour DESC LIMIT 200`).all(user.id);
  return [];
}

function cancelBooking(user, id) {
  return tx(() => {
    const b = db.prepare('SELECT * FROM bookings WHERE id=?').get(id);
    if (!b || (b.trainee_id !== user.id && b.trainer_id !== user.id && user.role !== 'admin')) throw new HttpError(404, 'الحجز غير موجود');
    if (b.status !== 'booked') throw new HttpError(409, 'لا يمكن إلغاء هذا الحجز');
    db.prepare(`UPDATE bookings SET status='cancelled' WHERE id=?`).run(id);
    return { id, status: 'cancelled' };
  });
}
function completeBooking(user, id) {
  return tx(() => {
    const b = db.prepare('SELECT * FROM bookings WHERE id=?').get(id);
    if (!b || b.trainer_id !== user.id) throw new HttpError(404, 'الحجز غير موجود');
    if (b.status !== 'booked') throw new HttpError(409, 'حالة الحجز لا تسمح');
    const now = nowLocal();
    if (b.day > now.day || (b.day === now.day && b.hour > now.hour)) throw new HttpError(400, 'الجلسة لسه ما بدأتش');
    db.prepare(`UPDATE bookings SET status='completed' WHERE id=?`).run(id);
    db.prepare('UPDATE trainers SET hours_taught=hours_taught+1 WHERE user_id=?').run(b.trainer_id);
    return { id, status: 'completed' };
  });
}
function addReview(user, id, body) {
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'التقييم من 1 إلى 5');
  return tx(() => {
    const b = db.prepare('SELECT * FROM bookings WHERE id=? AND trainee_id=?').get(id, user.id);
    if (!b) throw new HttpError(404, 'الحجز غير موجود');
    if (b.status !== 'completed') throw new HttpError(400, 'التقييم بعد اكتمال الجلسة فقط');
    try {
      db.prepare('INSERT INTO reviews(booking_id,trainer_id,trainee_id,rating,comment) VALUES(?,?,?,?,?)').run(id, b.trainer_id, user.id, rating, str(body.comment, 500));
    } catch (e) { if (/UNIQUE/i.test(e.message)) throw new HttpError(409, 'قيّمت هذه الجلسة من قبل'); throw e; }
    db.prepare('UPDATE trainers SET rating_sum=rating_sum+?, rating_count=rating_count+1 WHERE user_id=?').run(rating, b.trainer_id);
    return { ok: true };
  });
}

function ensureTrainer(user) { if (user.role !== 'trainer') throw new HttpError(403, 'للمدربين فقط'); }
function getMyTrainer(user) {
  ensureTrainer(user);
  const t = getTrainerAny(user.id);
  t.availability = db.prepare('SELECT weekday,start_hour,end_hour FROM availability WHERE trainer_id=? ORDER BY weekday,start_hour').all(user.id);
  return t;
}
function getTrainerAny(id) {
  const r = db.prepare('SELECT t.*, t.user_id id, u.name FROM trainers t JOIN users u ON u.id=t.user_id WHERE t.user_id=?').get(id);
  if (!r) throw new HttpError(404, 'غير موجود');
  const o = shapeTrainer(r, specialtiesOf([id])); o.bio = r.bio; o.active = !!r.active; return o;
}
function updateMyTrainer(user, b) {
  ensureTrainer(user);
  return tx(() => {
    const rate = int(b.hourly_rate, 0, 0, 100000);
    if (rate < 1) throw new HttpError(400, 'سعر الساعة غير صحيح');
    db.prepare(`UPDATE trainers SET headline=?,bio=?,skills=?,city=?,languages=?,hourly_rate=?,years_exp=? WHERE user_id=?`)
      .run(str(b.headline, 120), str(b.bio, 2000), str(b.skills, 300), str(b.city, 60), str(b.languages, 60) || 'ar', rate, int(b.years_exp, 0, 0, 60), user.id);
    if (b.name) db.prepare('UPDATE users SET name=? WHERE id=?').run(str(b.name, 80), user.id);
    if (Array.isArray(b.specialties)) {
      const valid = db.prepare('SELECT id FROM specialties').all().map(r => r.id);
      const ids = [...new Set(b.specialties.map(Number))].filter(x => valid.includes(x)).slice(0, 5);
      if (!ids.length) throw new HttpError(400, 'اختر تخصصا واحدا على الأقل');
      db.prepare('DELETE FROM trainer_specialties WHERE trainer_id=?').run(user.id);
      for (const id of ids) db.prepare('INSERT INTO trainer_specialties VALUES(?,?)').run(user.id, id);
    }
    return getTrainerAny(user.id);
  });
}
function setAvailability(user, list) {
  ensureTrainer(user);
  if (!Array.isArray(list) || list.length > 60) throw new HttpError(400, 'بيانات غير صحيحة');
  return tx(() => {
    db.prepare('DELETE FROM availability WHERE trainer_id=?').run(user.id);
    for (const a of list) {
      const wd = int(a.weekday, -1, -1, 6), s = int(a.start_hour, -1, -1, 23), e = int(a.end_hour, -1, 0, 24);
      if (wd < 0 || s < 0 || e <= s) throw new HttpError(400, 'فترة غير صحيحة');
      db.prepare('INSERT INTO availability(trainer_id,weekday,start_hour,end_hour) VALUES(?,?,?,?)').run(user.id, wd, s, e);
    }
    return { ok: true, count: list.length };
  });
}

function adminStats() {
  const one = (sql) => db.prepare(sql).get();
  return {
    users: one('SELECT count(*) c FROM users').c, trainers: one('SELECT count(*) c FROM trainers').c,
    trainees: one(`SELECT count(*) c FROM users WHERE role='trainee'`).c,
    bookings: one(`SELECT count(*) c FROM bookings WHERE status<>'cancelled'`).c,
    revenue: one(`SELECT coalesce(sum(price),0) c FROM bookings WHERE status='completed'`).c,
    reviews: one('SELECT count(*) c FROM reviews').c,
    by_specialty: db.prepare(`SELECT s.name_ar name, count(ts.trainer_id) trainers FROM specialties s LEFT JOIN trainer_specialties ts ON ts.specialty_id=s.id GROUP BY s.id ORDER BY s.id`).all()
  };
}
function adminTrainers(q) {
  const page = int(q.page, 1, 1, 1e6), size = 20;
  const rows = db.prepare(`SELECT t.user_id id,u.name,u.email,t.hourly_rate,t.active,t.rating_count FROM trainers t JOIN users u ON u.id=t.user_id
    ORDER BY t.user_id LIMIT ? OFFSET ?`).all(size, (page - 1) * size);
  return { page, trainers: rows };
}
function adminToggle(id, active) {
  const r = db.prepare('UPDATE trainers SET active=? WHERE user_id=?').run(active ? 1 : 0, id);
  if (!r.changes) throw new HttpError(404, 'غير موجود');
  return { id, active: !!active };
}
module.exports = { HttpError, nowLocal, addDays, weekdayOf, searchTrainers, getTrainer, freeSlots, createBooking, myBookings, cancelBooking,
  completeBooking, addReview, getMyTrainer, updateMyTrainer, setAvailability, adminStats, adminTrainers, adminToggle, specialtiesOf, shapeTrainer, str, int };
