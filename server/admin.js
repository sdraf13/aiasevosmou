// Διαχείριση (μόνο με τον κωδικό ADMIN_PASSWORD), στο /admin:
//   Συνδρομές · Παίκτες · Πρόγραμμα · Παρουσίες · Email · Περίοδοι
//
// Κανόνας οφειλής (ανά αγωνιστική περίοδο): κάθε 1η του μήνα της περιόδου προστίθεται
// η μηνιαία συνδρομή (για όσους είναι ενεργοί εκείνον τον μήνα) και αφαιρούνται όλες οι
// πληρωμές της περιόδου που έγιναν πριν από εκείνη την ημερομηνία. Αρνητικό = προπληρωμή.
const crypto = require('node:crypto');
const { db, getSetting, setSetting, allMembers, setMemberStatus } = require('./db');
const { detailSections } = require('./application');
const { groupIds, GROUP_ID_RE, localNow, loadSchedule, sessionFor, DAY_NAMES } = require('./schedule');
const { sendEmail } = require('./notify');
const cfg = require('./config');

db.exec(`
  CREATE TABLE IF NOT EXISTS fee_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS fee_athletes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    group_id    TEXT NOT NULL,
    phone       TEXT,
    member_id   INTEGER UNIQUE,          -- σύνδεση με εγγραφή από τη σελίδα (members.id)
    start_month TEXT,                    -- YYYY-MM, κενό = από την αρχή
    end_month   TEXT,                    -- YYYY-MM, τελευταίος μήνας χρέωσης (κενό = χωρίς τέλος)
    notes       TEXT,
    created_at  TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS fee_payments (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    athlete_id INTEGER NOT NULL REFERENCES fee_athletes(id) ON DELETE CASCADE,
    month      TEXT NOT NULL,            -- YYYY-MM, ο μήνας που αφορά
    paid_on    TEXT NOT NULL,            -- YYYY-MM-DD
    amount     REAL NOT NULL,
    method     TEXT,
    notes      TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS fee_payments_athlete ON fee_payments(athlete_id);
  CREATE TABLE IF NOT EXISTS seasons (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    start_month TEXT NOT NULL,
    end_month   TEXT NOT NULL,
    fee         REAL NOT NULL,
    notes       TEXT
  );
  CREATE TABLE IF NOT EXISTS email_batches (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    subject  TEXT NOT NULL,
    body     TEXT NOT NULL,
    audience TEXT NOT NULL,
    total    INTEGER NOT NULL DEFAULT 0,
    sent     INTEGER NOT NULL DEFAULT 0,
    failed   INTEGER NOT NULL DEFAULT 0,
    dry_run  INTEGER NOT NULL DEFAULT 0,
    at       TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS email_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_id   INTEGER NOT NULL,
    athlete_id INTEGER,
    name       TEXT,
    email      TEXT NOT NULL,
    subject    TEXT NOT NULL,
    body       TEXT NOT NULL,
    status     TEXT NOT NULL,           -- sent | failed | dry-run
    detail     TEXT,
    at         TEXT NOT NULL
  );
`);
// Νέα στήλη email στους παίκτες (για βάσεις που φτιάχτηκαν πριν υπάρξει)
{
  const cols = db.prepare('PRAGMA table_info(fee_athletes)').all().map(c => c.name);
  if (!cols.includes('email')) db.exec('ALTER TABLE fee_athletes ADD COLUMN email TEXT');
  // Επίπεδο παίκτη (1 = πιο έμπειρος … όπως στη λίστα εγγραφών)
  if (!cols.includes('level')) db.exec('ALTER TABLE fee_athletes ADD COLUMN level INTEGER');
}

// Πρώτη περίοδος από τις παλιές ρυθμίσεις (ή 2026-27, 40€, Σεπ–Ιουν)
if (!db.prepare('SELECT COUNT(*) n FROM seasons').get().n) {
  const old = Object.fromEntries(db.prepare('SELECT key, value FROM fee_settings').all().map(r => [r.key, r.value]));
  const start = old.season_start || '2026-09', end = old.season_end || '2027-06';
  db.prepare('INSERT INTO seasons (name, start_month, end_month, fee) VALUES (?, ?, ?, ?)')
    .run(`${start.slice(0, 4)}-${end.slice(2, 4)}`, start, end, Number(old.fee || 40));
}
// Πρότυπο: την πρώτη φορά μπαίνουν 10 παίκτες «Όνομα 1…10», για να αλλάξουν με τα πραγματικά ονόματα
if (db.prepare('SELECT COUNT(*) n FROM fee_athletes').get().n === 0 && !db.prepare("SELECT 1 FROM fee_settings WHERE key = 'seeded'").get()) {
  const ins = db.prepare('INSERT INTO fee_athletes (name, group_id, created_at) VALUES (?, ?, ?)');
  ['GROUP1', 'GROUP1', 'GROUP1', 'GROUP2', 'GROUP2', 'GROUP2', 'GROUP3', 'GROUP3', 'GROUP4', 'GROUP4']
    .forEach((g, i) => ins.run(`Όνομα ${i + 1}`, g, new Date().toISOString()));
  db.prepare("INSERT INTO fee_settings (key, value) VALUES ('seeded', '1')").run();
}

const MONTHS = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
const METHODS = ['Μετρητά', 'Κάρτα', 'Τράπεζα', 'IRIS'];
const ANSWER_LABEL = { yes: 'Έρχεται', maybe: 'Ίσως', no: 'Όχι' };
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const monthLabel = m => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const fmtDay = d => d ? d.split('-').reverse().join('/') : '';
const fmtAt = iso => iso ? new Date(iso).toLocaleString('el-GR', { timeZone: 'Europe/Athens', dateStyle: 'short', timeStyle: 'short' }) : '';
const eur = n => `${Math.round(n * 100) / 100} €`.replace('.', ',');
const today = () => localNow('Europe/Athens').day;
const isActive = (a, month) => (!a.start_month || month >= a.start_month) && (!a.end_month || month <= a.end_month);

function seasonMonths(season) {
  const out = [];
  let [y, m] = season.start_month.split('-').map(Number);
  for (let i = 0; i < 36; i++) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (k > season.end_month) break;
    out.push(k);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}
const allSeasons = () => db.prepare('SELECT * FROM seasons ORDER BY start_month DESC').all();
// Τρέχουσα περίοδος: αυτή που διάλεξε ο διαχειριστής, αλλιώς αυτή που περιέχει τον σημερινό μήνα, αλλιώς η πιο πρόσφατη
function currentSeason() {
  const list = allSeasons(), chosen = Number(getSetting('active_season'));
  const m = today().slice(0, 7);
  return list.find(s => s.id === chosen) || list.find(s => s.start_month <= m && m <= s.end_month) || list[0];
}

// Λογαριασμός ενός παίκτη σε μία περίοδο
function ledger(a, payments, season, todayStr = today()) {
  const months = seasonMonths(season);
  const mine = payments.filter(p => p.athlete_id === a.id && months.includes(p.month));
  const paidBefore = day => mine.filter(p => p.paid_on < day).reduce((t, p) => t + p.amount, 0);
  const charged = upto => months.filter(m => m <= upto && isActive(a, m)).length * season.fee;
  const perMonth = months.map(m => {
    const ps = mine.filter(p => p.month === m);
    const paid = ps.reduce((t, p) => t + p.amount, 0);
    const due = isActive(a, m) ? season.fee : 0;
    const started = `${m}-01` <= todayStr;
    const state = due === 0 ? 'off' : paid >= due ? 'paid' : paid > 0 ? 'part' : started ? 'unpaid' : 'future';
    return { month: m, paid, due, state, dates: ps.map(p => p.paid_on).sort(), owedOn1st: charged(m) - paidBefore(`${m}-01`) };
  });
  const total = mine.reduce((t, p) => t + p.amount, 0);
  const unpaid = perMonth.filter(p => p.state === 'unpaid' || (p.state === 'part' && `${p.month}-01` <= todayStr)).map(p => ({ month: p.month, missing: p.due - p.paid }));
  return { perMonth, total, unpaid, owedNow: charged(todayStr.slice(0, 7)) - total, last: mine.map(p => p.paid_on).sort().pop() };
}

const byName = (x, y) => x.group_id.localeCompare(y.group_id) || x.name.localeCompare(y.name, 'el', { numeric: true });
const players = g => (g ? db.prepare('SELECT * FROM fee_athletes WHERE group_id = ?').all(g) : db.prepare('SELECT * FROM fee_athletes').all()).sort(byName);
const allPayments = () => db.prepare('SELECT * FROM fee_payments ORDER BY paid_on, id').all();
// Email και κινητό: από τον παίκτη ή από την εγγραφή του στη σελίδα
const memberById = id => id ? db.prepare('SELECT * FROM members WHERE id = ?').get(id) : null;
function contact(a) {
  const m = memberById(a.member_id);
  return { email: a.email || m?.email || '', phone: a.phone || (m ? '+' + m.phone : ''), member: m };
}

