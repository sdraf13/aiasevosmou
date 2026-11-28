// Βάση SQLite (ενσωματωμένη στη Node.js 22+, χωρίς εξωτερικά πακέτα)
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { DB_FILE } = require('./config');

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new DatabaseSync(DB_FILE);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS members (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    email       TEXT NOT NULL UNIQUE,
    phone       TEXT NOT NULL,
    group_id    TEXT NOT NULL,
    active      INTEGER NOT NULL DEFAULT 1,
    unsub_token TEXT NOT NULL UNIQUE,
    consent_at  TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sent_log (
    member_id INTEGER NOT NULL,
    day       TEXT NOT NULL,       -- YYYY-MM-DD, ώρα Ελλάδας
    channel   TEXT NOT NULL,       -- email | sms
    status    TEXT NOT NULL,       -- sent | failed | dry-run
    detail    TEXT,
    at        TEXT NOT NULL,
    PRIMARY KEY (member_id, day, channel)
  );
  CREATE TABLE IF NOT EXISTS attendance (
    member_id INTEGER NOT NULL,
    day       TEXT NOT NULL,       -- YYYY-MM-DD
    group_id  TEXT NOT NULL,
    answer    TEXT NOT NULL,       -- yes | no | maybe
    at        TEXT NOT NULL,
    PRIMARY KEY (member_id, day)
  );
  CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

function getSetting(key) {
  const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return r ? r.value : null;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

const now = () => new Date().toISOString();

// Στήλες της πλήρους αίτησης (για βάσεις που φτιάχτηκαν πριν υπάρξουν).
// status: pending = περιμένει έγκριση, approved = μέλος, rejected = απορρίφθηκε.
// Οι παλιές εγγραφές θεωρούνται εγκεκριμένες.
{
  const cols = db.prepare('PRAGMA table_info(members)').all().map(c => c.name);
  if (!cols.includes('status')) db.exec("ALTER TABLE members ADD COLUMN status TEXT NOT NULL DEFAULT 'approved'");
  if (!cols.includes('details')) db.exec('ALTER TABLE members ADD COLUMN details TEXT');
}

// Νέα αίτηση. Αν υπάρχει ήδη αίτηση με το ίδιο email δεν αλλάζει τίποτα
// (για να μη μπορεί κάποιος να αλλάξει τα στοιχεία άλλου), εκτός αν είχε απορριφθεί.
function upsertMember({ name, email, phone, groupId, details }) {
  const existing = db.prepare('SELECT id, status FROM members WHERE email = ?').get(email);
  const json = details ? JSON.stringify(details) : null;
  if (existing && existing.status !== 'rejected') return { id: existing.id, exists: true, status: existing.status };
  if (existing) {
    db.prepare(`UPDATE members SET name = ?, phone = ?, group_id = ?, active = 1, status = 'pending', details = ?, consent_at = ?, updated_at = ? WHERE id = ?`)
      .run(name, phone, groupId, json, now(), now(), existing.id);
    return { id: existing.id, updated: true };
  }
  const token = crypto.randomBytes(16).toString('hex');
  const r = db.prepare(`INSERT INTO members (name, email, phone, group_id, unsub_token, consent_at, created_at, updated_at, status, details)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`)
    .run(name, email, phone, groupId, token, now(), now(), now(), json);
  return { id: Number(r.lastInsertRowid), updated: false };
}

function setMemberStatus(id, status) {
  db.prepare('UPDATE members SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), id);
}

function unsubscribe(token) {
  const r = db.prepare('UPDATE members SET active = 0, updated_at = ? WHERE unsub_token = ? AND active = 1').run(now(), token);
  return r.changes > 0;
}

function activeMembersOfGroup(groupId) {
  return db.prepare("SELECT * FROM members WHERE group_id = ? AND active = 1 AND status = 'approved' ORDER BY id").all(groupId);
}

function allMembers() {
  return db.prepare('SELECT id, name, email, phone, group_id, active, status, created_at FROM members ORDER BY group_id, name').all();
}

function alreadySent(memberId, day, channel) {
  const row = db.prepare('SELECT status FROM sent_log WHERE member_id = ? AND day = ? AND channel = ?').get(memberId, day, channel);
  return row && row.status !== 'failed';
}

function logSend(memberId, day, channel, status, detail) {
  db.prepare(`INSERT INTO sent_log (member_id, day, channel, status, detail, at) VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(member_id, day, channel) DO UPDATE SET status = excluded.status, detail = excluded.detail, at = excluded.at`)
    .run(memberId, day, channel, status, detail || null, now());
}

function memberByToken(token) {
  return db.prepare('SELECT * FROM members WHERE unsub_token = ?').get(token);
}

function setAttendance(memberId, day, groupId, answer) {
  db.prepare(`INSERT INTO attendance (member_id, day, group_id, answer, at) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(member_id, day) DO UPDATE SET answer = excluded.answer, group_id = excluded.group_id, at = excluded.at`)
    .run(memberId, day, groupId, answer, now());
}

// Όλα τα ενεργά μέλη του γκρουπ με την απάντησή τους (ή null) για τη μέρα
function attendanceFor(groupId, day) {
  return db.prepare(`SELECT m.id, m.name, a.answer FROM members m
                     LEFT JOIN attendance a ON a.member_id = m.id AND a.day = ?
                     WHERE m.group_id = ? AND m.active = 1 AND m.status = 'approved' ORDER BY m.name`).all(day, groupId);
}

module.exports = { db, getSetting, setSetting, setMemberStatus, memberByToken, setAttendance, attendanceFor, upsertMember, unsubscribe, activeMembersOfGroup, allMembers, alreadySent, logSend };
