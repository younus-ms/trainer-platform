# مدربي: منصة المدربين / Mudarribi Platform

![screenshot](docs/screenshot.png)

---

## العربية

### ما هو المشروع

منصة تربط المتدربين بمدربين: دليل مدربين بالتخصص والسعر والتقييم، بحث نصي وتوصية آلية، حجوزات، وتقييمات. Node.js بدون حزم خارجية، والبيانات في ملف.

الصورة اللي فوق من التشغيل الفعلي: دليل المدربين بعد تحميل بيانات تجريبية، 60 مدرب بتخصصاتهم وأسعارهم وتقييماتهم.

### اللي بيعمل

- دليل مدربين بعدد 60 مدرب في البيانات التجريبية، مع تخصص وسعر/ساعة ومدينة وسنوات خبرة وتقييم.
- بحث بالاسم أو المهارة، وفلترة بالتخصص والسعر والتقييم.
- توصية آلية: تكتب هدفك وميزانيتك فيقترح مدرب (`src/ai.js` و`src/llm.js`، والـ LLM اختياري).
- حسابات ودخول (`src/auth.js`)، وحجوزات (`src/service.js`)، وتقييمات.
- بيانات تجريبية: 60 مدرب، 120 متدرب، 1004 حجز، 504 تقييم. بيانات الدخول بتتكتب في `data/credentials.txt`.
- اختبارات في `test/api.test.js`.

### التشغيل

```bash
node --disable-warning=ExperimentalWarning src/seed.js      # بيانات تجريبية
node --disable-warning=ExperimentalWarning src/server.js    # ثم http://localhost:3000
npm test
```

كلمة المرور التجريبية واحدة للجميع ومكتوبة في `data/credentials.txt` (مدير، مدربين، متدربين).

### اللي اتجرّب واللي ما اتجرّبش

اتجرّب هنا في 12 ديسمبر 2026 على Node 22.24 لينكس:

- تشغيل `src/seed.js` (طلع 60 مدرب و120 متدرب و1004 حجز و504 تقييم)، ثم تشغيل السيرفر على بورت 3000 وفتح دليل المدربين. الصورة فوق من الجلسة دي.

ما اتجرّبش:

- `npm test` ما اتشغّلش في الجلسة دي.
- ما اتعملش حجز ولا تقييم من الواجهة، ولا دفع (المنصة ما فيهاش بوابة دفع في هذا البناء).
- التوصية الآلية بموديل حقيقي ما اتجربتش، مافيش مفتاح ولا مزود.
- ما اتجرّبش على موبايل.

### الملفات الجاهزة على Drive

https://drive.google.com/drive/folders/13MNJX13N9Uh-VlqlSRA7xUMb4A2FFEaA

- `mudarribi-platform.zip` نسخة كاملة
- `mudarribi-screenshots.zip` صور

---

## English

### What this is

A platform that connects trainees with trainers: a trainer directory with specialism, price and rating, text search and an automatic recommendation, bookings, and ratings. Node.js with no external packages, data in a file.

The image above is a real run: the trainer directory after loading demo data, 60 trainers with their specialisms, prices and ratings.

### What works

- A directory of 60 trainers in the demo data, with specialism, price per hour, city, years of experience and rating.
- Search by name or skill, and filters by specialism, price and rating.
- An automatic recommendation: you write your goal and budget and it suggests a trainer (`src/ai.js` and `src/llm.js`, with the LLM optional).
- Accounts and sign-in (`src/auth.js`), bookings (`src/service.js`), and ratings.
- Demo data: 60 trainers, 120 trainees, 1004 bookings, 504 ratings. Credentials are written to `data/credentials.txt`.
- Tests in `test/api.test.js`.

### How to run

```bash
node --disable-warning=ExperimentalWarning src/seed.js      # demo data
node --disable-warning=ExperimentalWarning src/server.js    # then http://localhost:3000
npm test
```

The demo password is the same for every account and is written in `data/credentials.txt` (admin, trainers, trainees).

### What was tested and what was not

Tested here on December 12, 2026, on Node 22.24 on Linux:

- Ran `src/seed.js` (it created 60 trainers, 120 trainees, 1004 bookings and 504 ratings), then ran the server on port 3000 and opened the trainer directory. The image above is that session.

Not tested:

- `npm test` was not run in this session.
- No booking and no rating was made through the interface, and there is no payment gateway in this build.
- The automatic recommendation was not exercised with a real model; there is no key or provider here.
- Not tested on a phone.

### Files on Drive

https://drive.google.com/drive/folders/13MNJX13N9Uh-VlqlSRA7xUMb4A2FFEaA

- `mudarribi-platform.zip`: the full build
- `mudarribi-screenshots.zip`: screenshots
