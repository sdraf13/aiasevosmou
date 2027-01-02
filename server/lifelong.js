// Lifelong Volleyball: αίτηση εγγραφής, έγκριση και κωδικοί, σελίδα μέλους (/melos), διαχείριση (/diaxeirisi).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cfg = require('./config');
const core = require('./core');
const S = require('./docs');
const { localNow } = require('./schedule');
const { sendEmail, sendSms } = require('./notify');
const { parseApplication } = require('./application');
const { parseAcademy } = require('./academy');

const db = S.db;
const today = () => localNow('Europe/Athens').day;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400_000, SESSION_DAYS = 30;
const secure = cfg.SITE_URL.startsWith('https://');
// Ένα «άδειο» hash, ώστε το λάθος username να αργεί όσο και ο λάθος κωδικός
const dummy = S.hash(crypto.randomBytes(12).toString('hex'));

module.exports = function ({ send, json, parseBody, normalizePhone, limited, clientIp }) {
  let portal;
  const acc = id => db.prepare('SELECT * FROM accounts WHERE athlete_id = ?').get(id);
  const accByName = u => db.prepare('SELECT * FROM accounts WHERE username = ?').get(String(u || '').trim().toLowerCase());

  // ---- μηνύματα. Επιστρέφει { how, ok, detail }
  const toHtml = lines => `<div style="font-family:Arial,sans-serif;font-size:16px;color:#18213a;max-width:540px">${lines.map(l => `<p>${esc(l).replace(/\n/g, '<br>').replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" style="color:#b5202b">${u}</a>`)}</p>`).join('')}</div>`;
  async function deliver(a, subject, lines, sms) {
    const text = lines.join('\n\n'), html = toHtml(lines);
    const how = a.email ? 'email' : 'sms';
    try {
      const phone = normalizePhone(a.phone);
      if (!a.email && !phone) return { how: '', ok: false, detail: 'Δεν υπάρχει email ή κινητό.' };
      // Οι κωδικοί δεν γράφονται ποτέ στο log
      if (cfg.DRY_RUN) { console.log(`[dry-run] ${how}: ${subject}`); return { how, ok: false, detail: 'Δοκιμαστική λειτουργία (DRY_RUN): δεν στάλθηκε.' }; }
      const st = a.email ? await sendEmail({ to: a.email, name: a.name, subject, text, html }) : await sendSms({ to: phone, text: sms });
      return { how, ok: st === 'sent' };
    } catch (e) { console.error(e.message); return { how, ok: false, detail: 'Η αποστολή απέτυχε. Έλεγξε τις ρυθμίσεις του Brevo.' }; }
  }

  // Νέος κωδικός για μέλος. Ο προηγούμενος και οι ανοιχτές συνδέσεις παύουν να ισχύουν.
  async function issue(id, team) {
    const a = S.all().athletes[id]; if (!a) throw new Error('no member');
    const pass = S.newPassword(), h = await S.hash(pass), old = acc(id);
    const user = old?.username || core.username(a.name, u => !!accByName(u)), now = new Date().toISOString();
    db.prepare(`INSERT INTO accounts (athlete_id, username, hash, must_change, created_at) VALUES (?, ?, ?, 1, ?)
                ON CONFLICT(athlete_id) DO UPDATE SET hash = excluded.hash, must_change = 1, sent = NULL`).run(id, user, h, now);
    db.prepare('DELETE FROM sessions WHERE athlete_id = ?').run(id);
    const url = cfg.SITE_URL + '/melos', first = a.name.split(/\s+/).slice(1).join(' ') || a.name;
    const r = await deliver(a, 'Ο λογαριασμός σου στο AIAS Lifelong Volleyball', [
      `Γεια σου ${first},`,
      (team ? `η αίτησή σου εγκρίθηκε και το τμήμα σου είναι: ${team}.` : 'ο λογαριασμός σου είναι έτοιμος.') + ' Στη σελίδα μέλους βλέπεις ενημερώσεις, προπονήσεις, εκδηλώσεις, τις πληρωμές και τις οφειλές σου.',
      `Σελίδα: ${url}\nUsername: ${user}\nPassword: ${pass}`,
      'Στην πρώτη σύνδεση θα σου ζητηθεί να βάλεις δικό σου κωδικό.', 'ΑΠΣ Αίας Ευόσμου, Lifelong Volleyball'],
      `AIAS Lifelong${team ? ': ' + team : ''}. ${url} Username: ${user} Password: ${pass}`);
    if (r.ok) db.prepare('UPDATE accounts SET sent = ? WHERE athlete_id = ?').run(now, id);
    // Ο κωδικός γυρίζει στον διαχειριστή μόνο όταν δεν μπόρεσε να σταλεί, για να τον δώσει ο ίδιος.
    return { user, sent: r.ok, how: r.how, detail: r.detail || '', ...(r.ok ? {} : { pass }) };
  }

  // Ακαδημία: οι γονείς παίρνουν ενημέρωση για το τμήμα και τις ώρες, χωρίς λογαριασμό
  async function welcome(a, team) {
    const D = S.all(), DAYS = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'], now = today();
    const hours = Object.values(D.slots).filter(s => s.team === team && (!s.to || s.to > now)).sort((x, y) => (x.day + 6) % 7 - (y.day + 6) % 7)
      .map(s => `${DAYS[s.day]} ${s.s}–${s.e}${D.venues[s.venue] ? ', ' + D.venues[s.venue].name : ''}${s.from > now ? ' (από ' + s.from.split('-').reverse().join('/') + ')' : ''}`).join('\n');
    const lines = ['Καλησπέρα σας,', `η αίτηση εγγραφής για ${a.first_name} ${a.last_name} εγκρίθηκε. Τμήμα: ${D.teams[team].name}.`, ...(hours ? ['Προπονήσεις:\n' + hours] : []), 'Για απορίες απαντήστε μας ή στείλτε στο info@aiasevosmou.gr.', 'ΑΠΣ Αίας Ευόσμου, Τμήμα Volleyball'];
    const r = await deliver({ ...a, name: a.parent }, 'Η αίτηση εγγραφής εγκρίθηκε', lines, `ΑΠΣ Αίας Volleyball: η αίτηση για ${a.first_name} ${a.last_name} εγκρίθηκε. Τμήμα: ${D.teams[team].name}. ${hours.replace(/\n/g, ', ')}`);
    return { aca: true, sent: r.ok, how: r.how, detail: r.detail || '', ...(r.ok ? {} : { text: lines.join('\n\n') }) };
  }

  // ---- σύνδεση μέλους
  const cookie = (v, age) => `aias_m=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
  const tok = req => /(?:^|;\s*)aias_m=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  function who(req) {
    const t = tok(req); if (!t) return null;
    const s = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(S.sha(t));
    return s && s.expires > Date.now() ? acc(s.athlete_id) : null;
  }
  function login(res, a, extra = {}) {
    const t = S.newToken();
    db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(S.sha(t), a.athlete_id, Date.now() + SESSION_DAYS * DAY);
    db.prepare('UPDATE accounts SET last_login = ? WHERE athlete_id = ?').run(new Date().toISOString(), a.athlete_id);
    send(res, 200, JSON.stringify({ ok: true, ...extra }), 'application/json; charset=utf-8', { 'set-cookie': cookie(t, SESSION_DAYS * 86400), 'cache-control': 'no-store' });
  }
  const badPass = p => typeof p !== 'string' || p.length < 8 || p.length > 200 ? 'Ο κωδικός θέλει τουλάχιστον 8 χαρακτήρες.' : '';
  async function setPass(id, p) {
    db.prepare('UPDATE accounts SET hash = ?, must_change = 0 WHERE athlete_id = ?').run(await S.hash(p), id);
    db.prepare('DELETE FROM sessions WHERE athlete_id = ?').run(id);
    db.prepare('DELETE FROM resets WHERE athlete_id = ?').run(id);
  }

  // Μόνο αιτήματα JSON από την ίδια σελίδα, ώστε να μη μπορεί άλλο site να στείλει κάτι στη θέση του χρήστη
  function sameSite(req) {
    if (!(req.headers['content-type'] || '').includes('application/json')) return false;
    const o = req.headers.origin; if (!o) return true;
    try { return new URL(o).host === (req.headers['x-forwarded-host'] || req.headers.host); } catch { return false; }
  }

  async function handlePublic(req, res, p) {
    const nc = { 'cache-control': 'no-store' }, j = (st, o) => send(res, st, JSON.stringify(o), 'application/json; charset=utf-8', nc);
    if (p === '/api/me') {
      const m = who(req); if (!m) return j(401, { error: 'Χρειάζεται σύνδεση.' });
      if (m.must_change) return j(200, { mustChange: true });
      const v = core.portal(S.all(), m.athlete_id, today());
      return v ? j(200, { ...v, username: m.username }) : j(403, { error: 'Ο λογαριασμός δεν είναι ενεργός. Επικοινώνησε με τον σύλλογο.' });
    }
    if (req.method !== 'POST') return j(405, { error: 'Μη έγκυρο αίτημα.' });
    if (!sameSite(req)) return j(403, { error: 'Μη έγκυρο αίτημα.' });
    let b; try { b = await parseBody(req); } catch { return j(400, { error: 'Μη έγκυρα δεδομένα.' }); }
    if (!b || typeof b !== 'object') return j(400, { error: 'Μη έγκυρα δεδομένα.' });
    const ip = clientIp(req), many = () => j(429, { error: 'Πολλές προσπάθειες. Δοκίμασε ξανά σε μία ώρα.' });

    if (p === '/api/register') {
      if (b.website) return j(200, { ok: true }); // honeypot για bots
      if (limited('reg:' + ip, 10)) return many();
      const aca = b.kind === 'aca', r = (aca ? parseAcademy : parseApplication)(b, normalizePhone, today());
      if (r.errors) return j(400, { error: 'Έλεγξε τα πεδία με κόκκινο.', fields: r.errors });
      const dup = Object.values(S.all().apps).some(x => x.status === 'pending' && (x.kind === 'aca') === aca && (aca ? x.birth_date === r.app.birth_date && x.last_name === r.app.last_name && x.first_name === r.app.first_name : (r.app.email && x.email === r.app.email) || (r.app.phone && x.phone === r.app.phone)));
      if (dup) return j(409, { error: aca ? 'Υπάρχει ήδη αίτηση για αυτό το παιδί και περιμένει έλεγχο.' : 'Υπάρχει ήδη αίτηση με αυτά τα στοιχεία επικοινωνίας και περιμένει έλεγχο.' });
      S.put('apps', 'a' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'), { ...r.app, status: 'pending', at: new Date().toISOString() });
      return j(200, { ok: true });
    }
    if (p === '/api/login') {
      const u = String(b.user || '').trim().toLowerCase().slice(0, 60);
      if (limited('ip:' + ip, 40) || limited('u:' + u, 10)) return many();
      const a = accByName(u), ok = await S.verify(String(b.pass || '').slice(0, 200), a ? a.hash : await dummy);
      if (!a || !ok) return j(401, { error: 'Το username ή ο κωδικός δεν είναι σωστά.' });
      if (!core.portal(S.all(), a.athlete_id, today())) return j(403, { error: 'Ο λογαριασμός δεν είναι ενεργός. Επικοινώνησε με τον σύλλογο.' });
      return login(res, a, { mustChange: !!a.must_change });
    }
    if (p === '/api/logout') {
      const t = tok(req); if (t) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(S.sha(t));
      return send(res, 200, '{"ok":true}', 'application/json; charset=utf-8', { 'set-cookie': cookie('', 0), ...nc });
    }
    if (p === '/api/password') {
      const m = who(req); if (!m) return j(401, { error: 'Χρειάζεται σύνδεση.' });
      if (limited('pw:' + m.athlete_id, 10)) return many();
      if (!await S.verify(String(b.old || '').slice(0, 200), m.hash)) return j(400, { error: 'Ο τωρινός κωδικός δεν είναι σωστός.' });
      if (badPass(b.pass)) return j(400, { error: badPass(b.pass) });
      if (b.pass === b.old) return j(400, { error: 'Διάλεξε διαφορετικό κωδικό από τον τωρινό.' });
      await setPass(m.athlete_id, b.pass); return login(res, acc(m.athlete_id));
    }
    if (p === '/api/forgot') {
      if (limited('fg:' + ip, 6)) return many();
      const u = String(b.user || '').trim().toLowerCase(), D = S.all(), hit = [];
      const a = accByName(u); if (a) hit.push(a);
      else if (u.includes('@')) for (const [id, x] of Object.entries(D.athletes)) if (String(x.email || '').toLowerCase() === u && acc(id)) hit.push(acc(id));
      // Ίδια απάντηση είτε υπάρχει λογαριασμός είτε όχι
      j(200, { ok: true });
      for (const x of hit.slice(0, 3)) {
        if (limited('fu:' + x.athlete_id, 3)) continue;
        const t = S.newToken(), url = `${cfg.SITE_URL}/melos#r-${t}`;
        db.prepare('DELETE FROM resets WHERE athlete_id = ? OR expires < ?').run(x.athlete_id, Date.now());
        db.prepare('INSERT INTO resets VALUES (?, ?, ?)').run(S.sha(t), x.athlete_id, Date.now() + 3600_000);
        await deliver(D.athletes[x.athlete_id] || {}, 'Νέος κωδικός για τη σελίδα μέλους', [`Username: ${x.username}`, `Άνοιξε τον σύνδεσμο για να βάλεις νέο κωδικό. Ισχύει για μία ώρα.\n${url}`, 'Αν δεν το ζήτησες εσύ, αγνόησε το μήνυμα.'], `AIAS Lifelong: νέος κωδικός για ${x.username}, ισχύει 1 ώρα: ${url}`);
      }
      return;
    }
    if (p === '/api/reset') {
      if (limited('rs:' + ip, 20)) return many();
      const r = /^[a-f0-9]{64}$/.test(b.token || '') && db.prepare('SELECT * FROM resets WHERE token_hash = ?').get(S.sha(b.token));
      if (!r || r.expires < Date.now()) return j(400, { error: 'Ο σύνδεσμος έληξε. Ζήτησε καινούργιο.' });
      if (badPass(b.pass)) return j(400, { error: badPass(b.pass) });
      await setPass(r.athlete_id, b.pass); return login(res, acc(r.athlete_id));
    }
    return j(404, { error: 'Δεν βρέθηκε.' });
  }

  // ---- μαζικά email. Ένα χωριστό email ανά παραλήπτη, και η κατάσταση του καθενός στο ιστορικό (msgs)
  const MAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/, busy = new Set();
  const fill = (t, v) => t.replace(/\{([^{}]+)\}/g, (x, k) => v && Object.hasOwn(v, k) ? v[k] : x);
  async function sendBatch(id) {
    if (busy.has(id)) return; busy.add(id);
    const left = S.all().msgs[id].l.map((x, i) => i).filter(i => S.all().msgs[id].l[i].s === 'q'), done = {};
    // Η κατάσταση γράφεται πάνω στο τωρινό έγγραφο. Αν σβήστηκε στο μεταξύ, η αποστολή σταματά.
    const save = () => { const m = S.all().msgs[id]; if (!m) return false; if (Object.keys(done).length) S.put('msgs', id, { ...m, l: m.l.map((x, i) => done[i] ? { ...x, ...done[i] } : x) }); return true; };
    try {
      for (let k = 0; k < left.length; k += 5) {
        const m = S.all().msgs[id]; if (!m) return;
        await Promise.all(left.slice(k, k + 5).map(async i => {
          const x = m.l[i], text = fill(m.body, x.v);
          try {
            if (cfg.DRY_RUN) { done[i] = { s: 'no', r: 'Δοκιμαστική λειτουργία' }; return; }
            await sendEmail({ to: x.e, name: x.n, subject: fill(m.sub, x.v).replace(/\s+/g, ' '), text, html: toHtml(text.split(/\n{2,}/)) });
            done[i] = { s: 'ok', r: '' };
          } catch (e) { console.error(e.message); done[i] = { s: 'no', r: /\b40[02]\b/.test(e.message) ? 'Λάθος διεύθυνση ή όριο του Brevo' : 'Δεν στάλθηκε' }; }
        }));
        if (!save()) return;
      }
    } finally { busy.delete(id); }
  }
  // Αν ο server σταμάτησε στη μέση, όσα έμειναν φαίνονται ως αποτυχημένα και στέλνονται ξανά με ένα κουμπί
  for (const [id, m] of Object.entries(S.all().msgs)) if (m.l?.some(x => x.s === 'q')) S.put('msgs', id, { ...m, l: m.l.map(x => x.s === 'q' ? { ...x, s: 'no', r: 'Διακόπηκε, ίσως στάλθηκε' } : x) });

  // ---- διαχείριση (έχει ήδη ελεγχθεί ο κωδικός διαχειριστή)
  const snapshot = () => ({ rev: S.rev(), pu: portal.info(), docs: S.all(), acc: Object.fromEntries(db.prepare('SELECT athlete_id, username, must_change, sent, last_login FROM accounts').all().map(a => [a.athlete_id, { user: a.username, first: !!a.must_change, sent: a.sent, last: a.last_login }])) });
  async function handleManage(req, res, url) {
    const p = url.pathname.slice('/diaxeirisi'.length), nc = { 'cache-control': 'no-store', 'x-frame-options': 'DENY' };
    const j = (st, o) => send(res, st, JSON.stringify(o), 'application/json; charset=utf-8', nc);
    if (p === '') return fs.readFile(path.join(__dirname, 'manage.html'), 'utf8', (e, t) => e ? send(res, 500, 'manage.html', 'text/plain') : send(res, 200, t.replace('<style>', '<script src="/diaxeirisi/shim.js"></script><style>'), undefined, nc));
    if (p === '/shim.js') return fs.readFile(path.join(__dirname, 'manage-shim.js'), 'utf8', (e, t) => send(res, 200, t, 'text/javascript; charset=utf-8', nc));
    if (p === '/api/docs') return url.searchParams.get('rev') === String(S.rev()) ? j(200, { same: true }) : j(200, snapshot());
    if (req.method !== 'POST') return j(404, { error: 'Δεν βρέθηκε.' });
    if (!sameSite(req)) return j(403, { error: 'Μη έγκυρο αίτημα.' });
    let b; try { b = await parseBody(req, p === '/api/restore' ? 20_000_000 : p === '/api/mail' ? 2_000_000 : 400_000); } catch { return j(400, { error: 'Μη έγκυρα δεδομένα.' }); }
    const D = S.all();
    if (p === '/api/write') { try { S.put(String(b.coll), String(b.id), b.data); } catch { return j(400, { error: 'Μη έγκυρα δεδομένα.' }); } return j(200, { ok: true, rev: S.rev() }); }
    if (p === '/api/restore') { try { return j(200, { ok: true, n: S.restore(b) }); } catch (e) { return j(400, { error: /[Α-ω]/.test(e.message) ? e.message : 'Το αρχείο δεν διαβάστηκε.' }); } }
    if (p.startsWith('/api/p/')) return portal.manage(p.slice(7), b, j);
    if (p === '/api/approve') {
      const a = D.apps[b.id], t = D.teams[b.team];
      if (!a || a.status !== 'pending') return j(409, { error: 'Η αίτηση έχει ήδη ελεγχθεί.' });
      const aca = a.kind === 'aca';
      if (!t || (t.cat === 'life') === aca || t.hold) return j(400, { error: aca ? 'Διάλεξε τμήμα της ακαδημίας.' : 'Διάλεξε τμήμα Lifelong.' });
      if (b.link && !core.matches(D, a).some(x => x.id === b.link)) return j(400, { error: 'Το μέλος για σύνδεση δεν βρέθηκε.' });
      const id = b.link || 'm' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
      S.tx(() => {
        S.put('athletes', id, core.memberFrom(D, a, { team: b.team, from: /^\d{4}-\d\d-\d\d$/.test(b.from || '') ? b.from : '', link: b.link }));
        S.put('apps', b.id, { ...a, status: 'approved', checked: new Date().toISOString(), member: id });
      });
      return j(200, { ok: true, ...(aca ? await welcome(a, b.team) : await issue(id, t.name)) });
    }
    if (p === '/api/reject') {
      const a = D.apps[b.id]; if (!a || a.status !== 'pending') return j(409, { error: 'Η αίτηση έχει ήδη ελεγχθεί.' });
      const why = String(b.why || '').trim().slice(0, 500);
      S.put('apps', b.id, { ...a, status: 'rejected', checked: new Date().toISOString(), why });
      const r = !b.notify ? null : a.kind === 'aca' ? await deliver({ ...a, name: a.parent }, 'Η αίτηση εγγραφής στην ακαδημία βόλεϊ', ['Καλησπέρα σας,', `ευχαριστούμε για το ενδιαφέρον σας. Αυτή τη στιγμή δεν μπορούμε να δεχτούμε την αίτηση για ${a.first_name} ${a.last_name}.` + (why ? ' ' + why : ''), 'Για απορίες απαντήστε μας ή στείλτε στο info@aiasevosmou.gr.', 'ΑΠΣ Αίας Ευόσμου, Τμήμα Volleyball'], `ΑΠΣ Αίας Volleyball: δεν μπορούμε να δεχτούμε αυτή τη στιγμή την αίτηση για ${a.first_name} ${a.last_name}. ` + why)
        : await deliver({ ...a, name: a.first_name + ' ' + a.last_name }, 'Η αίτησή σου στο AIAS Lifelong Volleyball', [`Γεια σου ${a.first_name},`, 'ευχαριστούμε για το ενδιαφέρον σου. Αυτή τη στιγμή δεν μπορούμε να δεχτούμε την αίτησή σου.' + (why ? ' ' + why : ''), 'Για απορίες απάντησέ μας ή στείλε στο info@aiasevosmou.gr.', 'ΑΠΣ Αίας Ευόσμου, Lifelong Volleyball'], 'AIAS Lifelong: δεν μπορούμε να δεχτούμε την αίτησή σου αυτή τη στιγμή. ' + why);
      return j(200, { ok: true, sent: r?.ok ?? null, detail: r?.detail || '' });
    }
    if (p === '/api/mail') {
      if (b.ok !== true) return j(400, { error: 'Το μήνυμα χρειάζεται έλεγχο και έγκριση πριν σταλεί.' });
      const s = (x, n) => String(x ?? '').slice(0, n), l = (Array.isArray(b.l) ? b.l : []).slice(0, 1000)
        .map(x => ({ n: s(x?.n, 120), e: s(x?.e, 190).trim().toLowerCase(), ...(x?.v && typeof x.v === 'object' ? { v: Object.fromEntries(Object.entries(x.v).slice(0, 10).map(([k, v]) => [s(k, 20), s(v, 1500)])) } : {}), s: 'q' })).filter(x => MAIL.test(x.e));
      const sub = s(b.sub, 200).trim(), body = s(b.body, 20000).trim();
      if (!sub || !body || !l.length) return j(400, { error: 'Χρειάζεται θέμα, κείμενο και τουλάχιστον ένας παραλήπτης.' });
      const id = 'e' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), t = localNow('Europe/Athens');
      try { const at = t.day + 'T' + new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Athens' }).slice(0, 5); S.put('msgs', id, { at, apv: at, sub, body, to: s(b.to, 120), au: s(b.au, 1), u: ['life', 'agn', 'mm'].includes(b.u) ? b.u : '', n: l.length, how: 'send', l }); }
      catch { return j(400, { error: 'Πολύ μεγάλη αποστολή. Χώρισέ την σε δύο.' }); }
      sendBatch(id).catch(e => console.error(e));
      return j(200, { ok: true, id, dry: cfg.DRY_RUN });
    }
    if (p === '/api/retry') {
      const m = D.msgs[b.id]; if (!m || m.how !== 'send' || busy.has(b.id)) return j(409, { error: 'Δεν γίνεται τώρα.' });
      S.put('msgs', b.id, { ...m, l: m.l.map(x => x.s === 'no' ? { ...x, s: 'q', r: '' } : x) });
      sendBatch(b.id).catch(e => console.error(e));
      return j(200, { ok: true });
    }
    if (p === '/api/account') {
      const a = D.athletes[b.id]; if (!a || !core.portal(D, b.id, today())) return j(400, { error: 'Δεν είναι ενεργό μέλος Lifelong.' });
      return j(200, { ok: true, ...await issue(b.id, '') });
    }
    return j(404, { error: 'Δεν βρέθηκε.' });
  }
  portal = require('./portal')({ send, parseBody, normalizePhone, limited, clientIp, deliver, sameSite });
  return { handlePublic, handleManage, portal };
};
