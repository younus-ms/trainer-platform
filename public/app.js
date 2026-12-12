'use strict';
// نسمح بتمرير مصفوفات متداخلة وقيم فاضية في replaceChildren/append
for (const m of ['replaceChildren', 'append']) {
  const orig = Element.prototype[m];
  Element.prototype[m] = function (...k) { return orig.apply(this, k.flat(Infinity).filter(x => x != null && x !== false).map(x => (x && x.nodeType) ? x : document.createTextNode(String(x)))); };
}
const $app = document.getElementById('app'), $nav = document.getElementById('nav');
let me = null, specialties = [];
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const STATUS = { booked: 'محجوز', completed: 'مكتمل', cancelled: 'ملغي' };

function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error((j && j.error) || 'خطأ');
  return j;
}
function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2600); }
const stars = n => n ? h('span', { class: 'stars' }, '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n)), ' ', h('span', { class: 'mute' }, String(n))) : h('span', { class: 'mute' }, 'بدون تقييم');
const pad = n => String(n).padStart(2, '0');
const money = n => n + ' ج.م';
const cls = a => a.filter(Boolean).join(' ');

function renderNav() {
  const cur = location.hash || '#/';
  const a = (href, text) => h('a', { href, class: cls([cur === href && 'on']) }, text);
  $nav.replaceChildren(a('#/', 'المدربون'));
  if (!me) $nav.append(a('#/login', 'دخول'), a('#/register', 'حساب جديد'));
  else {
    if (me.role === 'trainee') $nav.append(a('#/bookings', 'حجوزاتي'));
    if (me.role === 'trainer') $nav.append(a('#/dashboard', 'لوحة المدرب'));
    if (me.role === 'admin') $nav.append(a('#/admin', 'الإدارة'));
    $nav.append(h('span', { class: 'mute', style: 'margin-inline-start:auto;padding:6px' }, me.name),
      h('button', { onclick: async () => { await api('POST', '/api/logout', {}); me = null; location.hash = '#/'; renderNav(); route(); } }, 'خروج'));
  }
}

function trainerCard(t) {
  return h('a', { href: '#/trainer/' + t.id, class: 'card', style: 'color:inherit;display:block' },
    h('h3', {}, t.name), h('div', { class: 'mute' }, t.headline), h('div', {}, t.specialties.map(s => h('span', { class: 'tag' }, s.name))),
    h('div', {}, stars(t.rating), ' ', h('span', { class: 'mute' }, t.rating_count ? `(${t.rating_count})` : '')),
    h('div', { class: 'row', style: 'justify-content:space-between;margin-top:6px' }, h('span', { class: 'price' }, money(t.hourly_rate) + ' / ساعة'), h('span', { class: 'mute' }, `${t.city} · ${t.years_exp} سنة خبرة`)));
}

// ---------- الصفحة الرئيسية ----------
const F = { specialty: '', q: '', sort: 'rating', max_price: '', min_rating: '', page: 1 };
async function viewHome() {
  const box = h('div', {}), list = h('div', {}), aiOut = h('div', {});
  const ta = h('textarea', { placeholder: 'مثال: عايز اتعلم بايثون والذكاء الاصطناعي وميزانيتي 500 جنيه للساعة' });
  const askBtn = h('button', { onclick: async () => {
    askBtn.disabled = true; aiOut.replaceChildren(h('p', {}, 'جاري التفكير...'));
    try {
      const r = await api('POST', '/api/ai/recommend', { text: ta.value });
      aiOut.replaceChildren(h('div', { class: 'card', style: 'margin-top:12px;color:var(--ink)' },
        h('div', { class: 'mute' }, r.source === 'llm' ? 'ترشيح النموذج اللغوي' : 'ترشيح بالقواعد'),
        r.summary && h('p', {}, r.summary),
        r.picks.map(p => h('div', { class: 'card pick' }, h('div', { class: 'row', style: 'justify-content:space-between' },
          h('a', { href: '#/trainer/' + p.trainer.id }, h('b', {}, p.trainer.name), ' · ', p.trainer.headline), h('span', { class: 'price' }, money(p.trainer.hourly_rate))),
          stars(p.trainer.rating), h('div', {}, p.reason)))));
    } catch (e) { aiOut.replaceChildren(h('p', { class: 'err', style: 'color:#fff' }, e.message)); }
    askBtn.disabled = false;
  } }, 'رشح لي مدرب');
  box.append(h('div', { class: 'hero' }, h('h1', {}, 'ابحث عن المدرب المناسب'), h('p', {}, 'اكتب هدفك وميزانيتك والمساعد الذكي يرشح لك أنسب المدربين.'), ta, askBtn, aiOut));
  const chips = h('div', { class: 'chips' });
  const draw = () => {
    chips.replaceChildren(h('span', { class: cls(['chip', !F.specialty && 'on']), onclick: () => { F.specialty = ''; F.page = 1; draw(); load(); } }, 'الكل'),
      specialties.map(s => h('span', { class: cls(['chip', F.specialty === s.slug && 'on']), onclick: () => { F.specialty = s.slug; F.page = 1; draw(); load(); } }, s.name)));
  };
  draw();
  const q = h('input', { type: 'search', placeholder: 'بحث بالاسم أو المهارة', value: F.q, onchange: e => { F.q = e.target.value; F.page = 1; load(); } });
  const sort = h('select', { onchange: e => { F.sort = e.target.value; load(); } },
    [['rating', 'الأعلى تقييما'], ['popular', 'الأكثر تدريسا'], ['price_asc', 'الأرخص'], ['price_desc', 'الأغلى']].map(([v, t]) => h('option', { value: v, selected: F.sort === v }, t)));
  const mp = h('input', { type: 'number', min: 0, placeholder: 'أقصى سعر', style: 'width:110px', value: F.max_price, onchange: e => { F.max_price = e.target.value; F.page = 1; load(); } });
  const mr = h('select', { onchange: e => { F.min_rating = e.target.value; F.page = 1; load(); } },
    [['', 'أي تقييم'], ['4', '4 فأكثر'], ['4.5', '4.5 فأكثر']].map(([v, t]) => h('option', { value: v, selected: F.min_rating === v }, t)));
  box.append(chips, h('div', { class: 'row' }, q, sort, mp, mr), list);
  $app.replaceChildren(box);
  async function load() {
    const p = new URLSearchParams(Object.entries(F).filter(([, v]) => v !== '' && v != null)); p.set('page_size', 12);
    const r = await api('GET', '/api/trainers?' + p);
    list.replaceChildren(h('p', { class: 'mute' }, `${r.total} مدرب`), h('div', { class: 'grid' }, r.trainers.map(trainerCard)),
      r.pages > 1 && h('div', { class: 'pager' },
        h('button', { class: 'sec', disabled: F.page <= 1, onclick: () => { F.page--; load(); window.scrollTo(0, 300); } }, 'السابق'),
        h('span', {}, `صفحة ${r.page} من ${r.pages}`),
        h('button', { class: 'sec', disabled: F.page >= r.pages, onclick: () => { F.page++; load(); window.scrollTo(0, 300); } }, 'التالي')));
  }
  load();
}

// ---------- صفحة المدرب والحجز ----------
async function viewTrainer(id) {
  const t = await api('GET', '/api/trainers/' + id);
  let from = null, sel = null;
  const slotsBox = h('div', {}), confirm = h('div', {});
  const topic = h('input', { placeholder: 'موضوع الجلسة (اختياري)', style: 'width:100%' });
  async function loadSlots() {
    const r = await api('GET', `/api/trainers/${id}/slots?days=7` + (from ? '&from=' + from : ''));
    from = r[0].day;
    slotsBox.replaceChildren(h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:8px' },
      h('button', { class: 'sec', onclick: () => { shift(-7); } }, '← الأسبوع السابق'), h('span', { class: 'mute' }, `${r[0].day} إلى ${r[6].day}`), h('button', { class: 'sec', onclick: () => { shift(7); } }, 'الأسبوع التالي →')),
      h('div', { class: 'slots' }, r.map(d => h('div', { class: 'day' }, h('b', {}, DAYS[d.weekday]), h('small', {}, d.day.slice(5)),
        d.hours.length ? d.hours.map(hr => h('button', { class: cls(['slot', sel && sel.day === d.day && sel.hour === hr && 'sel']), onclick: () => { sel = { day: d.day, hour: hr }; loadSlots(); drawConfirm(); } }, pad(hr) + ':00')) : h('div', { class: 'mute' }, '—')))));
  }
  function shift(n) { const d = new Date(from + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); const s = d.toISOString().slice(0, 10); const today = new Date().toISOString().slice(0, 10); from = s < today ? null : s; loadSlots(); }
  function drawConfirm() {
    if (!sel) return confirm.replaceChildren();
    const err = h('div', { class: 'err' });
    confirm.replaceChildren(h('div', { class: 'card', style: 'margin-top:12px' }, h('b', {}, `${sel.day} الساعة ${pad(sel.hour)}:00 · ${money(t.hourly_rate)}`), topic, err,
      h('button', { style: 'margin-top:8px', onclick: async () => {
        if (!me) { location.hash = '#/login'; return; }
        try { await api('POST', '/api/bookings', { trainer_id: id, day: sel.day, hour: sel.hour, topic: topic.value }); toast('تم الحجز'); location.hash = '#/bookings'; }
        catch (e) { err.textContent = e.message; sel = null; loadSlots(); }
      } }, me ? 'تأكيد الحجز' : 'سجل دخولك للحجز')));
  }
  $app.replaceChildren(
    h('div', { class: 'card' }, h('h1', {}, t.name), h('div', { class: 'mute' }, t.headline),
      h('div', {}, t.specialties.map(s => h('span', { class: 'tag' }, s.name)), t.skills.map(s => h('span', { class: 'tag', style: 'background:#f1f3f9;color:#444' }, s))),
      h('div', { class: 'row' }, stars(t.rating), h('span', { class: 'mute' }, `${t.rating_count} تقييم · ${t.hours_taught} ساعة تدريس · ${t.years_exp} سنة خبرة · ${t.city}`)),
      h('p', {}, t.bio), h('div', { class: 'price' }, money(t.hourly_rate) + ' للساعة')),
    h('h2', {}, 'احجز ساعة'), h('div', { class: 'card' }, slotsBox, confirm),
    h('h2', {}, 'تقييمات المتدربين'), t.reviews.length ? t.reviews.map(r => h('div', { class: 'card', style: 'margin-bottom:8px' }, stars(r.rating), ' ', h('b', {}, r.trainee), r.comment && h('div', {}, r.comment))) : h('p', { class: 'mute' }, 'لا توجد تقييمات بعد'));
  loadSlots();
}

