'use strict';
// node src/seed.js [--trainers 60] [--trainees 120] [--bookings 1500] [--force]
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, tx, DATA_DIR } = require('./db');
const A = require('./auth');
const S = require('./service');

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? Number(process.argv[i + 1]) : d; };
const NT = arg('trainers', 60), NE = arg('trainees', 120), NB = arg('bookings', 1500);
if (db.prepare('SELECT count(*) c FROM users').get().c > 0 && !process.argv.includes('--force')) {
  console.log('قاعدة البيانات فيها بيانات بالفعل. استخدم --force للإضافة.'); process.exit(0);
}
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = a => a[Math.floor(rnd() * a.length)];

const first = ['أحمد', 'محمد', 'محمود', 'مصطفى', 'عمر', 'يوسف', 'خالد', 'علي', 'حسن', 'كريم', 'طارق', 'سارة', 'منى', 'هدى', 'ياسمين', 'نهى', 'ريم', 'دعاء', 'آية', 'هالة'];
const last = ['السيد', 'عبدالله', 'حسين', 'إبراهيم', 'فتحي', 'سالم', 'نصر', 'منصور', 'الشافعي', 'عثمان', 'رزق', 'جمال', 'عادل', 'صبري'];
const cities = ['القاهرة', 'الجيزة', 'الإسكندرية', 'المنصورة', 'أسيوط', 'عن بعد'];
const topics = {
  management: [['مدرب إدارة مشاريع PMP', 'إدارة مشاريع, PMP, Agile, تخطيط'], ['مدرب قيادة وإدارة فرق', 'قيادة, إدارة فريق, موارد بشرية'], ['مستشار استراتيجية أعمال', 'استراتيجية, تخطيط, OKR']],
  engineering: [['مهندس مدني ومدرب AutoCAD', 'AutoCAD, هندسة مدنية, Revit'], ['مدرب هندسة كهرباء', 'كهرباء, PLC, تصميم'], ['مدرب هندسة ميكانيكا', 'ميكانيكا, SolidWorks, صيانة']],
  technology: [['مدرب برمجة بايثون', 'Python, برمجة, تحليل بيانات'], ['مدرب ذكاء اصطناعي', 'ذكاء اصطناعي, Machine Learning, LLM'], ['مدرب أمن سيبراني', 'أمن سيبراني, اختراق أخلاقي, شبكات'], ['مدرب تطوير الويب', 'JavaScript, React, Node.js']],
  marketing: [['مدرب تسويق رقمي', 'تسويق, سوشيال ميديا, إعلانات'], ['مدرب مبيعات وتفاوض', 'مبيعات, تفاوض, إغلاق صفقات']],
  finance: [['مدرب محاسبة مالية', 'محاسبة, ميزانيات, ضرائب'], ['مدرب تحليل مالي واستثمار', 'تحليل مالي, استثمار, تمويل']],
  languages: [['مدرب لغة إنجليزية IELTS', 'انجليزي, IELTS, محادثة'], ['مدرب لغة ألمانية', 'ألماني, A1, A2']],
  softskills: [['مدرب مهارات العرض والتقديم', 'عرض تقديمي, تواصل, ثقة'], ['مدرب مقابلات العمل وتطوير المسار', 'مقابلات, سيرة ذاتية, تنظيم وقت']],
  design: [['مصمم جرافيك ومدرب فوتوشوب', 'فوتوشوب, تصميم جرافيك, هوية'], ['مدرب تصميم UI/UX', 'UI, UX, Figma']]
};
const comments = ['شرح ممتاز ومنظم', 'استفدت جدا من الجلسة', 'مدرب محترف وملتزم بالمواعيد', 'محتوى عملي ومفيد', 'الجلسة كانت أقل من توقعي', 'أسلوب بسيط وواضح', ''];

const password = process.env.DEMO_PASSWORD || crypto.randomBytes(9).toString('base64url');
const hash = A.hashPassword(password);
const specs = db.prepare('SELECT id,slug FROM specialties').all();
const insUser = db.prepare('INSERT INTO users(email,name,pass_hash,role) VALUES(?,?,?,?)');
const t0 = Date.now();

