// Είσοδος γονέων (/goneis) και προπονητών (/proponites) για Ακαδημία και Αγωνιστικά.
// Τίποτα δεν ανοίγει και τίποτα δεν στέλνεται χωρίς έγκριση από τη διαχείριση.
const crypto = require('node:crypto');
const cfg = require('./config');
const core = require('./core');
const S = require('./docs');
const wp = require('./webpush');
const { localNow } = require('./schedule');

const db = S.db, DAY = 86400_000, DAYS_IN = 60;
db.exec(`
  CREATE TABLE IF NOT EXISTS pusers (uid TEXT PRIMARY KEY, role TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
    kids TEXT NOT NULL DEFAULT '[]', coach TEXT NOT NULL DEFAULT '', username TEXT NOT NULL UNIQUE, hash TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 1, sent TEXT, created TEXT NOT NULL, last_login TEXT);
  CREATE TABLE IF NOT EXISTS psessions (token_hash TEXT PRIMARY KEY, uid TEXT NOT NULL, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS presets (token_hash TEXT PRIMARY KEY, uid TEXT NOT NULL, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS psubs (endpoint TEXT PRIMARY KEY, uid TEXT NOT NULL, keys TEXT NOT NULL, created TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS pkv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
`);
const vapid = (() => {
  const r = db.prepare("SELECT v FROM pkv WHERE k = 'vapid'").get(); if (r) return JSON.parse(r.v);
  const k = wp.newKeys(); db.prepare("INSERT INTO pkv VALUES ('vapid', ?)").run(JSON.stringify(k)); return k;
})();
const today = () => localNow('Europe/Athens').day, now = () => today() + 'T' + new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Athens' }).slice(0, 5);
const s = (x, n) => String(x ?? '').trim().slice(0, n), rid = p => p + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
const MAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/, dummy = S.hash(crypto.randomBytes(12).toString('hex'));
const PUBLIC = ['me', 'ask', 'login', 'logout', 'password', 'forgot', 'reset', 'rsvp', 'vote', 'reply', 'sub', 'unsub', 'att', 'propose'].map(x => '/api/p/' + x);

