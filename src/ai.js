'use strict';
const { db } = require('./db');
const llm = require('./llm');
const S = require('./service');

function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}
const STOP = new Set(('انا عايز عاوز اريد ابغي محتاج محتاجه مدرب مدربه ممكن لو في من الى علي عن مع هذا هذه ده دي ان او و ثم كل شويه جدا بس لازم اتعلم تعلم اتعلمه ' +
  'the a an i want need to for and of in with who can trainer coach learn').split(' ').map(norm));
const ALIAS = { 'بايثون': 'python', 'جافاسكريبت': 'javascript', 'ريأكت': 'react', 'اوتوكاد': 'autocad', 'فوتوشوب': 'photoshop', 'ايلتس': 'ielts',
  'فيجما': 'figma', 'ذكاء': 'ai ذكاء', 'اصطناعي': 'اصطناعي', 'امن': 'امن', 'سيبراني': 'سيبراني', 'ويب': 'web ويب', 'اكسل': 'excel' };
const STOP2 = new Set(['جنيه', 'ميزانيتي', 'ميزانيه', 'ساعه', 'ساعات', 'مستوي', 'مبتدئ', 'كورس', 'دوره'].map(norm));
function tokens(text) {
  const out = new Set();
  for (let w of norm(text).split(' ')) {
    if (w.length < 2 || STOP.has(w) || /^\d+$/.test(w)) continue;
    if (w.length > 3 && w.startsWith('و') && !ALIAS[w]) w = w.slice(1);
    w = w.replace(/^ال/, '');
    if (STOP2.has(w) || w.length < 2) continue;
    out.add(w);
    if (ALIAS[w]) for (const a of ALIAS[w].split(' ')) out.add(a);
  }
  return [...out];
}
function stemHit(hay, tok) { return tok.length <= 3 ? (' ' + hay + ' ').includes(' ' + tok + ' ') : hay.includes(tok); }

function parseBudget(text) {
  const t = String(text).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const m = t.match(/(?:ميزاني[ةه]|حد اقصى|اقصى|لحد|حتى|اقل من|budget|up to|under|max)\D{0,12}(\d{2,5})/i) || t.match(/(\d{2,5})\s*(?:جنيه|ج\.?م|egp|pound)/i);
  return m ? Number(m[1]) : null;
}

function detectSpecialties(toks) {
  const specs = db.prepare('SELECT id,slug,name_ar,keywords FROM specialties').all();
  const found = [];
  for (const s of specs) {
    const kw = new Set(tokens(s.keywords + ' ' + s.name_ar + ' ' + s.name_en));
    const hits = toks.filter(t => kw.has(t) || [...kw].some(k => k.length > 3 && t.length > 3 && (k.startsWith(t) || t.startsWith(k)))).length;
    if (hits) found.push({ id: s.id, slug: s.slug, name: s.name_ar, hits });
  }
  return found.sort((a, b) => b.hits - a.hits);
}

function candidates(text) {
  const toks = tokens(text), specs = detectSpecialties(toks), budget = parseBudget(text);
  const conds = [], args = [];
  if (specs.length) { conds.push(`t.user_id IN (SELECT trainer_id FROM trainer_specialties WHERE specialty_id IN (${specs.slice(0, 3).map(() => '?').join(',')}))`); args.push(...specs.slice(0, 3).map(s => s.id)); }
  for (const tk of toks.slice(0, 8)) { conds.push('(t.headline LIKE ? OR t.skills LIKE ? OR t.bio LIKE ?)'); const l = '%' + tk.replace(/[%_]/g, '') + '%'; args.push(l, l, l); }
  const where = 't.active=1' + (conds.length ? ' AND (' + conds.join(' OR ') + ')' : '');
  const rows = db.prepare(`SELECT t.*, t.user_id id, u.name FROM trainers t JOIN users u ON u.id=t.user_id WHERE ${where}
    ORDER BY (t.rating_sum+4.0*3)/(t.rating_count+3) DESC, t.rating_count DESC LIMIT 300`).all(...args);
  const smap = S.specialtiesOf(rows.map(r => r.id));
  const specIds = new Set(specs.map(s => s.id));
  const scored = rows.map(r => {
    const head = norm(r.headline + ' ' + r.skills), bio = norm(r.bio);
    let sc = 0;
    for (const s of (smap[r.id] || [])) if (specIds.has(s.id)) sc += 3;
    for (const tk of toks) { if (stemHit(head, tk)) sc += 2; else if (stemHit(bio, tk)) sc += 1; }
    sc += ((r.rating_sum + 12) / (r.rating_count + 3) - 3) * 0.8;
    if (budget) sc += r.hourly_rate <= budget ? 1.5 : -Math.min(2, (r.hourly_rate - budget) / budget * 4);
    return { r, sc };
  }).sort((a, b) => b.sc - a.sc).slice(0, 8);
  return { toks, specs, budget, list: scored.map(x => ({ ...S.shapeTrainer(x.r, smap), score: Math.round(x.sc * 10) / 10 })) };
}