// ---------- دخول / تسجيل ----------
function viewAuth(mode) {
  const err = h('div', { class: 'err' });
  const f = { name: h('input', { required: true }), email: h('input', { type: 'email', required: true }), password: h('input', { type: 'password', required: true, minlength: 8 }),
    role: h('select', {}, h('option', { value: 'trainee' }, 'متدرب'), h('option', { value: 'trainer' }, 'مدرب')) };
  const field = (l, el) => h('div', {}, h('label', {}, l), el);
  const form = h('form', { class: 'card', style: 'max-width:420px;margin:30px auto', onsubmit: async e => {
    e.preventDefault(); err.textContent = '';
    try {
      me = await api('POST', mode === 'login' ? '/api/login' : '/api/register', mode === 'login' ? { email: f.email.value, password: f.password.value }
        : { name: f.name.value, email: f.email.value, password: f.password.value, role: f.role.value });
      renderNav(); location.hash = me.role === 'trainer' ? '#/dashboard' : me.role === 'admin' ? '#/admin' : '#/';
    } catch (x) { err.textContent = x.message; }
  } }, h('h1', {}, mode === 'login' ? 'تسجيل الدخول' : 'حساب جديد'),
    mode === 'register' && field('الاسم', f.name), field('البريد الإلكتروني', f.email), field('كلمة المرور', f.password), mode === 'register' && field('نوع الحساب', f.role), err,
    h('button', { style: 'margin-top:12px', type: 'submit' }, mode === 'login' ? 'دخول' : 'إنشاء الحساب'));
  $app.replaceChildren(form);
}