// ---------- HTML ----------
const STYLE = `<style>
main{max-width:1240px}
.tabs{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 18px}.tabs a{padding:6px 12px;border:1px solid var(--line);background:#fff;border-radius:4px;text-decoration:none;color:var(--navy)}
.tabs a.on{background:var(--navy);color:#fff;border-color:var(--navy)}
.main-tabs{border-bottom:2px solid var(--navy);padding-bottom:12px}.main-tabs a{font-weight:600}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 22px}
.card{background:#fff;border:1px solid var(--line);padding:10px 12px}.card b{display:block;font-size:1.3rem}
td.c,th.c{text-align:center;white-space:nowrap}td.n,th.n{text-align:right;white-space:nowrap}
.paid,.yes{background:#d8f0dc}.part,.maybe{background:#ffe3c2}.unpaid,.no{background:#fbd3d6}.off,.future{color:#aaa}
.debt{color:#a1121e;font-weight:700}.credit{color:#1d7a35;font-weight:700}
form.box{background:#fff;border:1px solid var(--line);padding:14px;margin:0 0 22px;display:flex;flex-wrap:wrap;gap:10px;align-items:end}
form.box label{display:flex;flex-direction:column;font-size:.85rem;color:var(--muted)}
form.box input,form.box select,form.box textarea{font:inherit;padding:6px 8px;border:1px solid var(--line);border-radius:3px;color:var(--navy)}
form.box .wide{flex:1 1 100%}
button{font:inherit;padding:7px 14px;border:0;border-radius:3px;background:var(--red);color:#fff;cursor:pointer}
button:disabled{background:#bbb;cursor:default}
button.ghost{background:none;color:var(--red);padding:0;text-decoration:underline}
h2{margin:28px 0 8px}.legend span{display:inline-block;padding:1px 8px;margin-right:6px}
.pill{display:inline-block;padding:1px 8px;border-radius:10px;font-size:.8rem;background:#eee}
.pill.sent{background:#d8f0dc}.pill.failed{background:#fbd3d6}.pill.dry-run{background:#fff3cd}
.week{display:grid;grid-template-columns:repeat(7,minmax(120px,1fr));gap:6px}
.week>div{background:#fff;border:1px solid var(--line);padding:8px;min-height:90px}.week h3{margin:0 0 6px;font-size:.85rem;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
.slot{background:var(--paper);border-left:3px solid var(--red);padding:4px 6px;margin:0 0 6px;font-size:.85rem}
.checks{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:4px 14px;max-height:260px;overflow:auto;background:var(--paper);padding:8px}
.checks label{flex-direction:row!important;gap:6px;align-items:center;color:var(--navy)!important}.checks .meta{margin:0}
dl.app{display:grid;grid-template-columns:minmax(140px,220px) 1fr;gap:6px 16px;background:#fff;border:1px solid var(--line);padding:12px 14px;margin:0 0 12px}dl.app dt{color:var(--muted)}dl.app dd{margin:0;white-space:pre-wrap}
.badge{display:inline-block;min-width:20px;padding:0 6px;border-radius:10px;background:var(--red);color:#fff;font-size:.75rem;text-align:center}
@media(max-width:560px){dl.app{grid-template-columns:1fr}dl.app dd{margin-bottom:8px}}
pre.mail{white-space:pre-wrap;background:#fff;border:1px solid var(--line);padding:12px;font:inherit}
</style>`;

const MAIN_TABS = [['/admin/fees', 'Συνδρομές'], ['/admin/players', 'Παίκτες'], ['/admin/schedule', 'Πρόγραμμα'],
  ['/admin/attendance', 'Παρουσίες'], ['/admin/email', 'Email'], ['/admin/seasons', 'Περίοδοι']];
const FEE_TABS = [['/admin/fees', 'Ανά μήνα'], ['/admin/fees?view=owed', 'Οφειλή 1η του μήνα'], ['/admin/fees/payments', 'Πληρωμές']];
const tabs = (list, active, cls = '') => `<nav class="tabs ${cls}">${list.map(([h, l]) => `<a href="${h}"${h === active ? ' class="on"' : ''}>${l}</a>`).join('')}</nav>`;
const groupFilter = (base, g) => `<nav class="tabs">${['', ...groupIds()].map(x =>
  `<a href="${base}${base.includes('?') ? '&' : '?'}g=${x}"${x === g ? ' class="on"' : ''}>${x || 'Όλα τα γκρουπ'}</a>`).join('')}</nav>`;
const opt = (v, l, sel) => `<option value="${v}"${String(v) === String(sel) ? ' selected' : ''}>${l}</option>`;
const money = n => n > 0 ? `<span class="debt">${eur(n)}</span>` : n < 0 ? `<span class="credit">${eur(n)}</span>` : '0 €';
const pickGroup = url => groupIds().includes(url.searchParams.get('g')) ? url.searchParams.get('g') : '';

const LEVELS = [1, 2, 3, 4, 5];
const levelOpts = sel => `<option value="">–</option>${LEVELS.map(l => opt(l, l, sel ?? '')).join('')}`;
const toLevel = v => { const n = Number(v); return LEVELS.includes(n) ? n : null; };
// Πόσοι παίκτες ανά επίπεδο
function levelSummary(list) {
  if (!list.length) return '';
  const cnt = new Map();
  for (const a of list) cnt.set(a.level ?? '–', (cnt.get(a.level ?? '–') || 0) + 1);
  return `<p class="meta">Ανά επίπεδο: ${[...cnt].sort((x, y) => String(x[0]).localeCompare(String(y[0]))).map(([l, n]) => `<span class="pill">${l === '–' ? 'χωρίς' : 'επ. ' + l}: ${n}</span>`).join(' ')}</p>`;
}
// Ανάγνωση επικόλλησης από Excel (στήλες χωρισμένες με tab).
// «G1», «G 2», «GROUP3» σε κελί = αρχή γκρουπ· οι επόμενες γραμμές με όνομα ανήκουν σε αυτό.
const normName = n => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleUpperCase('el').replace(/\s+/g, ' ').trim();
function parseRoster(text) {
  const rows = [], groupOf = c => { const m = /^\s*(?:G|GROUP|ΓΚΡΟΥΠ)\s*(\d{1,2})\s*$/i.exec(c); return m ? `GROUP${Number(m[1])}` : null; };
  let group = null;
  for (const line of String(text).split(/\r?\n/)) {
    const cells = line.split(/\t|\s{3,}|;/).map(c => c.trim()).filter(Boolean);
    if (!cells.length) continue;
    const g = cells.map(groupOf).find(Boolean);
    const named = cells.find(c => /[A-Za-zΑ-Ωα-ωΆ-ώ]{2}/.test(c) && !groupOf(c) && !/^(ΟΝΟΜΑΤΕΠΩΝΥΜΟ|ΟΝΟΜΑ|ΕΠΙΠΕΔΟ|ΓΚΡΟΥΠ)$/i.test(normName(c)));
    if (g && !named) { group = g; continue; }
    if (!named) continue;
    const idx = cells.indexOf(named), after = cells.slice(idx + 1).find(c => /^\d$/.test(c));
    rows.push({ name: named.replace(/\s+/g, ' ').slice(0, 80), group: g || group, level: toLevel(after) });
  }
  return rows;
}

