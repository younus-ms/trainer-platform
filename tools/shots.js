// تصوير شاشات المنصة بـ Chrome headless عبر CDP (للتوثيق فقط)
const { spawn } = require('node:child_process'); const fs = require('node:fs');
const BASE = process.env.BASE || 'http://127.0.0.1:3300', OUT = process.env.OUT || 'shots';
const PW = process.env.DEMO_PW; fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9333', '--user-data-dir=/tmp/chprof' + Date.now(), '--window-size=1200,900', 'about:blank'], { stdio: 'ignore' });
  let ws; for (let i = 0; i < 40; i++) { try { const t = await (await fetch('http://127.0.0.1:9333/json')).json(); ws = t.find(x => x.type === 'page').webSocketDebuggerUrl; break; } catch (_) { await sleep(300); } }
  const sock = new WebSocket(ws); await new Promise(r => sock.onopen = r);
  let id = 0; const pend = new Map(); sock.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const cdp = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.result.value;
  await cdp('Page.enable'); await cdp('Network.enable');
  const size = (w, hgt, mobile) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: hgt, deviceScaleFactor: 1, mobile: !!mobile });
  await size(1200, 900);
  const go = async (hash, wait = 900) => { await ev(`location.hash=${JSON.stringify(hash)}; 0`); await sleep(wait); };
  let VW = 1200;
  const shot = async (name) => { await ev('window.scrollTo(0,0); 0'); const ch = await ev('document.documentElement.scrollHeight'); await cdp('Emulation.setDeviceMetricsOverride', { width: VW, height: Math.min(Math.max(ch, 500), 2200), deviceScaleFactor: 1, mobile: VW < 500 }); await sleep(250); const r = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); await size(VW, 900, VW < 500); console.log('shot', name); };
  const login = async (email) => { await cdp('Page.navigate', { url: BASE + '/' }); await sleep(800); await ev(`fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:${JSON.stringify(email)},password:${JSON.stringify(PW)}})}).then(r=>r.status)`); await cdp('Page.navigate', { url: BASE + '/' }); await sleep(900); };
  const logout = async () => { await ev(`fetch('/api/logout',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(r=>r.status)`); };
  const click = (txt) => ev(`[...document.querySelectorAll('button,.chip,a')].find(e=>e.textContent.trim()===${JSON.stringify(txt)}).click(); 0`);

  await cdp('Page.navigate', { url: BASE + '/' }); await sleep(1000);
  await shot('01-home');
  await ev(`document.querySelector('textarea').value='عايز اتعلم بايثون وذكاء اصطناعي وميزانيتي 600 جنيه للساعة'; 0`);
  await click('رشح لي مدرب'); await sleep(1500); await shot('02-ai-recommend');
  await click('التكنولوجيا'); await sleep(900); await shot('03-filter-technology');
  const tid = process.env.TRAINER_ID, ttid = process.env.TOP_TRAINER;
  await login('trainee1@demo.local');
  await go('#/trainer/' + tid, 1200);
  await ev(`document.querySelector('.slot').click(); 0`); await sleep(500);
  await ev(`document.querySelector('input[placeholder^="موضوع"]').value='أساسيات بايثون'; 0`);
  await shot('04-trainer-booking');
  await click('تأكيد الحجز'); await sleep(1200); await shot('05-my-bookings');
  await ev(`[...document.querySelectorAll('button')].find(e=>e.textContent==='قيّم').click(); 0`); await sleep(400); await shot('06-rate-session');
  await logout();
  await login('trainer' + (Number(ttid) - 1) + '@demo.local');
  await go('#/dashboard/insights', 1800); await shot('07-trainer-insights');
  await go('#/dashboard/avail', 900); await shot('08-trainer-availability');
  await go('#/dashboard/profile', 900); await shot('09-trainer-profile-edit');
  await go('#/dashboard/bookings', 900); await shot('10-trainer-bookings');
  await logout(); await login('admin@demo.local'); await go('#/admin', 1200); await shot('11-admin');
  await logout(); await cdp('Page.navigate', { url: BASE + '/#/register' }); await sleep(900); await shot('12-register');
  VW = 390; await size(390, 800, true); await cdp('Page.navigate', { url: BASE + '/' }); await sleep(1200); await shot('13-mobile-home');
  sock.close(); ch.kill();
})().catch(e => { console.error(e); process.exit(1); });