// ---------- حجوزات المتدرب ----------
async function viewBookings() {
  if (!me) return location.hash = '#/login';
  const rows = await api('GET', '/api/me/bookings');
  const body = h('tbody');
  for (const b of rows) {
    const act = h('td', {});
    if (b.status === 'booked') act.append(h('button', { class: 'bad', onclick: async () => { if (confirm('إلغاء الحجز؟')) { await api('POST', `/api/bookings/${b.id}/cancel`, {}); viewBookings(); } } }, 'إلغاء'));
    if (b.status === 'completed' && !b.rating) act.append(h('button', { class: 'sec', onclick: () => rate(b) }, 'قيّم'));
    if (b.rating) act.append(stars(b.rating));
    body.append(h('tr', {}, h('td', {}, h('a', { href: '#/trainer/' + b.trainer_id }, b.trainer_name)), h('td', {}, b.day), h('td', {}, pad(b.hour) + ':00'), h('td', {}, money(b.price)),
      h('td', {}, h('span', { class: 'st ' + b.status }, STATUS[b.status])), act));
  }
  const rateBox = h('div', {});
  function rate(b) {
    const sel = h('select', {}, [5, 4, 3, 2, 1].map(n => h('option', { value: n }, '★'.repeat(n)))), c = h('input', { placeholder: 'تعليق (اختياري)', style: 'width:60%' }), err = h('span', { class: 'err' });
    rateBox.replaceChildren(h('div', { class: 'card', style: 'margin:12px 0' }, h('b', {}, 'تقييم ' + b.trainer_name + ' '), sel, ' ', c, ' ',
      h('button', { onclick: async () => { try { await api('POST', `/api/bookings/${b.id}/review`, { rating: +sel.value, comment: c.value }); toast('شكرا لتقييمك'); viewBookings(); } catch (e) { err.textContent = e.message; } } }, 'إرسال'), err));
  }
  $app.replaceChildren(h('h1', {}, 'حجوزاتي'), rateBox, rows.length ? h('table', {}, h('thead', {}, h('tr', {}, ['المدرب', 'اليوم', 'الساعة', 'السعر', 'الحالة', ''].map(x => h('th', {}, x)))), body) : h('p', { class: 'mute' }, 'لا توجد حجوزات بعد'));
}