module.exports = function createAdmin({ page, send, esc, parseBody, attendanceBlock }) {
  function out(res, title, mainTab, inner, msg, subTabs) {
    const s = currentSeason();
    const pending = db.prepare("SELECT COUNT(*) n FROM members WHERE status = 'pending'").get().n;
    const mainTabs = MAIN_TABS.map(([h, l]) => [h, h === '/admin/players' && pending ? `${l} <span class="badge">${pending}</span>` : l]);
    send(res, 200, page(title, `${STYLE}<h1>Διαχείριση</h1>
<p class="meta">Αγωνιστική περίοδος: <b>${esc(s.name)}</b> · <a href="/admin/seasons">αλλαγή</a></p>
${tabs(mainTabs, mainTab, 'main-tabs')}${subTabs || ''}${msg ? `<p class="msg">${esc(msg)}</p>` : ''}${inner}`));
  }
  const back = (res, to) => send(res, 303, '', 'text/plain', { location: to.replace(/[^\x00-\x7f]/g, encodeURIComponent) });

  function paymentForm(season, list, preset = {}) {
    const t = today(), months = seasonMonths(season);
    const curMonth = months.includes(t.slice(0, 7)) ? t.slice(0, 7) : months[0];
    const who = preset.athleteId
      ? `<input type="hidden" name="athlete_id" value="${preset.athleteId}">`
      : `<label>Παίκτης<select name="athlete_id" required><option value="">Διάλεξε…</option>${groupIds().map(g =>
          `<optgroup label="${g}">${list.filter(a => a.group_id === g).map(a => opt(a.id, esc(a.name))).join('')}</optgroup>`).join('')}</select></label>`;
    return `<form class="box" method="post" action="/admin/fees/payments/add">
${who}<input type="hidden" name="season" value="${season.id}">
<label>Μήνας που αφορά<select name="month">${months.map(m => opt(m, monthLabel(m), preset.month || curMonth)).join('')}</select></label>
<label>Μήνες μαζί<input type="number" name="count" value="1" min="1" max="12" style="width:70px"></label>
<label>Ημ/νία πληρωμής<input type="date" name="paid_on" value="${t}" required></label>
<label>Ποσό ανά μήνα (€)<input type="number" name="amount" value="${season.fee}" step="0.01" min="0" style="width:90px" required></label>
<label>Τρόπος<select name="method">${METHODS.map(m => opt(m, m)).join('')}</select></label>
<label>Σημείωση<input name="notes" maxlength="200"></label>
<input type="hidden" name="back" value="${esc(preset.back || '')}">
<button>Καταχώριση πληρωμής</button></form>`;
  }

  // ---------- Συνδρομές ----------
  function feesOverview(res, url) {
    const season = currentSeason(), months = seasonMonths(season), t = today();
    const g = pickGroup(url), owedView = url.searchParams.get('view') === 'owed';
    const all = players(''), list = g ? all.filter(a => a.group_id === g) : all, pays = allPayments();
    const rows = list.map(a => ({ a, l: ledger(a, pays, season, t) }));
    const sumGroup = grp => {
      const r = rows.filter(x => !grp || x.a.group_id === grp);
      return { n: r.length, debtors: r.filter(x => x.l.owedNow > 0).length, owed: r.reduce((s, x) => s + Math.max(0, x.l.owedNow), 0), paid: r.reduce((s, x) => s + x.l.total, 0) };
    };
    const tot = sumGroup('');
    const cards = `<div class="cards">
<div class="card">Παίκτες<b>${tot.n}</b></div><div class="card">Χρωστάνε σήμερα<b>${tot.debtors}</b></div>
<div class="card">Σύνολο οφειλών<b>${eur(tot.owed)}</b></div><div class="card">Εισπράξεις περιόδου<b>${eur(tot.paid)}</b></div></div>`;
    const head = `<tr><th>Παίκτης</th><th>Γκρουπ</th>${months.map(m => `<th class="c">${owedView ? '1/' + Number(m.slice(5)) + '/' + m.slice(2, 4) : monthLabel(m)}</th>`).join('')}<th class="n">Οφειλή σήμερα</th></tr>`;
    const body = rows.map(({ a, l }) => `<tr><td><a href="/admin/player?id=${a.id}">${esc(a.name)}</a></td><td>${a.group_id}</td>${l.perMonth.map(p => owedView
      ? `<td class="n">${money(p.owedOn1st)}</td>`
      : `<td class="c ${p.state}" title="${p.paid ? eur(p.paid) : ''}">${p.dates.length ? p.dates.map(d => fmtDay(d).slice(0, 5)).join(', ') : p.state === 'off' ? '–' : ''}</td>`).join('')}<td class="n">${money(l.owedNow)}</td></tr>`).join('');
    const legend = owedView
      ? '<p class="meta">Υπόλοιπο την 1η κάθε μήνα: η συνδρομή του μήνα μαζί με ό,τι χρωστούσε από πριν, μείον όσα πλήρωσε πριν από εκείνη τη μέρα. Πράσινο αρνητικό = έχει πληρώσει μπροστά.</p>'
      : '<p class="meta legend">Σε κάθε κελί η ημερομηνία πληρωμής. <span class="paid">εξοφλημένος</span><span class="part">μερική πληρωμή</span><span class="unpaid">απλήρωτος</span><span class="off">– δεν χρεώνεται</span></p>';
    const groupsTable = `<h2>Ανά γκρουπ</h2><div class="scroll"><table><tr><th>Γκρουπ</th><th class="n">Παίκτες</th><th class="n">Χρωστάνε</th><th class="n">Οφειλή σήμερα</th><th class="n">Εισπράξεις</th></tr>${groupIds().map(x => {
      const r = sumGroup(x); return `<tr><td>${x}</td><td class="n">${r.n}</td><td class="n">${r.debtors}</td><td class="n">${eur(r.owed)}</td><td class="n">${eur(r.paid)}</td></tr>`; }).join('')}</table></div>`;
    const active = owedView ? '/admin/fees?view=owed' : '/admin/fees';
    out(res, 'Συνδρομές', '/admin/fees', `
${groupFilter(active, g)}
${cards}
${list.length ? paymentForm(season, all, { back: url.pathname + url.search }) : '<p class="msg">Δεν υπάρχουν παίκτες ακόμα. Πρόσθεσέ τους από την καρτέλα <a href="/admin/players">Παίκτες</a>.</p>'}
${legend}
<div class="scroll"><table>${head}${body}</table></div>
${g ? '' : groupsTable}`, url.searchParams.get('ok'), tabs(FEE_TABS, active));
  }

  function paymentsPage(res, url) {
    const g = pickGroup(url), season = currentSeason(), months = seasonMonths(season);
    const rows = db.prepare(`SELECT p.*, a.name, a.group_id FROM fee_payments p JOIN fee_athletes a ON a.id = p.athlete_id
      WHERE p.month BETWEEN ? AND ? ${g ? 'AND a.group_id = ?' : ''} ORDER BY p.paid_on DESC, p.id DESC`).all(months[0], months.at(-1), ...(g ? [g] : []));
    out(res, 'Πληρωμές', '/admin/fees', `
${groupFilter('/admin/fees/payments', g)}
<p><a href="/admin/fees/payments.csv">Λήψη όλων των πληρωμών σε CSV (Excel)</a></p>
<div class="scroll"><table><tr><th>Ημ/νία</th><th>Παίκτης</th><th>Γκρουπ</th><th>Μήνας</th><th class="n">Ποσό</th><th>Τρόπος</th><th>Σημείωση</th><th></th></tr>
${rows.map(p => `<tr><td>${fmtDay(p.paid_on)}</td><td><a href="/admin/player?id=${p.athlete_id}">${esc(p.name)}</a></td><td>${p.group_id}</td><td>${monthLabel(p.month)}</td><td class="n">${eur(p.amount)}</td><td>${esc(p.method)}</td><td>${esc(p.notes)}</td>
<td>${delPaymentBtn(p.id, '/admin/fees/payments')}</td></tr>`).join('') || '<tr><td colspan="8" class="meta">Καμία πληρωμή σε αυτή την περίοδο.</td></tr>'}
</table></div>`, url.searchParams.get('ok'), tabs(FEE_TABS, '/admin/fees/payments'));
  }
  const delPaymentBtn = (id, backTo) => `<form method="post" action="/admin/fees/payments/delete" onsubmit="return confirm('Διαγραφή πληρωμής;')"><input type="hidden" name="id" value="${id}"><input type="hidden" name="back" value="${backTo}"><button class="ghost">διαγραφή</button></form>`;

  function paymentsCsv(res) {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = db.prepare(`SELECT p.*, a.name, a.group_id FROM fee_payments p JOIN fee_athletes a ON a.id = p.athlete_id ORDER BY p.paid_on, p.id`).all();
    const csv = '﻿' + [['Ημ/νία', 'Παίκτης', 'Γκρουπ', 'Μήνας', 'Ποσό', 'Τρόπος', 'Σημείωση'].map(q).join(';')]
      .concat(rows.map(p => [fmtDay(p.paid_on), p.name, p.group_id, monthLabel(p.month), String(p.amount).replace('.', ','), p.method, p.notes].map(q).join(';'))).join('\r\n');
    send(res, 200, csv, 'text/csv; charset=utf-8', { 'content-disposition': 'attachment; filename="aias-pliromes.csv"' });
  }

  // ---------- Παίκτες ----------
  function attendanceStats(memberId) {
    if (!memberId) return null;
    const rows = db.prepare('SELECT answer FROM attendance WHERE member_id = ?').all(memberId);
    return { yes: rows.filter(r => r.answer === 'yes').length, total: rows.length };
  }

  function playersPage(res, url) {
    const g = pickGroup(url), list = players(g), season = currentSeason(), pays = allPayments();
    const unlinked = db.prepare('SELECT COUNT(*) n FROM members WHERE active = 1 AND status = \'approved\' AND id NOT IN (SELECT member_id FROM fee_athletes WHERE member_id IS NOT NULL)').get().n;
    const pend = db.prepare("SELECT * FROM members WHERE status = 'pending' ORDER BY created_at").all();
    const pendHtml = pend.length ? `<h2>Αιτήσεις σε αναμονή (${pend.length})</h2>
<div class="scroll"><table><tr><th>Όνομα</th><th>Γκρουπ</th><th>Κινητό</th><th>Email</th><th>Ημ/νία αίτησης</th><th></th></tr>
${pend.map(m => `<tr><td><a href="/admin/application?id=${m.id}">${esc(m.name)}</a></td><td>${m.group_id}</td><td>+${esc(m.phone)}</td><td>${esc(m.email)}</td><td>${fmtAt(m.created_at)}</td><td><a href="/admin/application?id=${m.id}">Έλεγχος →</a></td></tr>`).join('')}
</table></div><h2>Παίκτες</h2>` : '';
    out(res, 'Παίκτες', '/admin/players', `${pendHtml}
${groupFilter('/admin/players', g)}
${levelSummary(list)}
<div class="scroll"><table><tr><th>Παίκτης</th><th>Γκρουπ</th><th class="c">Επίπεδο</th><th>Κινητό</th><th>Email</th><th>Ανεξόφλητες δόσεις (${esc(season.name)})</th><th class="n">Οφειλή σήμερα</th><th class="n">Παρουσίες</th></tr>
${list.map(a => {
  const c = contact(a), l = ledger(a, pays, season), st = attendanceStats(a.member_id);
  return `<tr><td><a href="/admin/player?id=${a.id}">${esc(a.name)}</a></td><td>${a.group_id}</td><td class="c">${a.level ?? '–'}</td><td>${esc(c.phone)}</td><td>${esc(c.email)}</td>
<td>${l.unpaid.length ? l.unpaid.map(u => `<span class="pill">${monthLabel(u.month)}${u.missing < season.fee ? ' (' + eur(u.missing) + ')' : ''}</span>`).join(' ') : '<span class="meta">καμία</span>'}</td>
<td class="n">${money(l.owedNow)}</td><td class="n">${st ? `${st.yes}/${st.total}` : '–'}</td></tr>`; }).join('') || '<tr><td colspan="8" class="meta">Κανένας παίκτης.</td></tr>'}
</table></div>
<p class="meta">Παρουσίες: πόσες φορές απάντησε «Έρχομαι» στο poll, από όσες απάντησε. Φαίνονται για όσους έχουν γραφτεί από τη σελίδα.</p>
<h2>Προσθήκη παικτών</h2>
<form class="box" method="post" action="/admin/players/add">
<label style="flex:1 1 320px">Ονόματα (ένα σε κάθε γραμμή)<textarea name="names" rows="5" required placeholder="Γιώργος Παπαδόπουλος&#10;Μαρία Νικολάου"></textarea></label>
<label>Γκρουπ<select name="group">${groupIds().map(x => opt(x, x, g)).join('')}</select></label>
<label>Επίπεδο<select name="level">${levelOpts('')}</select></label>
<button>Προσθήκη</button></form>
<h2>Εισαγωγή από Excel</h2>
<form class="box" method="post" action="/admin/players/paste">
<p class="meta wide" style="margin:0">Άνοιξε τη λίστα εγγραφών στο Excel, επίλεξε τις στήλες με τα γκρουπ, τα ονόματα και το επίπεδο (μαζί με τις γραμμές «G1 · ΟΝΟΜΑΤΕΠΩΝΥΜΟ»), αντιγραφή και επικόλληση εδώ.
Κάθε γραμμή «G1», «G2»… αλλάζει το γκρουπ για τα ονόματα που ακολουθούν. Δουλεύει και με τρεις στήλες ανά γραμμή: Όνομα · Γκρουπ · Επίπεδο.
Όσοι υπάρχουν ήδη με το ίδιο όνομα δεν διπλασιάζονται: τους αλλάζει γκρουπ και επίπεδο.</p>
<label class="wide">Επικόλληση<textarea name="data" rows="8" required placeholder="G1&#9;ΟΝΟΜΑΤΕΠΩΝΥΜΟ&#9;ΕΠΙΠΕΔΟ&#10;1&#9;ΠΑΠΑΔΟΠΟΥΛΟΣ ΓΙΩΡΓΟΣ&#9;1&#10;2&#9;ΝΙΚΟΛΑΟΥ ΜΑΡΙΑ&#9;2&#10;G2&#9;ΟΝΟΜΑΤΕΠΩΝΥΜΟ&#10;1&#9;…"></textarea></label>
<label>Χρεώνονται από<select name="start_month"><option value="">αρχή της περιόδου</option>${seasonMonths(season).map(m => opt(m, monthLabel(m))).join('')}</select></label>
<label>Τελευταίος μήνας χρέωσης<select name="end_month"><option value="">τέλος της περιόδου</option>${seasonMonths(season).map(m => opt(m, monthLabel(m))).join('')}</select></label>
<label style="flex-direction:row;gap:6px;align-items:center"><input type="checkbox" name="drop_template" value="1" checked> Διαγραφή των «Όνομα 1…10» χωρίς πληρωμές</label>
<button>Εισαγωγή</button></form>
<form class="box" method="post" action="/admin/players/import">
<span>Εγγεγραμμένοι από τη σελίδα που δεν είναι ακόμα στη λίστα: <b>${unlinked}</b></span>
<button${unlinked ? '' : ' disabled'}>Πρόσθεσέ τους</button></form>
<p><a href="/admin/members.csv">Λήψη εγγραφών της σελίδας σε CSV</a></p>`, url.searchParams.get('ok'));
  }

  function playerPage(res, url) {
    const a = db.prepare('SELECT * FROM fee_athletes WHERE id = ?').get(Number(url.searchParams.get('id')));
    if (!a) return out(res, 'Παίκτης', '/admin/players', '<p>Ο παίκτης δεν βρέθηκε.</p>');
    const season = currentSeason(), seasons = allSeasons(), pays = db.prepare('SELECT * FROM fee_payments WHERE athlete_id = ? ORDER BY paid_on, id').all(a.id);
    const l = ledger(a, pays, season), c = contact(a), self = `/admin/player?id=${a.id}`;
    const allMonths = [...new Set(seasons.flatMap(seasonMonths))].sort();
    const monthOpts = sel => `<option value="">–</option>${allMonths.map(m => opt(m, monthLabel(m), sel)).join('')}`;
    const perSeason = seasons.map(s => ({ s, l: ledger(a, pays, s) })).filter(x => x.l.total || x.l.unpaid.length);
    const att = a.member_id ? db.prepare('SELECT day, answer FROM attendance WHERE member_id = ? ORDER BY day DESC LIMIT 30').all(a.member_id) : [];
    const mails = db.prepare('SELECT * FROM email_log WHERE athlete_id = ? ORDER BY id DESC LIMIT 50').all(a.id);
    const reminders = a.member_id ? db.prepare("SELECT day, channel, status FROM sent_log WHERE member_id = ? ORDER BY day DESC LIMIT 20").all(a.member_id) : [];
    out(res, a.name, '/admin/players', `
<h2>${esc(a.name)} · ${a.group_id}${a.level != null ? ` · επίπεδο ${a.level}` : ''}</h2>
<div class="cards">
<div class="card">Οφειλή σήμερα (${esc(season.name)})<b>${money(l.owedNow)}</b></div>
<div class="card">Πλήρωσε στην περίοδο<b>${eur(l.total)}</b></div>
<div class="card">Κινητό<b style="font-size:1rem">${esc(c.phone) || '–'}</b></div>
<div class="card">Email<b style="font-size:1rem;word-break:break-all">${esc(c.email) || '–'}</b></div></div>

${c.member?.details ? `<h2>Στοιχεία αίτησης</h2>${appDetails(JSON.parse(c.member.details))}` : ''}
<h2>Ανεξόφλητες δόσεις ανά περίοδο</h2>
<div class="scroll"><table><tr><th>Περίοδος</th><th>Ανεξόφλητοι μήνες</th><th class="n">Πλήρωσε</th><th class="n">Οφειλή</th></tr>
${perSeason.map(({ s, l: x }) => `<tr><td>${esc(s.name)}</td><td>${x.unpaid.length ? x.unpaid.map(u => `<span class="pill">${monthLabel(u.month)} · ${eur(u.missing)}</span>`).join(' ') : '<span class="meta">καμία</span>'}</td><td class="n">${eur(x.total)}</td><td class="n">${money(x.owedNow)}</td></tr>`).join('') || '<tr><td colspan="4" class="meta">Καμία κίνηση ακόμα.</td></tr>'}
</table></div>

<h2>Πληρωμή · ${esc(season.name)}</h2>
${paymentForm(season, [], { athleteId: a.id, back: self })}
<div class="scroll"><table><tr><th>Μήνας</th><th class="c">Πότε πλήρωσε</th><th class="n">Πλήρωσε</th><th class="n">Οφειλή την 1η</th></tr>
${l.perMonth.map(p => `<tr><td>${monthLabel(p.month)}</td><td class="c ${p.state}">${p.dates.map(fmtDay).join(', ') || (p.state === 'off' ? 'δεν χρεώνεται' : '')}</td><td class="n">${p.paid ? eur(p.paid) : ''}</td><td class="n">${money(p.owedOn1st)}</td></tr>`).join('')}
</table></div>

<h2>Όλες οι πληρωμές</h2>
<div class="scroll"><table><tr><th>Ημ/νία</th><th>Μήνας</th><th class="n">Ποσό</th><th>Τρόπος</th><th>Σημείωση</th><th></th></tr>
${pays.slice().reverse().map(p => `<tr><td>${fmtDay(p.paid_on)}</td><td>${monthLabel(p.month)}</td><td class="n">${eur(p.amount)}</td><td>${esc(p.method)}</td><td>${esc(p.notes)}</td><td>${delPaymentBtn(p.id, self)}</td></tr>`).join('') || '<tr><td colspan="6" class="meta">Καμία πληρωμή.</td></tr>'}
</table></div>

<h2>Παρουσίες</h2>
${a.member_id ? (att.length ? `<div class="scroll"><table><tr><th>Ημέρα</th><th>Απάντηση</th></tr>${att.map(x => `<tr><td>${fmtDay(x.day)}</td><td class="${x.answer}">${ANSWER_LABEL[x.answer]}</td></tr>`).join('')}</table></div>` : '<p class="meta">Δεν έχει απαντήσει ακόμα σε poll.</p>')
  : '<p class="meta">Δεν είναι συνδεδεμένος με εγγραφή της σελίδας, οπότε δεν παίρνει υπενθυμίσεις ούτε poll.</p>'}

<h2>Email που του στάλθηκαν</h2>
<div class="scroll"><table><tr><th>Πότε</th><th>Θέμα</th><th>Κατάσταση</th></tr>
${mails.map(m => `<tr><td>${fmtAt(m.at)}</td><td><a href="/admin/email/batch?id=${m.batch_id}">${esc(m.subject)}</a></td><td><span class="pill ${m.status}">${m.status}</span></td></tr>`).join('')}
${reminders.map(r => `<tr><td>${fmtDay(r.day)}</td><td>Υπενθύμιση προπόνησης (${r.channel === 'sms' ? 'SMS' : 'email'})</td><td><span class="pill ${r.status}">${r.status}</span></td></tr>`).join('')}
${mails.length || reminders.length ? '' : '<tr><td colspan="3" class="meta">Κανένα.</td></tr>'}
</table></div>

<h2>Στοιχεία</h2>
<form class="box" method="post" action="/admin/players/save"><input type="hidden" name="id" value="${a.id}">
<label>Ονοματεπώνυμο<input name="name" value="${esc(a.name)}" required maxlength="80"></label>
<label>Γκρουπ<select name="group">${[...new Set([...groupIds(), a.group_id])].map(x => opt(x, x, a.group_id)).join('')}</select></label>
<label>Επίπεδο<select name="level">${levelOpts(a.level)}</select></label>
<label>Κινητό<input name="phone" value="${esc(a.phone)}" maxlength="30" placeholder="${c.member ? '+' + esc(c.member.phone) : ''}"></label>
<label>Email<input type="email" name="email" value="${esc(a.email)}" maxlength="120" placeholder="${c.member ? esc(c.member.email) : ''}"></label>
<label>Χρεώνεται από<select name="start_month">${monthOpts(a.start_month)}</select></label>
<label>Τελευταίος μήνας<select name="end_month">${monthOpts(a.end_month)}</select></label>
<label class="wide">Σημειώσεις<input name="notes" value="${esc(a.notes)}" maxlength="300"></label>
<button>Αποθήκευση</button></form>
${c.member ? `<p class="meta">Συνδεδεμένος με την εγγραφή της σελίδας (${esc(c.member.email)}). Κενό κινητό ή email εδώ = χρησιμοποιούνται της εγγραφής.</p>` : ''}
<form method="post" action="/admin/players/delete" onsubmit="return confirm('Να διαγραφεί ο παίκτης μαζί με όλες τις πληρωμές του;')"><input type="hidden" name="id" value="${a.id}"><button class="ghost">Διαγραφή παίκτη</button></form>`, url.searchParams.get('ok'));
  }

  const appDetails = d => detailSections(d).map(([title, rows]) =>
    `<h3 style="margin:16px 0 6px">${title}</h3><dl class="app">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v) || '–'}</dd>`).join('')}</dl>`).join('');

  function applicationView(res, url) {
    const m = db.prepare('SELECT * FROM members WHERE id = ?').get(Number(url.searchParams.get('id')));
    if (!m) return out(res, 'Αίτηση', '/admin/players', '<p>Η αίτηση δεν βρέθηκε.</p>');
    const player = db.prepare('SELECT id FROM fee_athletes WHERE member_id = ?').get(m.id);
    const label = { pending: 'Σε αναμονή', approved: 'Εγκεκριμένη', rejected: 'Απορρίφθηκε' }[m.status] || m.status;
    const btn = (action, text, cls = '') => `<form method="post" action="/admin/applications/${action}" style="display:inline"><input type="hidden" name="id" value="${m.id}"><button${cls ? ` class="${cls}"` : ''}>${text}</button></form>`;
    out(res, 'Αίτηση', '/admin/players', `