module.exports = function ({ send, parseBody, normalizePhone, limited, clientIp, deliver, sameSite }) {
  const get = u => db.prepare('SELECT * FROM pusers WHERE uid = ?').get(u), byName = u => db.prepare('SELECT * FROM pusers WHERE username = ?').get(s(u, 60).toLowerCase());
  const club = (D, t) => !!D.teams[t] && D.teams[t].cat !== 'life', kidOk = (D, k) => !!D.athletes[k] && !D.athletes[k].off && !D.athletes[k].conf && core.teamsOf(D.athletes[k]).some(t => club(D, t));
  // Τι βλέπει ο καθένας: τα ενεργά παιδιά του, ή τα τμήματα όπου είναι προπονητής
  const kids = (D, u) => JSON.parse(u.kids).filter(k => kidOk(D, k));
  const coachTeams = (D, c) => Object.keys(D.teams).filter(t => club(D, t) && !D.teams[t].hold && (D.teams[t].coaches?.includes(c) || Object.values(D.slots).some(x => x.team === t && (!x.to || x.to > today()) && x.coaches?.includes(c))));
  const teams = (D, u) => u.role === 'c' ? coachTeams(D, u.coach) : [...new Set(kids(D, u).flatMap(k => core.teamsOf(D.athletes[k])).filter(t => club(D, t)))];
  const active = (D, u) => u.role === 'c' ? !!D.coaches[u.coach] : kids(D, u).length > 0;
  const audience = (D, x) => db.prepare('SELECT * FROM pusers').all().filter(u => active(D, u) && (x.to === 'a' || x.to === u.role) && (!x.tm?.length || teams(D, u).some(t => x.tm.includes(t))));
  const sees = (D, u, x) => (x.to === 'a' || x.to === u.role) && (!x.tm?.length || teams(D, u).some(t => x.tm.includes(t)));
  const page = u => cfg.SITE_URL + (u.role === 'c' ? '/proponites' : '/goneis');
  const voteId = (x, u) => x.id + '~' + (x.anon ? S.sha(vapid.jwk.d + x.id + u.uid).slice(0, 32) : u.uid), open = x => x.st === 'on' && (!x.until || x.until >= today());

  // ---- σύνδεση
  const secure = cfg.SITE_URL.startsWith('https://'), cookie = (v, age) => `aias_p=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
  const tok = req => /(?:^|;\s*)aias_p=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  function who(req) { const t = tok(req), r = t && db.prepare('SELECT * FROM psessions WHERE token_hash = ?').get(S.sha(t)); return r && r.expires > Date.now() ? get(r.uid) : null; }
  function login(res, u, extra = {}) {
    const t = S.newToken(); db.prepare('DELETE FROM psessions WHERE expires < ?').run(Date.now());
    db.prepare('INSERT INTO psessions VALUES (?, ?, ?)').run(S.sha(t), u.uid, Date.now() + DAYS_IN * DAY); db.prepare('UPDATE pusers SET last_login = ? WHERE uid = ?').run(new Date().toISOString(), u.uid);
    send(res, 200, JSON.stringify({ ok: true, ...extra }), 'application/json; charset=utf-8', { 'set-cookie': cookie(t, DAYS_IN * 86400), 'cache-control': 'no-store' });
  }
  const bad = p => typeof p !== 'string' || p.length < 8 || p.length > 200 ? 'Ο κωδικός θέλει τουλάχιστον 8 χαρακτήρες.' : '';
  async function setPass(u, p) { db.prepare('UPDATE pusers SET hash = ?, must_change = 0 WHERE uid = ?').run(await S.hash(p), u); db.prepare('DELETE FROM psessions WHERE uid = ?').run(u); db.prepare('DELETE FROM presets WHERE uid = ?').run(u); }

  async function issue(uid, d) {
    const old = get(uid), pass = S.newPassword(), h = await S.hash(pass), at = new Date().toISOString(), user = old?.username || core.username(d.name, x => !!byName(x));
    db.prepare(`INSERT INTO pusers (uid, role, name, email, phone, kids, coach, username, hash, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET name = excluded.name, email = excluded.email, phone = excluded.phone, kids = excluded.kids, hash = excluded.hash, must_change = 1, sent = NULL`).run(uid, d.role, d.name, d.email, d.phone, JSON.stringify(d.kids || []), d.coach || '', user, h, at);
    db.prepare('DELETE FROM psessions WHERE uid = ?').run(uid);
    const url = page(d), r = await deliver(d, d.role === 'c' ? 'Η είσοδός σου ως προπονητής στον Αία' : 'Η είσοδός σας στη σελίδα γονέων του Αία', ['Καλησπέρα,',
      d.role === 'c' ? 'ο σύλλογος ενεργοποίησε την είσοδό σου. Βλέπεις τα τμήματά σου, ποιοι έρχονται, και καταγράφεις παρουσίες.' : 'ο σύλλογος ενεργοποίησε την είσοδό σας. Βλέπετε το πρόγραμμα του παιδιού, δηλώνετε αν θα έρθει και απαντάτε σε δημοσκοπήσεις.',
      `Σελίδα: ${url}\nUsername: ${user}\nPassword: ${pass}`, 'Στην πρώτη σύνδεση θα ζητηθεί νέος κωδικός.', 'ΑΠΣ Αίας Ευόσμου, Τμήμα Volleyball'], `ΑΠΣ Αίας Volleyball. ${url} Username: ${user} Password: ${pass}`);
    if (r.ok) db.prepare('UPDATE pusers SET sent = ? WHERE uid = ?').run(at, uid);
    return { user, name: d.name, sent: r.ok, how: r.how, detail: r.detail || '', ...(r.ok ? {} : { pass }) };
  }

  async function pushTo(list, data) {
    const o = { ok: 0, no: 0 }, q = list.flatMap(u => db.prepare('SELECT * FROM psubs WHERE uid = ?').all(u.uid).map(x => [u, x]));
    if (cfg.DRY_RUN) { console.log(`[dry-run] push σε ${q.length} συσκευές`); return { ...o, no: q.length, dry: true }; }
    for (let i = 0; i < q.length; i += 20) await Promise.all(q.slice(i, i + 20).map(async ([u, x]) => {
      const r = await wp.push({ endpoint: x.endpoint, keys: JSON.parse(x.keys) }, { ...data, url: u.role === 'c' ? '/proponites' : '/goneis' }, vapid, cfg.EMAIL_REPLY_TO ? 'mailto:' + cfg.EMAIL_REPLY_TO : cfg.SITE_URL);
      if (r === 'gone') db.prepare('DELETE FROM psubs WHERE endpoint = ?').run(x.endpoint); o[r === 'ok' ? 'ok' : 'no']++;
    }));
    return o;
  }

  // ---- τι βλέπει ο χρήστης
  const rs = (D, k) => core.list(D, 'rsvp').filter(x => x.k === k);
  function view(D, u) {
    const T = teams(D, u), L = c => core.list(D, c), ag = (t, from) => core.agenda(D, { team: t[0], also: t.slice(1), from }, today(), 21, 'club');
    const base = { role: u.role, name: u.name, username: u.username, today: today(), push: vapid.pub, subs: db.prepare('SELECT endpoint FROM psubs WHERE uid = ?').all(u.uid).length,
      notices: L('notices').filter(x => x.st === 'on' && sees(D, u, x)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40).map(x => ({ id: x.id, t: x.t, b: x.b, at: x.at, ask: !!x.ask, mine: D.replies?.[x.id + '~' + u.uid]?.t || '' })),
      polls: L('polls').filter(x => x.st === 'on' && sees(D, u, x)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20).map(x => ({ id: x.id, q: x.q, o: x.o, multi: !!x.multi, anon: !!x.anon, until: x.until || '', open: open(x), mine: D.votes?.[voteId(x, u)]?.o || null })) };
    if (u.role === 'p') return { ...base, kids: kids(D, u).map(k => {
      const a = D.athletes[k], R = Object.fromEntries(rs(D, k).map(x => [x.s, { v: x.v, why: x.why || '' }])), t = core.teamsOf(a).filter(x => club(D, x)), g = ag(t, a.from);
      let p = 0, n = 0; for (const d of L('att')) { const i = d.id.split('~')[0]; if (t.includes(i)) for (const [q, x] of Object.entries(d.d || {})) { const m = (x.p || []).includes(k); if (m || !a.from || a.from <= q.slice(-10)) { n++; if (m) p++; } } }
      return { id: k, name: a.name, teams: t.map(x => D.teams[x].name), from: a.from || '', items: [...g.trainings, ...g.events].sort((x, y) => (x.date + x.s).localeCompare(y.date + y.s)).map(x => ({ ...x, r: R[x.key] || null })), att: n ? { p, n } : null,
        pays: (a.pays || []).filter(x => x.d >= core.months(D)[0].slice(0, 4) + '-06-01').sort((x, y) => y.d.localeCompare(x.d)).map(x => ({ d: x.d, amt: +x.amt, f: x.f || 'Συνδρομή' })) };
    }) };
    return { ...base, teams: T.map(t => {
      const A = L('athletes').filter(a => !a.off && !a.conf && core.teamsOf(a).includes(t)).sort((a, b) => a.name.localeCompare(b.name, 'el')), g = ag([t]), from = core.add(today(), -14), past = [];
      for (let d = from; d <= today(); d = core.add(d, 1)) for (const x of core.agenda(D, { team: t }, d, 1, 'club').trainings) if (!x.off) { const q = D.att[t + '~' + d.slice(0, 7)]?.d?.[x.key]; past.push({ key: x.key, date: d, s: x.s, p: q ? q.p : null }); }
      const R = L('rsvp').filter(x => A.some(a => a.id === x.k));
      return { id: t, name: D.teams[t].name, past: past.reverse(), ath: A.map(a => ({ id: a.id, name: a.name, tel: a.fphone || a.mphone || a.phone || '', emer: a.emer || '', med: a.med || '' })),
        items: [...g.trainings, ...g.events].sort((x, y) => (x.date + x.s).localeCompare(y.date + y.s)).map(x => ({ ...x, yes: R.filter(r => r.s === x.key && r.v === 'y').map(r => r.k), no: R.filter(r => r.s === x.key && r.v === 'n').map(r => ({ k: r.k, why: r.why || '' })) })),
        plans: L('train').filter(p => p.k === 'p' && p.team === t && p.d >= today()).sort((a, b) => a.d.localeCompare(b.d)).slice(0, 5).map(p => ({ d: p.d, t: p.t || '', st: p.st || [] })),
        links: L('train').filter(p => p.k === 'l' && p.team === t && /^https?:\/\//i.test(p.url)).map(p => ({ t: p.t, url: p.url, kd: p.kd })) };
    }), props: L('notices').filter(x => x.by === u.uid).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10).map(x => ({ t: x.t, at: x.at, st: x.st })) };
  }

  async function handlePublic(req, res, path) {
    const nc = { 'cache-control': 'no-store' }, j = (st, o) => send(res, st, JSON.stringify(o), 'application/json; charset=utf-8', nc), p = path.slice(7), no = () => j(401, { error: 'Χρειάζεται σύνδεση.' }), many = () => j(429, { error: 'Πολλές προσπάθειες. Δοκίμασε ξανά σε μία ώρα.' });
    if (p === 'me') { const u = who(req); if (!u) return no(); if (u.must_change) return j(200, { mustChange: true }); const D = S.all(); return active(D, u) ? j(200, view(D, u)) : j(403, { error: 'Η είσοδος δεν είναι ενεργή. Επικοινώνησε με τον σύλλογο.' }); }
    if (req.method !== 'POST') return j(405, { error: 'Μη έγκυρο αίτημα.' });
    if (!sameSite(req)) return j(403, { error: 'Μη έγκυρο αίτημα.' });
    let b; try { b = await parseBody(req); } catch { return j(400, { error: 'Μη έγκυρα δεδομένα.' }); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return j(400, { error: 'Μη έγκυρα δεδομένα.' });
    const ip = clientIp(req), D = S.all();
    if (p === 'ask') {
      if (b.website) return j(200, { ok: true });
      if (limited('pa:' + ip, 6)) return many();
      const role = b.role === 'c' ? 'c' : 'p', r = { role, name: s(b.name, 100), email: s(b.email, 190).toLowerCase(), phone: normalizePhone(b.phone) || '', kids: role === 'p' ? s(b.kids, 300) : '' };
      if (r.name.length < 4) return j(400, { error: 'Γράψε ονοματεπώνυμο.' });
      if (role === 'p' && r.kids.length < 4) return j(400, { error: 'Γράψε το ονοματεπώνυμο του παιδιού.' });
      if (r.email && !MAIL.test(r.email)) return j(400, { error: 'Το email δεν είναι σωστό.' });
      if (!r.email && !r.phone) return j(400, { error: 'Χρειάζεται email ή ελληνικό κινητό.' });
      if (b.ok !== true && b.ok !== 'on') return j(400, { error: 'Χρειάζεται η συγκατάθεσή σου για τη χρήση των στοιχείων.' });
      const w = core.list(D, 'reqs').filter(x => x.st === 'pend'); if (w.length > 500) return many();
      if (!w.some(x => x.role === role && (r.email && x.email === r.email || r.phone && x.phone === r.phone))) S.put('reqs', rid('r'), { ...r, st: 'pend', at: now() });
      return j(200, { ok: true });
    }
    if (p === 'login') {
      const n = s(b.user, 60).toLowerCase(); if (limited('pip:' + ip, 40) || limited('pu:' + n, 10)) return many();
      const u = byName(n), ok = await S.verify(String(b.pass || '').slice(0, 200), u ? u.hash : await dummy);
      if (!u || !ok) return j(401, { error: 'Το username ή ο κωδικός δεν είναι σωστά.' });
      if (!active(D, u)) return j(403, { error: 'Η είσοδος δεν είναι ενεργή. Επικοινώνησε με τον σύλλογο.' });
      return login(res, u, { role: u.role });
    }
    if (p === 'logout') { const t = tok(req); if (t) db.prepare('DELETE FROM psessions WHERE token_hash = ?').run(S.sha(t)); return send(res, 200, '{"ok":true}', 'application/json; charset=utf-8', { 'set-cookie': cookie('', 0), ...nc }); }
    if (p === 'forgot') {
      if (limited('pf:' + ip, 6)) return many();
      const n = s(b.user, 190).toLowerCase(), hit = byName(n) ? [byName(n)] : n.includes('@') ? db.prepare('SELECT * FROM pusers WHERE email = ?').all(n) : [];
      j(200, { ok: true });
      for (const u of hit.slice(0, 3)) {
        if (limited('pfu:' + u.uid, 3)) continue;
        const t = S.newToken(), url = `${page(u)}#r-${t}`; db.prepare('DELETE FROM presets WHERE uid = ? OR expires < ?').run(u.uid, Date.now()); db.prepare('INSERT INTO presets VALUES (?, ?, ?)').run(S.sha(t), u.uid, Date.now() + 3600_000);
        await deliver(u, 'Νέος κωδικός για τη σελίδα του Αία', [`Username: ${u.username}`, `Άνοιξε τον σύνδεσμο για να βάλεις νέο κωδικό. Ισχύει για μία ώρα.\n${url}`, 'Αν δεν το ζήτησες εσύ, αγνόησε το μήνυμα.'], `ΑΠΣ Αίας: νέος κωδικός για ${u.username}, ισχύει 1 ώρα: ${url}`);
      }
      return;
    }
    if (p === 'reset') {
      if (limited('pr:' + ip, 20)) return many();
      const r = /^[a-f0-9]{64}$/.test(b.token || '') && db.prepare('SELECT * FROM presets WHERE token_hash = ?').get(S.sha(b.token));
      if (!r || r.expires < Date.now()) return j(400, { error: 'Ο σύνδεσμος έληξε. Ζήτησε καινούργιο.' });
      if (bad(b.pass)) return j(400, { error: bad(b.pass) });
      await setPass(r.uid, b.pass); return login(res, get(r.uid));
    }
    const u = who(req); if (!u) return no();
    if (p === 'password') {
      if (limited('pw:' + u.uid, 10)) return many();
      if (!await S.verify(String(b.old || '').slice(0, 200), u.hash)) return j(400, { error: 'Ο τωρινός κωδικός δεν είναι σωστός.' });
      if (bad(b.pass)) return j(400, { error: bad(b.pass) });
      if (b.pass === b.old) return j(400, { error: 'Διάλεξε διαφορετικό κωδικό από τον τωρινό.' });
      await setPass(u.uid, b.pass); return login(res, get(u.uid));
    }
    if (u.must_change || !active(D, u)) return j(403, { error: 'Η είσοδος δεν είναι ενεργή.' });
    if (limited('pact:' + u.uid, 300)) return many();
    if (p === 'rsvp') {
      if (u.role !== 'p' || !kids(D, u).includes(b.kid) || !['y', 'n', ''].includes(b.v)) return j(400, { error: 'Μη έγκυρα δεδομένα.' });
      const a = D.athletes[b.kid], g = core.agenda(D, { ...a, also: a.also }, today(), 21, 'club'), x = [...g.trainings, ...g.events].find(y => y.key === b.s);
      if (!x || x.off) return j(400, { error: 'Η προπόνηση ή ο αγώνας δεν ισχύει πια.' });
      S.put('rsvp', crypto.createHash('sha1').update(b.kid + '|' + b.s).digest('hex'), b.v ? { k: b.kid, s: x.key, d: x.date, t: x.team || '', v: b.v, why: b.v === 'n' ? s(b.why, 200) : '', at: now(), by: u.name } : null);
      return j(200, { ok: true });
    }
    if (p === 'vote') {
      const x = D.polls[b.id] && { ...D.polls[b.id], id: b.id }; if (!x || !sees(D, u, x) || x.st !== 'on') return j(404, { error: 'Η δημοσκόπηση δεν βρέθηκε.' });
      if (!open(x)) return j(400, { error: 'Η δημοσκόπηση έκλεισε.' });
      const o = [...new Set(Array.isArray(b.o) ? b.o : [])].filter(i => Number.isInteger(i) && i >= 0 && i < x.o.length);
      if (!o.length || (!x.multi && o.length > 1)) return j(400, { error: 'Διάλεξε απάντηση.' });
      S.put('votes', voteId(x, u), { p: x.id, o, ...(x.anon ? {} : { n: u.name, at: now() }) }); return j(200, { ok: true });
    }
    if (p === 'reply') {
      const x = D.notices[b.id] && { ...D.notices[b.id], id: b.id }; if (!x || x.st !== 'on' || !x.ask || !sees(D, u, x)) return j(404, { error: 'Η ειδοποίηση δεν βρέθηκε.' });
      const t = s(b.t, 1000); S.put('replies', x.id + '~' + u.uid, t ? { p: x.id, n: u.name, t, at: now() } : null); return j(200, { ok: true });
    }
    if (p === 'sub') {
      if (!wp.validSub(b)) return j(400, { error: 'Αυτός ο browser δεν υποστηρίζεται.' });
      db.prepare('INSERT INTO psubs VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET uid = excluded.uid, keys = excluded.keys').run(b.endpoint, u.uid, JSON.stringify({ p256dh: b.keys.p256dh, auth: b.keys.auth }), new Date().toISOString());
      db.prepare('DELETE FROM psubs WHERE uid = ? AND endpoint NOT IN (SELECT endpoint FROM psubs WHERE uid = ? ORDER BY created DESC LIMIT 10)').run(u.uid, u.uid); return j(200, { ok: true });
    }
    if (p === 'unsub') { db.prepare('DELETE FROM psubs WHERE endpoint = ? AND uid = ?').run(s(b.endpoint, 1000), u.uid); return j(200, { ok: true }); }
    if (u.role !== 'c') return j(403, { error: 'Δεν επιτρέπεται.' });
    if (p === 'att') {
      const t = String(b.team), d = String(b.key).slice(-10); if (!teams(D, u).includes(t)) return j(403, { error: 'Δεν είναι δικό σου τμήμα.' });
      if (!/^\d{4}-\d\d-\d\d$/.test(d) || d > today() || d < core.add(today(), -14) || !core.agenda(D, { team: t }, d, 1, 'club').trainings.some(x => x.key === b.key && !x.off)) return j(400, { error: 'Η προπόνηση δεν βρέθηκε ή πέρασαν 14 ημέρες.' });
      const A = core.list(D, 'athletes').filter(a => !a.off && !a.conf && core.teamsOf(a).includes(t) && (!a.from || a.from <= d)).map(a => a.id), P = [...new Set(Array.isArray(b.p) ? b.p : [])].filter(x => A.includes(x)), id = t + '~' + d.slice(0, 7), o = D.att[id] || {};
      S.put('att', id, { ...o, d: { ...o.d, [b.key]: { p: P, n: Math.max(A.length, P.length) } } }); return j(200, { ok: true });
    }
    if (p === 'propose') {
      const t = s(b.t, 80), x = s(b.b, 600), tm = (Array.isArray(b.tm) ? b.tm : []).filter(y => teams(D, u).includes(y)); if (!t || !x || !tm.length) return j(400, { error: 'Χρειάζεται τίτλος, κείμενο και τμήμα.' });
      if (limited('pp:' + u.uid, 10)) return many();
      S.put('notices', rid('n'), { t, b: x, tm, to: 'p', ask: !!b.ask, st: 'pend', at: now(), by: u.uid, bn: u.name }); return j(200, { ok: true });
    }
    return j(404, { error: 'Δεν βρέθηκε.' });
  }

  // ---- διαχείριση (έχει ήδη ελεγχθεί ο κωδικός διαχειριστή)
  const info = () => { const n = Object.fromEntries(db.prepare('SELECT uid, COUNT(*) c FROM psubs GROUP BY uid').all().map(x => [x.uid, x.c])); return db.prepare('SELECT uid, role, name, email, phone, kids, coach, username, must_change, sent, last_login FROM pusers').all().map(u => ({ ...u, kids: JSON.parse(u.kids), dev: n[u.uid] || 0 })); };
  async function manage(p, b, j) {
    const D = S.all(), ok = () => b.ok === true;
    if (p === 'grant') {
      if (!ok()) return j(400, { error: 'Χρειάζεται επιβεβαίωση.' });
      const role = b.role === 'c' ? 'c' : 'p', d = { role, name: s(b.name, 100), email: s(b.email, 190).toLowerCase(), phone: s(b.phone, 30) }, old = b.uid && get(String(b.uid));
      if (b.uid && (!old || old.role !== role)) return j(404, { error: 'Ο λογαριασμός δεν βρέθηκε.' });
      if (d.name.length < 2) return j(400, { error: 'Γράψε όνομα.' });
      if (d.email && !MAIL.test(d.email)) return j(400, { error: 'Το email δεν είναι σωστό.' });
      if (role === 'c') { d.coach = String(b.coach); if (!D.coaches[d.coach]) return j(400, { error: 'Διάλεξε προπονητή.' }); }
      else { d.kids = [...new Set(Array.isArray(b.kids) ? b.kids : [])].filter(k => kidOk(D, k)); if (!d.kids.length) return j(400, { error: 'Διάλεξε τουλάχιστον ένα παιδί.' }); }
      const r = await issue(role === 'c' ? 'c-' + d.coach : old?.uid || 'p-' + crypto.randomBytes(8).toString('hex'), d);
      if (b.req && D.reqs[b.req]) S.put('reqs', b.req, { ...D.reqs[b.req], st: 'ok', on: now() });
      return j(200, { ok: true, ...r });
    }
    if (p === 'deny') { const x = D.reqs[b.id]; if (!x) return j(404, { error: 'Δεν βρέθηκε.' }); S.put('reqs', b.id, { ...x, st: 'no', on: now() }); return j(200, { ok: true }); }
    if (p === 'revoke') { if (!ok()) return j(400, { error: 'Χρειάζεται επιβεβαίωση.' }); for (const t of ['pusers', 'psessions', 'presets', 'psubs']) db.prepare(`DELETE FROM ${t} WHERE uid = ?`).run(String(b.uid)); return j(200, { ok: true }); }
    if (p === 'count') { const A = audience(D, { to: b.to, tm: b.tm }); return j(200, { n: A.length, dev: A.reduce((n, u) => n + db.prepare('SELECT COUNT(*) c FROM psubs WHERE uid = ?').get(u.uid).c, 0) }); }
    if (p === 'publish') {
      if (!ok()) return j(400, { error: 'Χρειάζεται έλεγχος και έγκριση πριν σταλεί.' });
      const poll = b.kind === 'poll', c = poll ? 'polls' : 'notices', x = D[c][b.id]; if (!x) return j(404, { error: 'Δεν βρέθηκε.' });
      if (x.st === 'on') return j(409, { error: 'Έχει ήδη σταλεί.' });
      // Στέλνεται μόνο αυτό ακριβώς που είδε και ενέκρινε ο διαχειριστής
      if (b.seen !== JSON.stringify(poll ? [x.q, x.o, x.to, x.tm || [], x.until || '', !!x.multi, !!x.anon] : [x.t, x.b, x.to, x.tm || [], !!x.ask])) return j(409, { error: 'Το κείμενο άλλαξε στο μεταξύ. Έλεγξέ το ξανά.' });
      const A = audience(D, x), at = now(); S.put(c, b.id, { ...x, st: 'on', at, apv: at, n: A.length });
      const r = await pushTo(A, poll ? { title: 'Νέα δημοσκόπηση', body: x.q } : { title: x.t, body: x.b.slice(0, 300) }), y = S.all()[c][b.id]; if (y) S.put(c, b.id, { ...y, ps: r });
      return j(200, { ok: true, n: A.length, ...r });
    }
    return j(404, { error: 'Δεν βρέθηκε.' });
  }
  return { PUBLIC, handlePublic, manage, info };
};
