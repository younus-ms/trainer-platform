<div dir="rtl">

# مدربي — منصة المدربين

</div>

# Mudarribi Platform

> **دليل مدربين بحجز وتوصية آلية وتقييمات.**
>
> A trainer directory with booking, recommendations and ratings.

<div dir="rtl">

## عن المشروع

منصة بتربط المتدربين بمدربين: دليل مدربين بالتخصص والسعر والتقييم، بحث وتوصية آلية حسب اللي المتدرب كتبه، صفحة لكل مدرب، وحجوزات وتقييمات. موجّهة للمتدربين اللي بيدوروا على مدرب مناسب، وللمدربين اللي عايزين صفحة وحجوزات بدون تعقيد.

</div>

## About

A platform that connects learners with trainers: a directory with specialty, price and rating, search plus an automatic recommendation from what the learner writes, a page per trainer, bookings and ratings. For learners looking for the right trainer and for trainers who want a page and bookings without complexity.

<div dir="rtl">

## لقطات من التطبيق

</div>

<table>
<tr><td align="center"><img src="docs/screenshots/01-home.png" width="440" alt="Home"><br><sub>الصفحة الرئيسية · Home</sub></td><td align="center"><img src="docs/screenshots/02-recommend.png" width="440" alt="Recommend a trainer"><br><sub>رشّح لي مدرب · Recommend a trainer</sub></td></tr>
<tr><td align="center"><img src="docs/screenshots/03-trainer.png" width="440" alt="Trainer page"><br><sub>صفحة مدرب · Trainer page</sub></td><td align="center"><img src="docs/screenshots/04-mobile.png" width="440" alt="Mobile view"><br><sub>على الموبايل · Mobile view</sub></td></tr>
</table>

<div dir="rtl">

## المزايا

- دليل مدربين بالتخصص والسعر والتقييم
- توصية آلية من نص الطلب
- صفحة مدرب بتفاصيل وخبرة
- حجوزات وتقييمات
- لوحة إدارة وبيانات تجريبية
- واجهة عربي/إنجليزي

</div>

## Features

- Trainer directory with specialty, price and rating
- Automatic recommendation from the learner's text
- A trainer page with details and experience
- Bookings and ratings
- Admin panel and demo data
- Arabic/English UI

<div dir="rtl">

## التشغيل

</div>

```bash
npm start        # http://localhost:3000
npm run seed     # demo trainers
```

<div dir="rtl">

`npm run seed` بيعمل قاعدة بيانات تجريبية في `data/` (٦٠ مدرب)، وبيكتب بيانات الدخول بكلمة مرور عشوائية في `data/credentials.txt`. الملفات دي بتتولّد عندك ومش في الريبو.

</div>

`npm run seed` creates a demo database in `data/` (60 trainers) and writes the demo logins, with a random password, to `data/credentials.txt`. These files are generated locally and are not in the repo.

## Tech stack

Node.js (no external deps), HTML/CSS/JavaScript, JSON storage

---

<div dir="rtl">

الملفات التنفيذية الجاهزة (APK / HTML مبني / ZIP) تُطلب من صاحب المشروع.

</div>