<p><a href="/admin/players">← Παίκτες</a></p>
<h2>Αίτηση: ${esc(m.name)} · ${m.group_id}</h2>
<p class="meta">Υποβλήθηκε ${fmtAt(m.created_at)} · Κατάσταση: <b>${label}</b>${player ? ` · <a href="/admin/player?id=${player.id}">καρτέλα παίκτη</a>` : ''}</p>
${m.status === 'pending' ? `<p style="display:flex;gap:16px;align-items:center">${btn('approve', 'Έγκριση')} ${btn('reject', 'Απόρριψη', 'ghost')}</p>
<p class="meta">Με την έγκριση γίνεται μέλος: μπαίνει στη λίστα παικτών (για συνδρομές) και αρχίζει να παίρνει υπενθυμίσεις.</p>` : ''}
${m.details ? appDetails(JSON.parse(m.details)) : '<p class="meta">Εγγραφή από την παλιά φόρμα, μόνο με όνομα, email και κινητό.</p>'}`, url.searchParams.get('ok'));
  }

  // ---------- Πρόγραμμα ----------
  function schedulePage(res, url) {
    const sc = loadSchedule();
    const week = [1, 2, 3, 4, 5, 6, 7].map(d => {
      const slots = sc.groups.flatMap(g => g.sessions.filter(s => s.day === d).map(s => ({ g: g.id, ...s }))).sort((x, y) => x.start.localeCompare(y.start));
      return `<div><h3>${DAY_NAMES[d]}</h3>${slots.map(s => `<div class="slot"><b>${s.g}</b><br>${esc(s.start)}${s.end ? '–' + esc(s.end) : ''}<br>${esc(sc.courts[s.court] || s.court)}</div>`).join('') || '<span class="meta">–</span>'}</div>`;
    }).join('');
    const courtOpts = sel => Object.entries(sc.courts).map(([k, v]) => opt(k, esc(v), sel)).join('');
    const dayOpts = sel => [1, 2, 3, 4, 5, 6, 7].map(d => opt(d, DAY_NAMES[d], sel)).join('');
    const ps = players('');
    const groupsHtml = sc.groups.map(g => { const mine = ps.filter(a => a.group_id === g.id); return `