tx(() => {
  insUser.run('admin@demo.local', 'مدير المنصة', hash, 'admin');
  for (let i = 1; i <= NT; i++) {
    const sp = specs[(i - 1) % specs.length], tp = pick(topics[sp.slug]);
    const id = Number(insUser.run(`trainer${i}@demo.local`, `${pick(first)} ${pick(last)}`, hash, 'trainer').lastInsertRowid);
    const exp = 2 + Math.floor(rnd() * 20), rate = 150 + Math.floor(rnd() * 18) * 50 + exp * 10;
    db.prepare(`INSERT INTO trainers(user_id,headline,bio,skills,city,languages,hourly_rate,years_exp) VALUES(?,?,?,?,?,?,?,?)`)
      .run(id, tp[0], `${tp[0]} بخبرة ${exp} سنة. أركز على التطبيق العملي وبناء خطة تعلم تناسب مستواك وهدفك.`, tp[1], pick(cities), rnd() < 0.5 ? 'ar,en' : 'ar', rate, exp);
    db.prepare('INSERT INTO trainer_specialties VALUES(?,?)').run(id, sp.id);
    if (rnd() < 0.2) { const o = pick(specs); if (o.id !== sp.id) db.prepare('INSERT INTO trainer_specialties VALUES(?,?)').run(id, o.id); }
    const days = [0, 1, 2, 3, 4, 5, 6].filter(() => rnd() < 0.55);
    const startH = pick([9, 10, 16, 17, 18]), len = 3 + Math.floor(rnd() * 5);
    for (const wd of (days.length ? days : [2, 5])) db.prepare('INSERT INTO availability(trainer_id,weekday,start_hour,end_hour) VALUES(?,?,?,?)').run(id, wd, startH, Math.min(23, startH + len));
  }
  for (let i = 1; i <= NE; i++) insUser.run(`trainee${i}@demo.local`, `${pick(first)} ${pick(last)}`, hash, 'trainee');
});

// حجوزات سابقة (مكتملة ومعها تقييمات) وبعض الحجوزات القادمة
const trainerRows = db.prepare('SELECT t.user_id id, t.hourly_rate rate FROM trainers t').all();
const av = {}; for (const r of db.prepare('SELECT * FROM availability').all()) (av[r.trainer_id] ||= []).push(r);
const traineeIds = db.prepare(`SELECT id FROM users WHERE role='trainee'`).all().map(r => r.id);
const now = S.nowLocal();
let made = 0, reviewed = 0;
tx(() => {
  const insB = db.prepare(`INSERT OR IGNORE INTO bookings(trainer_id,trainee_id,day,hour,price,status,topic) VALUES(?,?,?,?,?,?,?)`);
  const insR = db.prepare('INSERT INTO reviews(booking_id,trainer_id,trainee_id,rating,comment) VALUES(?,?,?,?,?)');
  for (let n = 0; n < NB * 2 && made < NB; n++) {
    const t = pick(trainerRows), a = av[t.id]; if (!a) continue;
    // الطلب ينحاز لمدربين بعينهم ولساعات المساء
    if (rnd() > 0.35 + (t.id % 7) / 10) continue;
    const offset = Math.floor(rnd() * 100) - 85, day = S.addDays(now.day, offset), seg = a.find(x => x.weekday === S.weekdayOf(day));
    if (!seg) continue;
    const hour = seg.start_hour + Math.floor(rnd() * (seg.end_hour - seg.start_hour));
    const past = day < now.day || (day === now.day && hour <= now.hour);
    const trainee = pick(traineeIds);
    const r = insB.run(t.id, trainee, day, hour, t.rate, past ? 'completed' : 'booked', '');
    if (!r.changes) continue; made++;
    if (past) {
      db.prepare('UPDATE trainers SET hours_taught=hours_taught+1 WHERE user_id=?').run(t.id);
      if (rnd() < 0.6) {
        const rating = Math.min(5, Math.max(1, Math.round(3.4 + (t.id % 5) * 0.3 + rnd() * 1.6)));
        insR.run(Number(r.lastInsertRowid), t.id, trainee, rating, pick(comments));
        db.prepare('UPDATE trainers SET rating_sum=rating_sum+?, rating_count=rating_count+1 WHERE user_id=?').run(rating, t.id); reviewed++;
      }
    }
  }
});
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'credentials.txt'),
  `حسابات تجريبية (كلمة المرور واحدة للجميع)\nكلمة المرور: ${password}\nمدير: admin@demo.local\nمدرب: trainer1@demo.local ... trainer${NT}@demo.local\nمتدرب: trainee1@demo.local ... trainee${NE}@demo.local\n`, { mode: 0o600 });
console.log(`تم: ${NT} مدرب، ${NE} متدرب، ${made} حجز، ${reviewed} تقييم في ${Date.now() - t0}ms`);
console.log('بيانات الدخول في data/credentials.txt');