// ---------- لوحة المدرب ----------
async function viewDashboard(tab = 'insights') {
  if (!me || me.role !== 'trainer') return location.hash = '#/login';
  const t = await api('GET', '/api/me/trainer');
  const tabs = h('div', { class: 'tabs' }, [['insights', 'مساعد الدخل'], ['profile', 'ملفي'], ['avail', 'مواعيدي'], ['bookings', 'حجوزاتي']].map(([k, l]) =>
    h('button', { class: k === tab ? '' : 'sec', onclick: () => viewDashboard(k) }, l)));
  const body = h('div', {});
  $app.replaceChildren(h('h1', {}, 'لوحة المدرب'), tabs, body);
  if (tab === 'profile') {
    const f = { name: h('input', { value: t.name }), headline: h('input', { value: t.headline, style: 'width:100%' }), bio: h('textarea', { rows: 4, style: 'width:100%' }, t.bio),
      skills: h('input', { value: t.skills.join(', '), style: 'width:100%' }), city: h('input', { value: t.city }), languages: h('input', { value: t.languages }),
      hourly_rate: h('input', { type: 'number', min: 1, value: t.hourly_rate }), years_exp: h('input', { type: 'number', min: 0, value: t.years_exp }) };
    const chosen = new Set(t.specialties.map(s => s.id)), err = h('div', { class: 'err' });
    const chips = h('div', { class: 'chips' });
    const drawChips = () => chips.replaceChildren(specialties.map(s => h('span', { class: cls(['chip', chosen.has(s.id) && 'on']), onclick: () => { chosen.has(s.id) ? chosen.delete(s.id) : chosen.add(s.id); drawChips(); } }, s.name)));
    drawChips();
    const L = (l, el) => h('div', {}, h('label', {}, l), el);
    body.append(h('div', { class: 'card' }, L('الاسم', f.name), L('العنوان المهني', f.headline), L('نبذة', f.bio), L('المهارات (مفصولة بفاصلة)', f.skills), h('label', {}, 'التخصصات'), chips,
      h('div', { class: 'row' }, L('المدينة', f.city), L('اللغات', f.languages), L('سعر الساعة (ج.م)', f.hourly_rate), L('سنوات الخبرة', f.years_exp)), err,
      h('button', { style: 'margin-top:12px', onclick: async () => {
        try { await api('PUT', '/api/me/trainer', { name: f.name.value, headline: f.headline.value, bio: f.bio.value, skills: f.skills.value, city: f.city.value, languages: f.languages.value,
          hourly_rate: f.hourly_rate.value, years_exp: f.years_exp.value, specialties: [...chosen] }); toast('تم الحفظ'); } catch (e) { err.textContent = e.message; } } }, 'حفظ')));
  } else if (tab === 'avail') {
    let slots = t.availability.map(a => ({ ...a }));
    const wrap = h('div', {}), err = h('div', { class: 'err' });
    const draw = () => wrap.replaceChildren(slots.map((s, i) => h('div', { class: 'avrow' },
      h('select', { onchange: e => s.weekday = +e.target.value }, DAYS.map((d, k) => h('option', { value: k, selected: s.weekday === k }, d))),
      'من', h('select', { onchange: e => s.start_hour = +e.target.value }, Array.from({ length: 24 }, (_, k) => h('option', { value: k, selected: s.start_hour === k }, pad(k) + ':00'))),
      'إلى', h('select', { onchange: e => s.end_hour = +e.target.value }, Array.from({ length: 24 }, (_, k) => k + 1).map(k => h('option', { value: k, selected: s.end_hour === k }, pad(k) + ':00'))),
      h('button', { class: 'bad', onclick: () => { slots.splice(i, 1); draw(); } }, 'حذف'))));
    draw();
    body.append(h('div', { class: 'card' }, h('p', { class: 'mute' }, 'كل فترة تتحول لساعات قابلة للحجز بشكل أسبوعي متكرر.'), wrap,
      h('button', { class: 'sec', onclick: () => { slots.push({ weekday: 1, start_hour: 17, end_hour: 21 }); draw(); } }, '+ فترة'), ' ',
      h('button', { onclick: async () => { try { await api('PUT', '/api/me/availability', { slots }); toast('تم حفظ المواعيد'); } catch (e) { err.textContent = e.message; } } }, 'حفظ المواعيد'), err));
  } else if (tab === 'bookings') {
    const rows = await api('GET', '/api/me/bookings');
    body.append(rows.length ? h('table', {}, h('thead', {}, h('tr', {}, ['المتدرب', 'اليوم', 'الساعة', 'السعر', 'الحالة', ''].map(x => h('th', {}, x)))),
      h('tbody', {}, rows.map(b => h('tr', {}, h('td', {}, b.trainee_name), h('td', {}, b.day), h('td', {}, pad(b.hour) + ':00'), h('td', {}, money(b.price)), h('td', {}, h('span', { class: 'st ' + b.status }, STATUS[b.status])),
        h('td', {}, b.status === 'booked' && [h('button', { class: 'ok', onclick: async () => { try { await api('POST', `/api/bookings/${b.id}/complete`, {}); viewDashboard('bookings'); } catch (e) { toast(e.message); } } }, 'اكتملت'), ' ',
          h('button', { class: 'bad', onclick: async () => { if (confirm('إلغاء الحجز؟')) { await api('POST', `/api/bookings/${b.id}/cancel`, {}); viewDashboard('bookings'); } } }, 'إلغاء')]))))) : h('p', { class: 'mute' }, 'لا توجد حجوزات'));
  } else {
    body.append(h('p', {}, 'جاري تحليل بياناتك...'));
    try {
      const r = await api('GET', '/api/ai/trainer-insights'), s = r.stats;
      const stat = (l, v) => h('div', { class: 'card' }, h('div', { class: 'mute' }, l), h('div', { class: 'stat' }, v));
      body.replaceChildren(h('div', { class: 'grid' }, stat('الدخل آخر 90 يوم', money(s.revenue90)), stat('عدد الحجوزات', s.bookings90), stat('نسبة الامتلاء', Math.round(s.fill_rate * 100) + '%'),
        stat('ساعات متاحة أسبوعيا', s.offered_hours_per_week), stat('متوسط سعر تخصصك', s.peers_avg_rate ? money(s.peers_avg_rate) : '—'), stat('سعرك', money(s.rate))),
        h('h2', {}, 'توصيات لزيادة الدخل'), h('div', { class: 'card' }, h('ul', {}, r.tips.map(x => h('li', {}, x)))),
        s.top_slots.length ? [h('h2', {}, 'أكثر ساعاتك طلبا'), h('div', { class: 'card' }, s.top_slots.map(x => h('span', { class: 'tag' }, `${x.day_name} ${pad(x.hour)}:00 (${x.bookings})`)))] : null,
        h('h2', {}, r.source === 'llm' ? 'خطة المساعد الذكي' : 'المساعد الذكي'),
        r.plan ? h('div', { class: 'ai' }, r.plan) : h('div', { class: 'ai' }, 'النموذج اللغوي غير متصل حاليا، التوصيات أعلاه محسوبة من بياناتك مباشرة.'));
    } catch (e) { body.replaceChildren(h('p', { class: 'err' }, e.message)); }
  }
}