<h2>${esc(g.id)} <span class="meta">(<a href="/admin/players?g=${encodeURIComponent(g.id)}">${mine.length} παίκτες</a>)</span></h2>
${levelSummary(mine)}
<div class="scroll"><table><tr><th>Μέρα</th><th>Ώρα</th><th>Γήπεδο</th><th></th></tr>
${g.sessions.map((s, i) => `<tr><td>${DAY_NAMES[s.day]}</td><td>${esc(s.start)}${s.end ? '–' + esc(s.end) : ''}</td><td>${esc(sc.courts[s.court] || s.court)}</td>
<td><form method="post" action="/admin/schedule/delete" onsubmit="return confirm('Διαγραφή προπόνησης;')"><input type="hidden" name="group" value="${g.id}"><input type="hidden" name="i" value="${i}"><button class="ghost">διαγραφή</button></form></td></tr>`).join('') || '<tr><td colspan="4" class="meta">Καμία προπόνηση.</td></tr>'}
</table></div>
<form class="box" method="post" action="/admin/schedule/add"><input type="hidden" name="group" value="${g.id}">
<label>Μέρα<select name="day">${dayOpts(1)}</select></label>
<label>Από<input type="time" name="start" value="20:00" required></label>
<label>Έως<input type="time" name="end" value="22:00"></label>
<label>Γήπεδο<select name="court">${courtOpts()}</select></label>
<button>Προσθήκη στο ${esc(g.id)}</button></form>
${mine.length ? '' : `<form method="post" action="/admin/schedule/group-delete" onsubmit="return confirm('Διαγραφή του γκρουπ ${esc(g.id)} και των προπονήσεών του;')"><input type="hidden" name="group" value="${esc(g.id)}"><button class="ghost">Διαγραφή γκρουπ ${esc(g.id)}</button></form>`}`; }).join('');
    out(res, 'Πρόγραμμα', '/admin/schedule', `
<h2>Εβδομάδα</h2>
<div class="scroll"><div class="week">${week}</div></div>
<form class="box" method="post" action="/admin/schedule/reminder" style="margin-top:18px">
<label>Ώρα πρωινής υπενθύμισης<input type="time" name="time" value="${esc(sc.reminderTime || '09:00')}" required></label>
<button>Αποθήκευση</button></form>
${groupsHtml}
<h2>Νέο γκρουπ</h2>
<form class="box" method="post" action="/admin/schedule/group-add">
<label>Όνομα (λατινικά/ελληνικά, χωρίς κενά)<input name="group" required maxlength="20" pattern="[A-Za-z0-9Α-Ωα-ωΆ-Ώά-ώ_\-]+" placeholder="π.χ. GROUP6"></label>
<button>Προσθήκη γκρουπ</button></form>
<p class="meta">Οι αλλαγές ισχύουν αμέσως: στη δημόσια σελίδα, στις υπενθυμίσεις και στα poll.</p>`, url.searchParams.get('ok'));
  }

  // ---------- Παρουσίες ----------
  function attendancePage(res, url) {
    const sc = loadSchedule(), members = allMembers();
    const day = DAY_RE.test(url.searchParams.get('d') || '') ? url.searchParams.get('d') : localNow(sc.timezone || 'Europe/Athens').day;
    const g = pickGroup(url) || groupIds()[0];
    const dayBlocks = groupIds().map(x => {
      const s = sessionFor(sc, x, day), n = members.filter(m => m.group_id === x && m.active && m.status === 'approved').length;
      return `<h2>${x} <span class="meta">(${n} μέλη)</span></h2>` +
        (s ? `<p class="meta">${esc(s.start)}${s.end ? '–' + esc(s.end) : ''} · ${esc(s.courtName)}</p>${attendanceBlock(x, day)}` : '<p class="meta">Χωρίς προπόνηση αυτή τη μέρα.</p>');
    }).join('');
    // Ιστορικό: οι τελευταίες 12 μέρες με απαντήσεις για το γκρουπ
    const days = db.prepare('SELECT DISTINCT day FROM attendance WHERE group_id = ? ORDER BY day DESC LIMIT 12').all(g).map(r => r.day).reverse();
    const ms = members.filter(m => m.group_id === g && m.active && m.status === 'approved');
    const answers = new Map(db.prepare(`SELECT member_id, day, answer FROM attendance WHERE group_id = ?`).all(g).map(r => [`${r.member_id}|${r.day}`, r.answer]));
    const hist = days.length ? `<div class="scroll"><table><tr><th>Μέλος</th>${days.map(d => `<th class="c">${fmtDay(d).slice(0, 5)}</th>`).join('')}<th class="n">Ήρθε</th></tr>