function ruleReason(t, c) {
  const parts = [];
  const sp = t.specialties.filter(s => c.specs.some(x => x.id === s.id)).map(s => s.name);
  if (sp.length) parts.push('تخصصه ' + sp.join(' و'));
  if (t.rating) parts.push(`تقييمه ${t.rating} من ${t.rating_count} تقييم`);
  parts.push(`سعر الساعة ${t.hourly_rate} جنيه`);
  if (c.budget && t.hourly_rate <= c.budget) parts.push('داخل ميزانيتك');
  if (t.years_exp) parts.push(`خبرة ${t.years_exp} سنة`);
  return parts.join('، ');
}

async function recommend(text) {
  text = S.str(text, 600);
  if (text.length < 3) throw new S.HttpError(400, 'اكتب احتياجك بجملة قصيرة');
  const c = candidates(text);
  if (!c.list.length) return { source: 'rules', summary: 'ما لقيتش مدربين مناسبين، جرب كلمات تانية أو اختار تخصص.', picks: [] };
  const top = c.list.slice(0, 5);
  const base = {
    detected: { specialties: c.specs.map(s => s.name), budget: c.budget },
    picks: top.slice(0, 3).map(t => ({ trainer: t, reason: ruleReason(t, c) }))
  };
  try {
    const compact = c.list.map(t => ({ id: t.id, name: t.name, headline: t.headline, specialties: t.specialties.map(s => s.name), skills: t.skills,
      rating: t.rating, reviews: t.rating_count, price_egp: t.hourly_rate, years: t.years_exp }));
    const out = await llm.chat([
      { role: 'system', content: 'أنت مساعد في منصة مدربين. اختار أنسب 3 مدربين فقط من القائمة المعطاة لاحتياج المتدرب، ولا تذكر أي مدرب خارج القائمة ولا تخترع معلومات. ' +
        'رد بـ JSON فقط بالشكل {"summary":"جملة قصيرة بالعربي","picks":[{"id":رقم,"reason":"سبب قصير بالعربي"}]}.' },
      { role: 'user', content: 'احتياج المتدرب: ' + text + '\nالمدربون: ' + JSON.stringify(compact) }
    ], { json: true });
    const j = llm.extractJson(out);
    const byId = new Map(c.list.map(t => [t.id, t]));
    const picks = (j && Array.isArray(j.picks) ? j.picks : []).map(p => ({ trainer: byId.get(Number(p.id)), reason: S.str(p.reason, 300) }))
      .filter(p => p.trainer && p.reason).slice(0, 3);
    if (!picks.length) throw new Error('no valid picks');
    return { ...base, source: 'llm', summary: S.str(j.summary, 300), picks };
  } catch (e) {
    return { ...base, source: 'rules', summary: 'ترشيح بالقواعد (النموذج اللغوي غير متاح حاليا).', llm_error: String(e.message).slice(0, 100) };
  }
}

// ---- مساعد المدرب: تحليل الطلب والدخل ----
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
function insightsData(trainerId) {
  const now = S.nowLocal(), since = S.addDays(now.day, -90);
  const t = db.prepare('SELECT * FROM trainers WHERE user_id=?').get(trainerId);
  const bk = db.prepare(`SELECT day,hour,price FROM bookings WHERE trainer_id=? AND status IN('booked','completed') AND day>=? AND day<=?`).all(trainerId, since, now.day);
  const av = db.prepare('SELECT weekday,start_hour,end_hour FROM availability WHERE trainer_id=?').all(trainerId);
  const demand = {}; let revenue = 0;
  for (const b of bk) { const k = S.weekdayOf(b.day) + '#' + b.hour; demand[k] = (demand[k] || 0) + 1; revenue += b.price; }
  const weeks = 90 / 7;
  const offered = new Set();
  for (const a of av) for (let h = a.start_hour; h < a.end_hour; h++) offered.add(a.weekday + '#' + h);
  const slots = [...new Set([...Object.keys(demand), ...offered])].map(k => {
    const [wd, h] = k.split('#').map(Number); const bookedCount = demand[k] || 0;
    return { weekday: wd, hour: h, day_name: DAYS[wd], offered: offered.has(k), bookings: bookedCount, fill: offered.has(k) ? Math.min(1, bookedCount / weeks) : null };
  });
  const offeredHours = offered.size, capacity = offeredHours * weeks;
  const fill = capacity ? Math.min(1, bk.length / capacity) : 0;
  const hot = slots.filter(s => s.bookings >= 2).sort((a, b) => b.bookings - a.bookings);
  const hotClosed = hot.filter(s => !s.offered).slice(0, 5);
  const cold = slots.filter(s => s.offered && s.bookings === 0).slice(0, 8);
  const avgRate = db.prepare(`SELECT avg(hourly_rate) a FROM trainers WHERE active=1 AND user_id IN
    (SELECT trainer_id FROM trainer_specialties WHERE specialty_id IN (SELECT specialty_id FROM trainer_specialties WHERE trainer_id=?))`).get(trainerId).a;
  return { rate: t.hourly_rate, rating: t.rating_count ? t.rating_sum / t.rating_count : null, rating_count: t.rating_count, bookings90: bk.length, revenue90: revenue,
    offered_hours_per_week: offeredHours, fill_rate: Math.round(fill * 100) / 100, hot_closed: hotClosed, cold_slots: cold,
    peers_avg_rate: avgRate ? Math.round(avgRate) : null, top_slots: hot.slice(0, 5) };
}

