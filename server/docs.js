// Τα στοιχεία της διαχείρισης: έγγραφα JSON ανά συλλογή, ό,τι ακριβώς κρατά και η εφαρμογή στο claude.ai.
// Εδώ είναι και οι λογαριασμοί των μελών, που δεν βγαίνουν ποτέ προς τον browser.
const crypto = require('node:crypto');
const { db } = require('./db');

const COLLECTIONS = ['settings', 'teams', 'venues', 'slots', 'events', 'athletes', 'coaches', 'tasks', 'msgs', 'roles', 'leads', 'ledger', 'budget', 'streams', 'att', 'catt', 'tpls', 'packs', 'mkt', 'spd', 'nps', 'stock', 'evals', 'train', 'camps', 'recur', 'reqs', 'notices', 'polls', 'votes', 'replies', 'rsvp', 'apps', 'news'];
db.exec(`
  CREATE TABLE IF NOT EXISTS docs (coll TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (coll, id));
  CREATE TABLE IF NOT EXISTS accounts (
    athlete_id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, hash TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 1,
    sent TEXT, created_at TEXT NOT NULL, last_login TEXT);
  CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, athlete_id TEXT NOT NULL, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS resets (token_hash TEXT PRIMARY KEY, athlete_id TEXT NOT NULL, expires INTEGER NOT NULL);
`);

let rev = Date.now(), cache = null;
const all = () => {
  if (cache) return cache;
  const o = Object.fromEntries(COLLECTIONS.map(c => [c, {}]));
  for (const r of db.prepare('SELECT coll, id, data FROM docs').all()) if (o[r.coll]) o[r.coll][r.id] = JSON.parse(r.data);
  return (cache = o);
};
const ID = /^[A-Za-z0-9_~.-]{1,120}$/;
function put(coll, id, data) {
  if (!COLLECTIONS.includes(coll) || !ID.test(id) || ['__proto__', 'constructor', 'prototype'].includes(id)) throw new Error('bad path');
  if (data == null) db.prepare('DELETE FROM docs WHERE coll = ? AND id = ?').run(coll, id);
  else {
    const j = JSON.stringify(data);
    if (typeof data !== 'object' || Array.isArray(data) || j.length > (coll === 'msgs' ? 1024 : 256) * 1024) throw new Error('bad data');
    db.prepare('INSERT INTO docs (coll, id, data) VALUES (?, ?, ?) ON CONFLICT(coll, id) DO UPDATE SET data = excluded.data').run(coll, id, j);
  }
  cache = null; rev++;
}
// Όλα ή τίποτα
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); cache = null; throw e; }
}
// Επαναφορά αντιγράφου: αντικαθιστά τις συλλογές που έχει το αρχείο. Οι αιτήσεις δεν χάνονται.
function restore(D) {
  const names = COLLECTIONS.filter(c => D[c] && typeof D[c] === 'object' && !(['apps', 'reqs', 'notices', 'polls', 'votes', 'replies', 'rsvp'].includes(c) && !Object.keys(D[c]).length));
  if (!names.includes('teams') || !names.includes('athletes')) throw new Error('Το αρχείο δεν είναι αντίγραφο της διαχείρισης.');
  let n = 0;
  tx(() => { for (const c of names) { db.prepare('DELETE FROM docs WHERE coll = ?').run(c); for (const [id, d] of Object.entries(D[c])) { put(c, id, d); n++; } } });
  return n;
}

// ---- λογαριασμοί
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const scrypt = (p, salt) => new Promise((ok, no) => crypto.scrypt(p, salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => e ? no(e) : ok(k)));
async function hash(p) { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + (await scrypt(p, s)).toString('hex'); }
async function verify(p, h) { const [s, k] = h.split(':'), b = Buffer.from(k, 'hex'); return crypto.timingSafeEqual(await scrypt(p, Buffer.from(s, 'hex')), b); }
const ABC = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // χωρίς 0/O, 1/l/i
const newPassword = () => Array.from({ length: 10 }, () => ABC[crypto.randomInt(ABC.length)]).join('');
const newToken = () => crypto.randomBytes(32).toString('hex');

module.exports = { db, all, put, tx, restore, COLLECTIONS, rev: () => rev, sha, hash, verify, newPassword, newToken };
