// node --test test/   Όλη η διαδρομή με ψεύτικα στοιχεία: αίτηση, έγκριση, κωδικοί, σελίδα μέλους
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const core = require('../server/core');

const PORT = 3977, U = 'http://localhost:' + PORT, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aias-'));
const auth = 'Basic ' + Buffer.from('a:adminpass').toString('base64');
let srv;
const post = (p, body, h = {}) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) });
const adm = (p, body) => post('/diaxeirisi/api/' + p, body, { authorization: auth });
const put = (coll, id, data) => adm('write', { coll, id, data });
const form = { last_name: 'Δοκιμίδης', first_name: 'Θωμάς', birth_date: '1990-05-01', phone: '', email: 'Test@Example.com', emergency_name: 'Άννα', emergency_phone: '2310000000', health: 'no', medication: 'no', goals: ['Ευεξία', 'κάτι άκυρο'], privacy: true, terms: true, declaration: true, signature: 'Θωμάς Δοκιμίδης' };

before(async () => {
  srv = spawn(process.execPath, ['server/server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DB_FILE: path.join(dir, 't.db'), ADMIN_PASSWORD: 'adminpass', DRY_RUN: 'true', SITE_URL: U }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.once('data', r));
  await put('settings', 'main', { start: '2026-09', end: '2027-05' });
  await put('teams', 'g1', { name: 'Lifelong G1', cat: 'life', fee: 40, coaches: ['c1'] });
  await put('coaches', 'c1', { name: 'Προπονητής Α' });
  for (let d = 0; d < 7; d++) await put('slots', 's' + d, { team: 'g1', day: d, s: '20:45', e: '22:15' });
});
after(() => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('αίτηση → έγκριση → σύνδεση → σελίδα μέλους', async () => {
  let r = await post('/api/register', {}); assert.equal(r.status, 400);
  const f = (await r.json()).fields; for (const k of ['last_name', 'phone', 'health', 'privacy', 'terms', 'signature']) assert.ok(f[k], k);
  assert.equal((await post('/api/register', { ...form, birth_date: '2015-01-01' })).status, 400);
  assert.equal((await post('/api/register', form)).status, 200);
  assert.equal((await post('/api/register', form)).status, 409);

  assert.equal((await fetch(U + '/diaxeirisi/api/docs')).status, 401);
  assert.equal((await post('/diaxeirisi/api/write', {}, { authorization: auth, origin: 'https://evil.example' })).status, 403);
  let snap = await (await fetch(U + '/diaxeirisi/api/docs', { headers: { authorization: auth } })).json();
  const [id, app] = Object.entries(snap.docs.apps)[0];
  assert.equal(app.status, 'pending'); assert.equal(app.media, 'none'); assert.deepEqual(app.goals, ['Ευεξία']);

  assert.equal((await adm('approve', { id, team: 'nope' })).status, 400);
  r = await (await adm('approve', { id, team: 'g1', from: '' })).json();
  assert.equal(r.user, 'dokimidis.t'); assert.equal(r.sent, false); assert.equal(r.pass.length, 10);
  assert.equal((await adm('approve', { id, team: 'g1' })).status, 409);

  assert.equal((await post('/api/login', { user: r.user, pass: 'λάθος' })).status, 401);
  assert.equal((await post('/api/login', { user: r.user, pass: r.pass }, { origin: 'https://evil.example' })).status, 403);
  let l = await post('/api/login', { user: r.user.toUpperCase(), pass: r.pass }); assert.equal(l.status, 200);
  const ck = x => x.headers.get('set-cookie').split(';')[0]; let cookie = ck(l);
  assert.match(l.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  const me = c => fetch(U + '/api/me', { headers: { cookie: c } });
  assert.deepEqual(await (await me(cookie)).json(), { mustChange: true });
  assert.equal((await post('/api/password', { old: r.pass, pass: 'short' }, { cookie })).status, 400);
  l = await post('/api/password', { old: r.pass, pass: 'neos-kodikos' }, { cookie }); assert.equal(l.status, 200);
  assert.equal((await me(cookie)).status, 401, 'η παλιά σύνδεση κλείνει'); cookie = ck(l);
  let m = await (await me(cookie)).json();
  assert.equal(m.trainings.length, 28); assert.deepEqual(m.trainings[0].coaches, ['Προπονητής Α']); assert.equal(m.account.debt, 0);
  assert.equal(JSON.stringify(m).includes('health'), false);

  // αποχώρηση: δεν βλέπει τίποτα
  snap = await (await fetch(U + '/diaxeirisi/api/docs', { headers: { authorization: auth } })).json();
  const [mid, a] = Object.entries(snap.docs.athletes)[0];
  assert.equal(JSON.stringify(snap).includes('neos'), false); assert.equal(JSON.stringify(snap.acc).includes('hash'), false);
  await put('athletes', mid, { ...a, off: true }); assert.equal((await me(cookie)).status, 403);
  await put('athletes', mid, a);
  // επαναφορά αντιγράφου χωρίς αιτήσεις: οι αιτήσεις μένουν
  assert.equal((await adm('restore', { foo: 1 })).status, 400);
  const { apps, ...rest } = snap.docs; assert.equal((await adm('restore', rest)).status, 200);
  snap = await (await fetch(U + '/diaxeirisi/api/docs', { headers: { authorization: auth } })).json();
  assert.equal(Object.keys(snap.docs.apps).length, 1); assert.equal((await me(cookie)).status, 200);
  for (const p of ['/', '/aitisi', '/melos', '/melos.js', '/lifelong.css', '/images/lifelong.png']) assert.equal((await fetch(U + p)).status, 200, p);
  assert.equal((await fetch(U + '/../server/manage.html')).status, 404);
  // ξεχασμένος κωδικός: ίδια απάντηση για υπαρκτό και ανύπαρκτο
  for (const user of [r.user, 'den.yparxei']) assert.deepEqual(await (await post('/api/forgot', { user })).json(), { ok: true });
  assert.equal((await post('/api/reset', { token: 'a'.repeat(64), pass: 'neos-kodikos2' })).status, 400);
  const t = 'b'.repeat(64), q = new (require('node:sqlite').DatabaseSync)(path.join(dir, 't.db'));
  q.prepare('INSERT OR REPLACE INTO resets VALUES (?, ?, ?)').run(require('node:crypto').createHash('sha256').update(t).digest('hex'), mid, Date.now() + 1000 * 60); q.close();
  assert.equal((await post('/api/reset', { token: t, pass: 'neos-kodikos2' })).status, 200);
  assert.equal((await post('/api/reset', { token: t, pass: 'neos-kodikos3' })).status, 400, 'μία χρήση');
  assert.equal((await post('/api/login', { user: r.user, pass: 'neos-kodikos2' })).status, 200);
  // όριο προσπαθειών
  for (let i = 0; i < 10; i++) l = await post('/api/login', { user: r.user, pass: 'x' }); assert.equal(l.status, 429);
});

test('αίτηση ακαδημίας → έγκριση', async () => {
  const kid = { kind: 'aca', last_name: 'Παιδάκη', first_name: 'Ζωή', birth_date: '2015-03-02', phone: '2310111111', mother_name: 'Μαμά Παιδάκη', mother_phone: '6900000001', clothing_size: '12Y', medical: 'αλλεργία', privacy: true, guardian: true, signature: 'Μαμά Παιδάκη' };
  const f = (await (await post('/api/register', { ...kid, mother_phone: '', privacy: false })).json()).fields; assert.ok(f.guardians && f.privacy);
  assert.equal((await post('/api/register', kid)).status, 200);
  assert.equal((await post('/api/register', kid)).status, 409);
  assert.equal((await post('/api/register', { ...kid, first_name: 'Άρης' })).status, 200, 'αδέλφια με ίδια επικοινωνία');
  await put('teams', 't1', { name: 'U12', cat: 'aca', fee: 350 }); await put('slots', 'k1', { team: 't1', day: 3, s: '17:00', e: '18:30' });
  const get = async () => (await (await fetch(U + '/diaxeirisi/api/docs', { headers: { authorization: auth } })).json());
  let d = await get(); const id = Object.keys(d.docs.apps).find(k => d.docs.apps[k].first_name === 'Ζωή');
  assert.deepEqual([d.docs.apps[id].phone, d.docs.apps[id].landline], ['6900000001', '2310111111']);
  assert.equal((await adm('approve', { id, team: 'g1' })).status, 400, 'όχι σε τμήμα Lifelong');
  const r = await (await adm('approve', { id, team: 't1' })).json();
  assert.equal(r.aca, true); assert.equal(r.pass, undefined); assert.match(r.text, /U12[\s\S]*Τετάρτη 17:00–18:30/);
  d = await get(); const m = d.docs.apps[id].member, a = d.docs.athletes[m];
  assert.deepEqual([a.team, a.parent, a.note, a.dob], ['t1', 'Μαμά Παιδάκη', 'Μέγεθος: 12Y', '2015-03-02']); assert.equal(d.acc[m], undefined);
  assert.equal(JSON.stringify(a).includes('αλλεργία'), false); assert.equal((await fetch(U + '/aitisi-akadimia')).status, 200);
});

test('χρεώσεις και πρόγραμμα', () => {
  const D = { settings: { main: { start: '2026-09', end: '2027-05' } }, teams: { g1: { name: 'G1', cat: 'life', fee: 40, coaches: ['c1'] }, g2: { name: 'G2', cat: 'life', fee: 40 } }, coaches: { c1: { name: 'Α' }, c2: { name: 'Β' } }, venues: {},
    slots: { s: { team: 'g1', day: 1, s: '20:45', e: '22:15' }, z: { team: 'g2', day: 1, s: '22:00', e: '23:30' } },
    events: { 'c_s_2027-01-11': { kind: 'sub', coaches: ['c2'], why: 'μυστικό' }, 'x_s_2027-01-18': { kind: 'cancel' }, e1: { kind: 'meet', date: '2027-01-20', title: 'Κρυφή', team: '' }, e2: { kind: 'meet', date: '2027-01-21', title: 'Γιορτή', team: '', pub: true } },
    att: { 'g1~2026-10': { d: { 's_2026-10-05': { p: ['m'], n: 1 } } }, 'g2~2026-11': { d: { 'z_2026-11-02': { p: ['m'], n: 1 } } } },
    athletes: { m: { name: 'Χ Ψ', team: 'g1', pays: [{ d: '2026-10-10', amt: 50 }], lm: { '2026-12': { amt: 0, why: 'εσωτερικό' } }, note: 'εσωτερικό' } }, news: { a: { title: 'Όλοι', d: '2027-01-01' }, b: { title: 'G2', d: '2027-01-01', team: 'g2' }, c: { title: 'Αύριο', d: '2027-01-09' } } };
  const p = core.portal(D, 'm', '2027-01-08'), a = p.account;
  assert.deepEqual([a.total, a.paid, a.debt], [80, 50, 30]);
  assert.deepEqual(a.rows.map(r => r.state), ['none', 'paid', 'part', 'exempt', 'none']); assert.equal(a.rows[2].open, 30);
  assert.deepEqual(p.trainings.map(t => [t.date, t.coaches[0], t.off]), [['2027-01-11', 'Β', false], ['2027-01-18', 'Α', true], ['2027-01-25', 'Α', false], ['2027-02-01', 'Α', false]]);
  assert.deepEqual(p.events.map(e => e.title), ['Γιορτή']); assert.deepEqual(p.news.map(n => n.title), ['Όλοι']);
  assert.doesNotMatch(JSON.stringify(p), /μυστικό|εσωτερικό/);
  assert.equal(core.username('ΠΑΠΑΔΟΠΟΥΛΟΣ ΓΙΩΡΓΟΣ', u => u === 'papadopoulos.g'), 'papadopoulos.g2');
});

test('εκπτωτικά πακέτα', () => {
  const D = { teams: { a: { cat: 'aca', fee: 350 }, l: { cat: 'life', fee: 40 } }, packs: { p: { kind: 'pct', val: 20, cat: 'y' }, e: { kind: 'eur', val: 50, cat: '' }, t: { kind: 'price', val: 30, cat: 'life' } } }, r = a => core.rateOf(D, a);
  assert.deepEqual([r({ team: 'a' }), r({ team: 'a', pack: 'p', fee: null }), r({ team: 'a', pack: 'e' }), r({ team: 'l', pack: 'p' }), r({ team: 'l', pack: 'e' }), r({ team: 'l', pack: 't' }), r({ team: 'a', pack: 'p', fee: 100 }), r({ team: 'a', pack: 'χ' })],
    [350, 280, 300, 40, 0, 30, 100, 350]);
});

test('οφειλές περασμένων ετών', () => {
  const D = { teams: { l: { cat: 'life', fee: 40 } }, settings: { main: { start: '2026-09', end: '2027-05' } }, athletes: { m: { name: 'Μ', team: 'l', pays: [],
    old: [{ id: 'a', y: '2025-26', f: 'Συνδρομή', amt: 100, pays: [{ amt: 60, d: '2026-12-01' }] }, { id: 'b', y: '2024-25', f: 'Ρουχισμός', amt: 50, pays: [{ amt: 50, d: '2026-12-01' }] }] } } };
  const r = core.account(D, 'm', '2026-12-30');
  assert.deepEqual([r.debt, r.oldDebt, r.old], [0, 40, [{ y: '2025-26', f: 'Συνδρομή', what: '', amt: 100, open: 40 }]]);
});