function ruleAdvice(d) {
  const tips = [];
  const slot = s => `${s.day_name} ${String(s.hour).padStart(2, '0')}:00`;
  if (!d.offered_hours_per_week) tips.push('ما حددتش مواعيد متاحة لسه. افتح على الأقل 10 ساعات في الأسبوع في أوقات المساء وآخر الأسبوع، لأنها الأكثر طلبا غالبا.');
  if (d.hot_closed.length) tips.push('فيه ساعات عليها طلب لكنها مقفولة عندك: ' + d.hot_closed.map(slot).join('، ') + '. افتحها.');
  if (d.fill_rate >= 0.8) tips.push(`نسبة الامتلاء ${Math.round(d.fill_rate * 100)}%: الطلب عالي، جرب ترفع السعر 10% (من ${d.rate} إلى ${Math.round(d.rate * 1.1)}) وزود ساعات.`);
  else if (d.fill_rate < 0.3 && d.offered_hours_per_week) tips.push(`نسبة الامتلاء ${Math.round(d.fill_rate * 100)}% فقط: ركز ساعاتك في الأوقات الأكثر حجزا بدل التوزيع على ايام كتير، واعمل عرض محدود على الساعات الفاضية.`);
  if (d.cold_slots.length) tips.push('ساعات متاحة ما اتحجزتش خلال 90 يوم: ' + d.cold_slots.slice(0, 5).map(slot).join('، ') + '. انقلها لأوقات الطلب العالي.');
  if (d.peers_avg_rate && d.rate < d.peers_avg_rate * 0.8 && (d.rating || 0) >= 4.3) tips.push(`سعرك ${d.rate} أقل من متوسط تخصصك (${d.peers_avg_rate}) مع تقييم ممتاز، فيه مجال لرفع السعر.`);
  if (d.peers_avg_rate && d.rate > d.peers_avg_rate * 1.3 && d.fill_rate < 0.4) tips.push(`سعرك ${d.rate} أعلى بكثير من متوسط تخصصك (${d.peers_avg_rate}) ونسبة الامتلاء منخفضة، جرب خصم على أول جلسة.`);
  if (d.rating_count < 5) tips.push('تقييماتك قليلة: اطلب من المتدربين تقييم الجلسات المكتملة، التقييم أهم عامل في الترتيب.');
  if (!tips.length) tips.push('وضعك كويس. كمل على نفس الجدول وراجع الأرقام كل أسبوعين.');
  return tips;
}

async function trainerInsights(trainerId) {
  const d = insightsData(trainerId), tips = ruleAdvice(d);
  const out = { stats: d, tips, source: 'rules', plan: null };
  try {
    const text = await llm.chat([
      { role: 'system', content: 'أنت مستشار لمدرب على منصة حجز ساعات. بناء على الأرقام المعطاة فقط، اكتب خطة قصيرة (5 نقاط كحد أقصى) بالعربي لتنظيم الجلسات وزيادة الدخل. لا تخترع أرقاما، ولا تقترح سعرا أو ساعات إلا بناء على البيانات.' },
      { role: 'user', content: JSON.stringify({ stats: d, rule_based_tips: tips }) }
    ]);
    out.plan = S.str(text, 2500); out.source = 'llm';
  } catch (e) { out.llm_error = String(e.message).slice(0, 100); }
  return out;
}
module.exports = { recommend, trainerInsights, candidates, norm, tokens, parseBudget, insightsData };