${ms.map(m => { const row = days.map(d => answers.get(`${m.id}|${d}`)); return `<tr><td>${esc(m.name)}</td>${row.map(a => `<td class="c ${a || ''}">${a ? ANSWER_LABEL[a] : ''}</td>`).join('')}<td class="n">${row.filter(a => a === 'yes').length}/${days.length}</td></tr>`; }).join('')}
</table></div>` : '<p class="meta">Δεν υπάρχουν απαντήσεις ακόμα για αυτό το γκρουπ.</p>';
    out(res, 'Παρουσίες', '/admin/attendance', `
<form class="box" method="get"><label>Μέρα<input type="date" name="d" value="${esc(day)}"></label><input type="hidden" name="g" value="${g}"><button>Προβολή</button></form>
${dayBlocks}
<h2 style="margin-top:40px">Ιστορικό παρουσιών</h2>
<nav class="tabs">${groupIds().map(x => `<a href="/admin/attendance?g=${x}&d=${day}"${x === g ? ' class="on"' : ''}>${x}</a>`).join('')}</nav>
${hist}`, url.searchParams.get('ok'));
  }

  // ---------- Email ----------
  function recipients(audience, ids) {
    const season = currentSeason(), pays = allPayments();
    let list = players('').map(a => ({ a, c: contact(a), l: ledger(a, pays, season) }));
    if (groupIds().includes(audience)) list = list.filter(x => x.a.group_id === audience);
    else if (audience === 'debtors') list = list.filter(x => x.l.owedNow > 0);
    else if (audience === 'selected') list = list.filter(x => ids.includes(x.a.id));
    return list.filter(x => EMAIL_RE.test(x.c.email));
  }
  const audiences = () => [['all', 'Όλοι'], ...groupIds().map(g => [g, g]), ['debtors', 'Όσοι χρωστάνε'], ['selected', 'Επιλεγμένοι']];
  const fill = (tpl, x, season) => tpl
    .replace(/\{όνομα\}/g, x.a.name.split(/\s+/)[0]).replace(/\{ονοματεπώνυμο\}/g, x.a.name)
    .replace(/\{γκρουπ\}/g, x.a.group_id).replace(/\{οφειλή\}/g, eur(Math.max(0, x.l.owedNow)))
    .replace(/\{μήνες\}/g, x.l.unpaid.map(u => monthLabel(u.month)).join(', ') || '-').replace(/\{περίοδος\}/g, season.name);

  function emailPage(res, url) {
    const all = players(''), season = currentSeason(), pays = allPayments();
    const withMail = all.map(a => ({ a, c: contact(a) }));
    const count = aud => recipients(aud, []).length;
    const batches = db.prepare('SELECT * FROM email_batches ORDER BY id DESC LIMIT 100').all();
    const AUDIENCES = audiences(), audLabel = Object.fromEntries(AUDIENCES);
    const reminders = db.prepare(`SELECT s.day, s.channel, s.status, COUNT(*) n FROM sent_log s GROUP BY s.day, s.channel, s.status ORDER BY s.day DESC LIMIT 60`).all();
    out(res, 'Email', '/admin/email', `
${cfg.DRY_RUN ? '<p class="msg">Ο server είναι σε δοκιμαστική λειτουργία (DRY_RUN=true): τα email καταγράφονται αλλά δεν φεύγουν.</p>' : ''}
<h2>Μαζική αποστολή</h2>
<form class="box" method="post" action="/admin/email/send" onsubmit="return confirm('Να σταλεί το email;')">
<label>Παραλήπτες<select name="audience">${AUDIENCES.map(([k, l]) => opt(k, k === 'selected' ? l : `${l} (${count(k)})`, 'all')).join('')}</select></label>
<label class="wide">Θέμα<input name="subject" required maxlength="150" value="Συνδρομή {περίοδος}"></label>
<label class="wide">Κείμενο<textarea name="body" rows="8" required>Γεια σου {όνομα},

Σου υπενθυμίζουμε ότι η οφειλή σου για τις συνδρομές είναι {οφειλή} (μήνες: {μήνες}).

Αίας Ευόσμου Volleyball</textarea></label>
<p class="meta wide" style="margin:0">Μπαίνουν αυτόματα: {όνομα} {ονοματεπώνυμο} {γκρουπ} {οφειλή} {μήνες} {περίοδος}</p>
<div class="wide"><p class="meta" style="margin:0 0 4px">Για «Επιλεγμένοι» τσέκαρε παίκτες (μόνο όσοι έχουν email):</p>
<div class="checks">${withMail.map(({ a, c }) => `<label><input type="checkbox" name="ids" value="${a.id}"${c.email ? '' : ' disabled'}> ${esc(a.name)} <span class="meta">${a.group_id}</span></label>`).join('')}</div></div>
<button>Αποστολή</button></form>
<h2>Ιστορικό αποστολών</h2>
<div class="scroll"><table><tr><th>Πότε</th><th>Θέμα</th><th>Παραλήπτες</th><th class="n">Στάλθηκαν</th><th class="n">Απέτυχαν</th></tr>
${batches.map(b => `<tr><td>${fmtAt(b.at)}</td><td><a href="/admin/email/batch?id=${b.id}">${esc(b.subject)}</a>${b.dry_run ? ' <span class="pill dry-run">δοκιμαστικό</span>' : ''}</td><td>${esc(audLabel[b.audience] || b.audience)}</td><td class="n">${b.sent}/${b.total}</td><td class="n">${b.failed ? `<span class="debt">${b.failed}</span>` : 0}</td></tr>`).join('') || '<tr><td colspan="5" class="meta">Καμία αποστολή ακόμα.</td></tr>'}
</table></div>
<h2>Αυτόματες υπενθυμίσεις προπόνησης</h2>
<div class="scroll"><table><tr><th>Μέρα</th><th>Κανάλι</th><th>Κατάσταση</th><th class="n">Μηνύματα</th></tr>
${reminders.map(r => `<tr><td>${fmtDay(r.day)}</td><td>${r.channel === 'sms' ? 'SMS' : 'Email'}</td><td><span class="pill ${r.status}">${r.status}</span></td><td class="n">${r.n}</td></tr>`).join('') || '<tr><td colspan="4" class="meta">Καμία ακόμα.</td></tr>'}
</table></div>`, url.searchParams.get('ok'));
  }

  function batchPage(res, url) {
    const b = db.prepare('SELECT * FROM email_batches WHERE id = ?').get(Number(url.searchParams.get('id')));
    if (!b) return out(res, 'Email', '/admin/email', '<p>Δεν βρέθηκε.</p>');
    const rows = db.prepare('SELECT * FROM email_log WHERE batch_id = ? ORDER BY name').all(b.id);
    out(res, 'Email', '/admin/email', `
<p><a href="/admin/email">← Όλες οι αποστολές</a></p>
<h2>${esc(b.subject)}</h2>
<p class="meta">${fmtAt(b.at)} · ${b.sent} από ${b.total} στάλθηκαν${b.dry_run ? ' (δοκιμαστικά, χωρίς πραγματική αποστολή)' : ''}</p>
<pre class="mail">${esc(b.body)}</pre>
<div class="scroll"><table><tr><th>Παραλήπτης</th><th>Email</th><th>Κατάσταση</th><th>Σφάλμα</th></tr>
${rows.map(r => `<tr><td>${r.athlete_id ? `<a href="/admin/player?id=${r.athlete_id}">${esc(r.name)}</a>` : esc(r.name)}</td><td>${esc(r.email)}</td><td><span class="pill ${r.status}">${r.status}</span></td><td class="meta">${esc(r.detail)}</td></tr>`).join('')}
</table></div>`);
  }

  // ---------- Περίοδοι ----------
  function seasonsPage(res, url) {
    const list = allSeasons(), cur = currentSeason(), pays = allPayments(), ps = players('');
    const edit = list.find(s => s.id === Number(url.searchParams.get('edit')));
    const form = (s, action, label) => `<form class="box" method="post" action="${action}">${s ? `<input type="hidden" name="id" value="${s.id}">` : ''}
<label>Όνομα<input name="name" value="${esc(s?.name || '')}" required maxlength="40" placeholder="π.χ. 2027-28"></label>
<label>Πρώτος μήνας<input type="month" name="start_month" value="${s?.start_month || ''}" required></label>
<label>Τελευταίος μήνας<input type="month" name="end_month" value="${s?.end_month || ''}" required></label>
<label>Μηνιαία συνδρομή (€)<input type="number" name="fee" value="${s?.fee ?? 40}" min="0" step="0.01" required style="width:100px"></label>
<label class="wide">Σημειώσεις (πρωτάθλημα, κατηγορία κ.λπ.)<input name="notes" value="${esc(s?.notes || '')}" maxlength="300"></label>
<button>${label}</button></form>`;
    out(res, 'Περίοδοι', '/admin/seasons', `
