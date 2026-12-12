'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'platform.db');

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  pass_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('admin','trainer','trainee')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS specialties(
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, keywords TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS trainers(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  headline TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '', skills TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '', languages TEXT NOT NULL DEFAULT 'ar',
  hourly_rate INTEGER NOT NULL DEFAULT 300 CHECK(hourly_rate>=0), years_exp INTEGER NOT NULL DEFAULT 0,
  rating_sum INTEGER NOT NULL DEFAULT 0, rating_count INTEGER NOT NULL DEFAULT 0,
  hours_taught INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS trainer_specialties(
  trainer_id INTEGER NOT NULL REFERENCES trainers(user_id) ON DELETE CASCADE,
  specialty_id INTEGER NOT NULL REFERENCES specialties(id) ON DELETE CASCADE,
  PRIMARY KEY(trainer_id, specialty_id));
CREATE INDEX IF NOT EXISTS ix_ts_spec ON trainer_specialties(specialty_id, trainer_id);
CREATE TABLE IF NOT EXISTS availability(
  id INTEGER PRIMARY KEY, trainer_id INTEGER NOT NULL REFERENCES trainers(user_id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6), start_hour INTEGER NOT NULL CHECK(start_hour BETWEEN 0 AND 23),
  end_hour INTEGER NOT NULL CHECK(end_hour BETWEEN 1 AND 24), CHECK(end_hour>start_hour));
CREATE INDEX IF NOT EXISTS ix_av_tr ON availability(trainer_id, weekday);
CREATE TABLE IF NOT EXISTS bookings(
  id INTEGER PRIMARY KEY, trainer_id INTEGER NOT NULL REFERENCES trainers(user_id),
  trainee_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL, hour INTEGER NOT NULL CHECK(hour BETWEEN 0 AND 23),
  price INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'booked' CHECK(status IN('booked','completed','cancelled')),
  topic TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE UNIQUE INDEX IF NOT EXISTS ux_booking_slot ON bookings(trainer_id, day, hour) WHERE status<>'cancelled';
CREATE INDEX IF NOT EXISTS ix_bk_trainee ON bookings(trainee_id, day);
CREATE INDEX IF NOT EXISTS ix_bk_trainer ON bookings(trainer_id, day);
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  trainer_id INTEGER NOT NULL REFERENCES trainers(user_id), trainee_id INTEGER NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_rv_tr ON reviews(trainer_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_tr_rank ON trainers(active, rating_count);
`);

function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} throw e; }
}

const SPECIALTIES = [
  ['management', 'الإدارة', 'Management', 'إدارة قيادة فريق مشروع مشاريع pmp موارد بشرية استراتيجية تخطيط management leadership'],
  ['engineering', 'الهندسة', 'Engineering', 'هندسة مدني ميكانيكا كهرباء autocad معماري صناعي engineering'],
  ['technology', 'التكنولوجيا', 'Technology', 'برمجة تطوير ذكاء اصطناعي بايثون python امن سيبراني سحابة بيانات data programming cloud'],
  ['marketing', 'التسويق والمبيعات', 'Marketing & Sales', 'تسويق مبيعات اعلان سوشيال ميديا سيو براند marketing sales'],
  ['finance', 'المالية والمحاسبة', 'Finance', 'محاسبة مالية تمويل ضرائب استثمار ميزانية finance accounting'],
  ['languages', 'اللغات', 'Languages', 'انجليزي لغة ايلتس فرنسي الماني محادثة english ielts'],
  ['softskills', 'المهارات الشخصية', 'Soft Skills', 'تواصل عرض تقديمي مقابلات وقت تفاوض ثقة presentation communication'],
  ['design', 'التصميم', 'Design', 'تصميم جرافيك فوتوشوب ui ux هوية figma design']
];
{
  const ins = db.prepare('INSERT OR IGNORE INTO specialties(slug,name_ar,name_en,keywords) VALUES(?,?,?,?)');
  for (const s of SPECIALTIES) ins.run(...s);
}

module.exports = { db, tx, DB_FILE, DATA_DIR, SPECIALTIES };