// ---------- الإدارة ----------
async function viewAdmin() {
  if (!me || me.role !== 'admin') return location.hash = '#/login';
  const s = await api('GET', '/api/admin/stats');
  let page = 1; const list = h('div', {});
  async function load() {
    const r = await api('GET', '/api/admin/trainers?page=' + page);
    list.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ['#', 'الاسم', 'البريد', 'السعر', 'تقييمات', 'الحالة'].map(x => h('th', {}, x)))),
      h('tbody', {}, r.trainers.map(t => h('tr', {}, h('td', {}, t.id), h('td', {}, t.name), h('td', {}, t.email), h('td', {}, t.hourly_rate), h('td', {}, t.rating_count),
        h('td', {}, h('button', { class: t.active ? 'bad' : 'ok', onclick: async () => { await api('POST', `/api/admin/trainers/${t.id}/active`, { active: !t.active }); load(); } }, t.active ? 'إيقاف' : 'تفعيل')))))),
      h('div', { class: 'pager' }, h('button', { class: 'sec', disabled: page <= 1, onclick: () => { page--; load(); } }, 'السابق'), h('span', {}, 'صفحة ' + page), h('button', { class: 'sec', disabled: r.trainers.length < 20, onclick: () => { page++; load(); } }, 'التالي')));
  }
  const stat = (l, v) => h('div', { class: 'card' }, h('div', { class: 'mute' }, l), h('div', { class: 'stat' }, v));
  $app.replaceChildren(h('h1', {}, 'لوحة الإدارة'), h('div', { class: 'grid' }, stat('المدربون', s.trainers), stat('المتدربون', s.trainees), stat('الحجوزات', s.bookings), stat('إيراد الجلسات المكتملة', money(s.revenue)), stat('التقييمات', s.reviews)),
    h('h2', {}, 'المدربون حسب التخصص'), h('div', {}, s.by_specialty.map(x => h('span', { class: 'tag' }, `${x.name}: ${x.trainers}`))), h('h2', {}, 'إدارة المدربين'), list);
  load();
}

async function route() {
  renderNav();
  const p = (location.hash || '#/').slice(1).split('/').filter(Boolean);
  try {
    if (!p.length) await viewHome();
    else if (p[0] === 'trainer') await viewTrainer(+p[1]);
    else if (p[0] === 'login') viewAuth('login');
    else if (p[0] === 'register') viewAuth('register');
    else if (p[0] === 'bookings') await viewBookings();
    else if (p[0] === 'dashboard') await viewDashboard(p[1]);
    else if (p[0] === 'admin') await viewAdmin();
    else await viewHome();
  } catch (e) { $app.replaceChildren(h('p', { class: 'err' }, e.message)); }
}
async function boot() {
  me = await api('GET', '/api/me').catch(() => null);
  specialties = await api('GET', '/api/specialties');
  api('GET', '/api/ai/status').then(s => { const e = document.getElementById('aistat'); e.className = 'aistat ' + (s.reachable ? 'up' : 'down'); e.textContent = s.reachable ? 'LLM متصل: ' + s.model : 'LLM غير متصل (وضع القواعد)'; });
  window.addEventListener('hashchange', route);
  route();
}
boot();