<div class="scroll"><table><tr><th>Περίοδος</th><th>Μήνες</th><th class="n">Συνδρομή</th><th class="n">Αναμενόμενα</th><th class="n">Εισπράχθηκαν</th><th class="n">Οφειλές σήμερα</th><th>Σημειώσεις</th><th></th></tr>
${list.map(s => {
  const ls = ps.map(a => ledger(a, pays, s));
  const expected = ps.reduce((t, a) => t + seasonMonths(s).filter(m => isActive(a, m)).length * s.fee, 0);
  return `<tr${s.id === cur.id ? ' style="background:#eef3ff"' : ''}><td><b>${esc(s.name)}</b>${s.id === cur.id ? ' <span class="pill">τρέχουσα</span>' : ''}</td><td>${monthLabel(s.start_month)} – ${monthLabel(s.end_month)}</td><td class="n">${eur(s.fee)}</td>
<td class="n">${eur(expected)}</td><td class="n">${eur(ls.reduce((t, l) => t + l.total, 0))}</td><td class="n">${eur(ls.reduce((t, l) => t + Math.max(0, l.owedNow), 0))}</td><td>${esc(s.notes)}</td>
<td style="white-space:nowrap">${s.id === cur.id ? '' : `<form method="post" action="/admin/seasons/activate" style="display:inline"><input type="hidden" name="id" value="${s.id}"><button class="ghost">προβολή</button></form> · `}<a href="/admin/seasons?edit=${s.id}">αλλαγή</a></td></tr>`; }).join('')}
</table></div>
<p class="meta">Η «τρέχουσα» περίοδος είναι αυτή που βλέπεις στις Συνδρομές, στους Παίκτες και στα email. Αναμενόμενα = όλοι οι μήνες της περιόδου για τους ενεργούς παίκτες.</p>
${edit ? `<h2>Αλλαγή: ${esc(edit.name)}</h2>${form(edit, '/admin/seasons/save', 'Αποθήκευση')}` : ''}
<h2>Νέα περίοδος</h2>
${form(null, '/admin/seasons/save', 'Προσθήκη περιόδου')}`, url.searchParams.get('ok'));
  }

  // ---------- Ενέργειες (POST) ----------
  const safeBack = (b, def) => (typeof b === 'string' && b.startsWith('/admin') && !b.includes('//')) ? b : def;
  const withOk = (to, msg) => `${to}${to.includes('?') ? '&' : '?'}ok=${encodeURIComponent(msg)}`;
  const str = (v, n) => String(v || '').trim().slice(0, n) || null;

  function saveSchedule(sc) { setSetting('schedule', JSON.stringify(sc)); }

  async function action(req, res, p) {
    const b = await parseBody(req);
    const now = new Date().toISOString();

    if (p === '/admin/fees/payments/add') {
      const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(Number(b.season)) || currentSeason(), months = seasonMonths(season);
      const a = db.prepare('SELECT id, name FROM fee_athletes WHERE id = ?').get(Number(b.athlete_id));
      const start = months.indexOf(b.month), count = Math.min(12, Math.max(1, Number(b.count) || 1));
      const amount = Number(String(b.amount).replace(',', '.'));
      const to = safeBack(b.back, '/admin/fees');
      if (!a || start < 0 || !DAY_RE.test(b.paid_on || '') || !(amount >= 0)) return back(res, withOk(to, 'Η πληρωμή δεν καταχωρήθηκε: έλεγξε παίκτη, μήνα, ημερομηνία και ποσό.'));
      const ms = months.slice(start, start + count);
      const ins = db.prepare('INSERT INTO fee_payments (athlete_id, month, paid_on, amount, method, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const m of ms) ins.run(a.id, m, b.paid_on, amount, METHODS.includes(b.method) ? b.method : null, str(b.notes, 200), now);
      return back(res, withOk(to, `Καταχωρήθηκε: ${a.name}, ${ms.map(monthLabel).join(', ')}, ${eur(amount * ms.length)}.`));
    }
    if (p === '/admin/fees/payments/delete') {
      db.prepare('DELETE FROM fee_payments WHERE id = ?').run(Number(b.id));
      return back(res, withOk(safeBack(b.back, '/admin/fees/payments'), 'Η πληρωμή διαγράφηκε.'));
    }
    if (p === '/admin/players/add') {
      const g = groupIds().includes(b.group) ? b.group : null;
      const names = String(b.names || '').split(/\r?\n/).map(x => x.trim().replace(/\s+/g, ' ')).filter(x => x.length >= 2).map(x => x.slice(0, 80));
      if (!g || !names.length) return back(res, withOk('/admin/players', 'Γράψε τουλάχιστον ένα όνομα και διάλεξε γκρουπ.'));
      const ins = db.prepare('INSERT INTO fee_athletes (name, group_id, level, created_at) VALUES (?, ?, ?, ?)');
      for (const n of names) ins.run(n, g, toLevel(b.level), now);
      return back(res, withOk(`/admin/players?g=${g}`, `Προστέθηκαν ${names.length} παίκτες στο ${g}.`));
    }
    if (p === '/admin/players/paste') {
      const rows = parseRoster(b.data);
      if (!rows.length) return back(res, withOk('/admin/players', 'Δεν βρέθηκε κανένα όνομα στην επικόλληση.'));
      if (rows.some(r => !r.group)) return back(res, withOk('/admin/players', 'Κάποια ονόματα δεν έχουν γκρουπ: βάλε μια γραμμή «G1», «G2»… πριν από αυτά.'));
      const start = MONTH_RE.test(b.start_month || '') ? b.start_month : null, end = MONTH_RE.test(b.end_month || '') ? b.end_month : null;
      // Νέα γκρουπ (π.χ. GROUP5) προστίθενται στο πρόγραμμα, χωρίς προπονήσεις
      const sc = loadSchedule(), newGroups = [...new Set(rows.map(r => r.group))].filter(g => !sc.groups.some(x => x.id === g));
      if (newGroups.length) { sc.groups.push(...newGroups.map(id => ({ id, sessions: [] }))); sc.groups.sort((x, y) => x.id.localeCompare(y.id, 'el', { numeric: true })); saveSchedule(sc); }
      let dropped = 0;
      if (b.drop_template) dropped = db.prepare("DELETE FROM fee_athletes WHERE name GLOB 'Όνομα [0-9]*' AND member_id IS NULL AND id NOT IN (SELECT athlete_id FROM fee_payments)").run().changes;
      const existing = new Map(db.prepare('SELECT id, name FROM fee_athletes').all().map(a => [normName(a.name), a.id]));
      const ins = db.prepare('INSERT INTO fee_athletes (name, group_id, level, start_month, end_month, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      const upd = db.prepare('UPDATE fee_athletes SET group_id = ?, level = COALESCE(?, level), start_month = COALESCE(?, start_month), end_month = COALESCE(?, end_month) WHERE id = ?');
      let added = 0, updated = 0;
      for (const r of rows) {
        const id = existing.get(normName(r.name));
        if (id) { upd.run(r.group, r.level, start, end, id); updated++; }
        else { existing.set(normName(r.name), Number(ins.run(r.name, r.group, r.level, start, end, now).lastInsertRowid)); added++; }
      }
      return back(res, withOk('/admin/players', `Εισαγωγή: ${added} νέοι, ${updated} ενημερώθηκαν${dropped ? `, διαγράφηκαν ${dropped} πρότυπα` : ''}${newGroups.length ? `, νέα γκρουπ: ${newGroups.join(', ')}` : ''}.`));
    }
    if (p === '/admin/players/import') {
      const ms = db.prepare('SELECT * FROM members WHERE active = 1 AND status = \'approved\' AND id NOT IN (SELECT member_id FROM fee_athletes WHERE member_id IS NOT NULL)').all();
      const ins = db.prepare('INSERT INTO fee_athletes (name, group_id, member_id, created_at) VALUES (?, ?, ?, ?)');
      for (const m of ms) ins.run(m.name, m.group_id, m.id, now);
      return back(res, withOk('/admin/players', `Προστέθηκαν ${ms.length} παίκτες από τις εγγραφές.`));
    }
    if (p === '/admin/applications/approve' || p === '/admin/applications/reject') {
      const m = db.prepare('SELECT * FROM members WHERE id = ?').get(Number(b.id));
      if (!m) return back(res, withOk('/admin/players', 'Η αίτηση δεν βρέθηκε.'));
      if (p.endsWith('reject')) { setMemberStatus(m.id, 'rejected'); return back(res, withOk('/admin/players', `Η αίτηση του/της ${m.name} απορρίφθηκε.`)); }
      setMemberStatus(m.id, 'approved');
      let pl = db.prepare('SELECT id FROM fee_athletes WHERE member_id = ?').get(m.id);
      if (!pl) pl = { id: Number(db.prepare('INSERT INTO fee_athletes (name, group_id, member_id, created_at) VALUES (?, ?, ?, ?)').run(m.name, m.group_id, m.id, now).lastInsertRowid) };
      return back(res, withOk(`/admin/player?id=${pl.id}`, `Εγκρίθηκε: ${m.name} είναι πλέον μέλος του ${m.group_id}.`));
    }
    if (p === '/admin/players/save') {
      const id = Number(b.id), name = String(b.name || '').trim().slice(0, 80);
      const email = str(b.email, 120);
      if (name.length < 2 || !(groupIds().includes(b.group) || db.prepare('SELECT 1 FROM fee_athletes WHERE id = ? AND group_id = ?').get(id, b.group)) || (email && !EMAIL_RE.test(email))) return back(res, withOk(`/admin/player?id=${id}`, 'Έλεγξε όνομα, γκρουπ και email.'));
      const m = v => MONTH_RE.test(v || '') ? v : null;
      db.prepare('UPDATE fee_athletes SET name = ?, group_id = ?, level = ?, phone = ?, email = ?, start_month = ?, end_month = ?, notes = ? WHERE id = ?')
        .run(name, b.group, toLevel(b.level), str(b.phone, 30), email && email.toLowerCase(), m(b.start_month), m(b.end_month), str(b.notes, 300), id);
      return back(res, withOk(`/admin/player?id=${id}`, 'Αποθηκεύτηκε.'));
    }
    if (p === '/admin/players/delete') {
      db.prepare('DELETE FROM fee_payments WHERE athlete_id = ?').run(Number(b.id));
      db.prepare('DELETE FROM fee_athletes WHERE id = ?').run(Number(b.id));
      return back(res, withOk('/admin/players', 'Ο παίκτης διαγράφηκε.'));
    }
    if (p === '/admin/schedule/add') {
      const sc = loadSchedule(), g = sc.groups.find(x => x.id === b.group), day = Number(b.day);
      if (!g || !(day >= 1 && day <= 7) || !TIME_RE.test(b.start || '') || (b.end && !TIME_RE.test(b.end)) || !sc.courts[b.court])
        return back(res, withOk('/admin/schedule', 'Έλεγξε μέρα, ώρες και γήπεδο.'));
      g.sessions.push({ day, start: b.start, ...(b.end ? { end: b.end } : {}), court: b.court });
      g.sessions.sort((x, y) => x.day - y.day || x.start.localeCompare(y.start));
      saveSchedule(sc);
      return back(res, withOk('/admin/schedule', `Προστέθηκε προπόνηση στο ${g.id}: ${DAY_NAMES[day]} ${b.start}.`));
    }
    if (p === '/admin/schedule/delete') {
      const sc = loadSchedule(), g = sc.groups.find(x => x.id === b.group);
      if (g) { g.sessions.splice(Number(b.i), 1); saveSchedule(sc); }
      return back(res, withOk('/admin/schedule', 'Η προπόνηση διαγράφηκε.'));
    }
    if (p === '/admin/schedule/group-add') {
      const sc = loadSchedule(), id = String(b.group || '').trim();
      if (!GROUP_ID_RE.test(id) || sc.groups.some(x => x.id === id)) return back(res, withOk('/admin/schedule', 'Το όνομα δεν είναι έγκυρο ή υπάρχει ήδη.'));
      sc.groups.push({ id, sessions: [] }); saveSchedule(sc);
      return back(res, withOk('/admin/schedule', `Προστέθηκε το γκρουπ ${id}.`));
    }
    if (p === '/admin/schedule/group-delete') {
      const sc = loadSchedule();
      if (db.prepare('SELECT 1 FROM fee_athletes WHERE group_id = ?').get(b.group)) return back(res, withOk('/admin/schedule', 'Το γκρουπ έχει παίκτες: μετάφερέ τους πρώτα σε άλλο γκρουπ.'));
      sc.groups = sc.groups.filter(x => x.id !== b.group); saveSchedule(sc);
      return back(res, withOk('/admin/schedule', `Το γκρουπ ${b.group} διαγράφηκε.`));
    }
    if (p === '/admin/schedule/reminder') {
      const sc = loadSchedule();
      if (!TIME_RE.test(b.time || '')) return back(res, withOk('/admin/schedule', 'Μη έγκυρη ώρα.'));
      sc.reminderTime = b.time; saveSchedule(sc);
      return back(res, withOk('/admin/schedule', `Οι υπενθυμίσεις θα φεύγουν στις ${b.time}.`));
    }
    if (p === '/admin/email/send') {
      const subject = str(b.subject, 150), body = String(b.body || '').trim().slice(0, 5000);
      const audience = audiences().some(([k]) => k === b.audience) ? b.audience : 'all';
      const ids = [].concat(b.ids || []).map(Number);
      if (!subject || !body) return back(res, withOk('/admin/email', 'Γράψε θέμα και κείμενο.'));
      const season = currentSeason(), list = recipients(audience, ids);
      if (!list.length) return back(res, withOk('/admin/email', 'Δεν βρέθηκε κανένας παραλήπτης με email.'));
      const batchId = Number(db.prepare('INSERT INTO email_batches (subject, body, audience, total, dry_run, at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(subject, body, audience, list.length, cfg.DRY_RUN ? 1 : 0, now).lastInsertRowid);
      const log = db.prepare('INSERT INTO email_log (batch_id, athlete_id, name, email, subject, body, status, detail, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
      let sent = 0, failed = 0;
      for (const x of list) {
        const subj = fill(subject, x, season), text = fill(body, x, season);
        const html = `<div style="font-family:Arial,sans-serif;font-size:16px;color:#18213a;max-width:560px;white-space:pre-wrap">${esc(text)}</div>`;
        try {
          const st = await sendEmail({ to: x.c.email, name: x.a.name, subject: subj, text, html });
          log.run(batchId, x.a.id, x.a.name, x.c.email, subj, text, st, null, new Date().toISOString()); sent++;
        } catch (e) {
          log.run(batchId, x.a.id, x.a.name, x.c.email, subj, text, 'failed', String(e.message).slice(0, 300), new Date().toISOString()); failed++;
        }
      }
      db.prepare('UPDATE email_batches SET sent = ?, failed = ? WHERE id = ?').run(sent, failed, batchId);
      return back(res, withOk(`/admin/email/batch?id=${batchId}`, `Στάλθηκαν ${sent} από ${list.length}${failed ? `, απέτυχαν ${failed}` : ''}.`));
    }
    if (p === '/admin/seasons/save') {
      const fee = Number(String(b.fee).replace(',', '.')), name = str(b.name, 40);
      if (!name || !(fee >= 0) || !MONTH_RE.test(b.start_month || '') || !MONTH_RE.test(b.end_month || '') || b.end_month < b.start_month)
        return back(res, withOk('/admin/seasons', 'Έλεγξε όνομα, μήνες και συνδρομή.'));
      if (b.id) db.prepare('UPDATE seasons SET name = ?, start_month = ?, end_month = ?, fee = ?, notes = ? WHERE id = ?').run(name, b.start_month, b.end_month, fee, str(b.notes, 300), Number(b.id));
      else db.prepare('INSERT INTO seasons (name, start_month, end_month, fee, notes) VALUES (?, ?, ?, ?, ?)').run(name, b.start_month, b.end_month, fee, str(b.notes, 300));
      return back(res, withOk('/admin/seasons', `Η περίοδος ${name} αποθηκεύτηκε.`));
    }
    if (p === '/admin/seasons/activate') {
      const s = db.prepare('SELECT * FROM seasons WHERE id = ?').get(Number(b.id));
      if (s) setSetting('active_season', s.id);
      return back(res, withOk('/admin/seasons', s ? `Τρέχουσα περίοδος: ${s.name}.` : 'Δεν βρέθηκε.'));
    }
    send(res, 404, 'Not found', 'text/plain');
  }

  function membersCsv(res) {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = '﻿' + [['Όνομα', 'Email', 'Κινητό', 'Γκρουπ', 'Ενεργό', 'Εγγραφή'].map(q).join(';')]
      .concat(allMembers().map(m => [m.name, m.email, '+' + m.phone, m.group_id, m.active ? 'ναι' : 'όχι', m.created_at].map(q).join(';'))).join('\r\n');
    send(res, 200, csv, 'text/csv; charset=utf-8', { 'content-disposition': 'attachment; filename="aias-members.csv"' });
  }

  return async function handleAdmin(req, res, url) {
    const p = url.pathname;
    if (req.method === 'POST') {
      // Προστασία από αιτήματα άλλων σελίδων (CSRF): το POST πρέπει να έρχεται από το ίδιο σάιτ
      const origin = req.headers.origin || req.headers.referer || '';
      let host = '';
      try { host = origin ? new URL(origin).host : ''; } catch { host = '?'; }
      if (origin && host !== req.headers.host) return send(res, 403, 'Forbidden', 'text/plain');
      return action(req, res, p);
    }
    const routes = {
      '/admin': () => back(res, '/admin/fees'),
      '/admin/fees': () => feesOverview(res, url),
      '/admin/fees/payments': () => paymentsPage(res, url),
      '/admin/fees/payments.csv': () => paymentsCsv(res),
      '/admin/players': () => playersPage(res, url),
      '/admin/player': () => playerPage(res, url),
      '/admin/application': () => applicationView(res, url),
      '/admin/schedule': () => schedulePage(res, url),
      '/admin/attendance': () => attendancePage(res, url),
      '/admin/email': () => emailPage(res, url),
      '/admin/email/batch': () => batchPage(res, url),
      '/admin/seasons': () => seasonsPage(res, url),
      '/admin/members.csv': () => membersCsv(res),
      // Παλιές διευθύνσεις
      '/admin/fees/athletes': () => back(res, '/admin/players'),
      '/admin/fees/athlete': () => back(res, `/admin/player?id=${Number(url.searchParams.get('id'))}`),
      '/admin/fees/settings': () => back(res, '/admin/seasons'),
    };
    const r = routes[p.replace(/\/$/, '') || p];
    if (r) return r();
    send(res, 404, 'Not found', 'text/plain');
  };
};

module.exports.ledger = ledger;
module.exports.seasonMonths = seasonMonths;
module.exports.currentSeason = currentSeason;
