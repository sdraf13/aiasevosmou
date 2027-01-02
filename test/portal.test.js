// Είσοδος γονέων και προπονητών: έγκριση, όρια πρόσβασης, απαντήσεις, δημοσκοπήσεις, ειδοποιήσεις (ψεύτικα στοιχεία)
const { test, before, after } = require('node:test');
const assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const wp = require('../server/webpush'), { localNow } = require('../server/schedule');
const PORT = 3979, U = 'http://localhost:' + PORT, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aiasp-')), auth = 'Basic ' + Buffer.from('a:adminpass').toString('base64'), today = localNow('Europe/Athens').day;
let srv;
const post = (p, b, h = {}) => fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
const adm = (p, b) => post('/diaxeirisi/api/' + p, b, { authorization: auth }), put = (coll, id, data) => adm('write', { coll, id, data });
const snap = async () => (await fetch(U + '/diaxeirisi/api/docs', { headers: { authorization: auth } })).json();
const ck = r => r.headers.get('set-cookie').split(';')[0], P = (c, p, b) => post('/api/p/' + p, b, { cookie: c }), me = async c => (await fetch(U + '/api/p/me', { headers: { cookie: c } })).json();
async function enter(r) { const a = ck(await post('/api/p/login', { user: r.user, pass: r.pass })); assert.equal((await me(a)).mustChange, true); assert.equal((await P(a, 'rsvp', {})).status, 403); return ck(await P(a, 'password', { old: r.pass, pass: 'neoskodikos1' })); }
before(async () => {
  srv = spawn(process.execPath, ['server/server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DB_FILE: path.join(dir, 't.db'), ADMIN_PASSWORD: 'adminpass', DRY_RUN: 'true', SITE_URL: U }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(r => srv.stdout.once('data', r));
  await put('settings', 'main', { start: '2026-09', end: '2027-05' });
  await put('coaches', 'c1', { name: 'Προπονητής Α' });
  await put('teams', 't1', { name: 'G1', cat: 'aca', fee: 300, coaches: ['c1'] }); await put('teams', 't2', { name: 'G2', cat: 'dev' }); await put('teams', 'L', { name: 'Life', cat: 'life' });
  await put('athletes', 'a1', { name: 'Παιδί Ένα', team: 't1', fphone: '6900000001', note: 'ΚΡΥΦΟ', pays: [{ d: today, amt: 50 }] }); await put('athletes', 'a2', { name: 'Παιδί Δύο', team: 't2' }); await put('athletes', 'aL', { name: 'Μέλος', team: 'L' });
  for (let d = 0; d < 7; d++) { await put('slots', 's' + d, { team: 't1', day: d, s: '17:00', e: '18:30' }); await put('slots', 'q' + d, { team: 't2', day: d, s: '17:00', e: '18:30' }); }
});
after(() => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('αίτημα γονέα, έγκριση και όρια', async () => {
  assert.equal((await post('/api/p/ask', { name: 'Γονέας Ένα', kids: 'Παιδί Ένα', email: 'p@example.com' })).status, 400);
  assert.equal((await post('/api/p/ask', { name: 'Γονέας Ένα', kids: 'Παιδί Ένα', email: 'p@example.com', ok: 'on' })).status, 200);
  assert.equal((await post('/api/p/ask', { name: 'Γονέας Ένα' }, { origin: 'https://evil.example' })).status, 403);
  let s = await snap(); const [req, x] = Object.entries(s.docs.reqs)[0]; assert.equal(x.st, 'pend'); assert.equal(s.pu.length, 0);
  const g = { role: 'p', name: 'Γονέας Ένα', email: 'p@example.com', kids: ['a1', 'aL'], req };
  assert.equal((await adm('p/grant', g)).status, 400); assert.equal((await post('/diaxeirisi/api/p/grant', { ...g, ok: true })).status, 401);
  const r = await (await adm('p/grant', { ...g, ok: true })).json(); assert.ok(r.pass);
  s = await snap(); assert.equal(s.docs.reqs[req].st, 'ok'); assert.deepEqual(s.pu[0].kids, ['a1']); assert.ok(!('hash' in s.pu[0]));
  const c = await enter(r), v = await me(c); assert.deepEqual(v.kids.map(k => k.id), ['a1']); assert.ok(!JSON.stringify(v).includes('ΚΡΥΦΟ')); assert.equal(v.teams, undefined);
  const it = v.kids[0].items[3];
  assert.equal((await P(c, 'rsvp', { kid: 'a2', s: it.key, v: 'y' })).status, 400); assert.equal((await P(c, 'rsvp', { kid: 'a1', s: it.key.replace(/^s/, 'q'), v: 'y' })).status, 400);
  assert.equal((await P(c, 'rsvp', { kid: 'a1', s: it.key, v: 'n', why: 'ταξίδι' })).status, 200); assert.equal((await me(c)).kids[0].items[3].r.why, 'ταξίδι');
  assert.equal((await P(c, 'att', { team: 't1', key: it.key, p: [] })).status, 403); assert.equal((await P(c, 'propose', { t: 'x', b: 'y', tm: ['t1'] })).status, 403);

  const k = await enter(await (await adm('p/grant', { ok: true, role: 'c', name: 'Προπονητής Α', coach: 'c1', phone: '6900000002' })).json()), w = await me(k);
  assert.deepEqual(w.teams.map(t => t.id), ['t1']); assert.ok(!/"pays"|"amt"|ΚΡΥΦΟ/.test(JSON.stringify(w))); assert.equal(w.teams[0].items.find(y => y.key === it.key).no[0].k, 'a1');
  const q = w.teams[0].past[0].key; assert.equal((await P(k, 'att', { team: 't1', key: q, p: ['a1', 'a2'] })).status, 200); assert.equal((await P(k, 'att', { team: 't2', key: q.replace(/^s/, 'q'), p: [] })).status, 403);
  assert.deepEqual((await me(k)).teams[0].past[0].p, ['a1']); assert.equal((await me(c)).kids[0].att.p, 1);

  // ειδοποίηση προπονητή: δεν φαίνεται πριν εγκριθεί, και εγκρίνεται μόνο το κείμενο που ελέγχθηκε
  assert.equal((await P(k, 'propose', { t: 'Αλλαγή', b: 'Στις 18:00', tm: ['t1', 't2'], ask: true })).status, 200);
  s = await snap(); const [n, nx] = Object.entries(s.docs.notices)[0]; assert.deepEqual(nx.tm, ['t1']); assert.equal((await me(c)).notices.length, 0);
  const seen = JSON.stringify([nx.t, nx.b, nx.to, nx.tm, true]);
  assert.equal((await adm('p/publish', { kind: 'notice', id: n, seen })).status, 400); assert.equal((await adm('p/publish', { ok: true, kind: 'notice', id: n, seen: 'άλλο' })).status, 409);
  const pr = await (await adm('p/publish', { ok: true, kind: 'notice', id: n, seen })).json(); assert.equal(pr.n, 1); assert.equal(pr.dry, true); assert.equal((await adm('p/publish', { ok: true, kind: 'notice', id: n, seen })).status, 409);
  assert.equal((await me(c)).notices.length, 1); assert.equal((await P(c, 'reply', { id: n, t: 'Εντάξει' })).status, 200); assert.equal((await me(c)).notices[0].mine, 'Εντάξει'); assert.equal((await P(k, 'reply', { id: n, t: 'x' })).status, 404);

  // ανώνυμη δημοσκόπηση: μία ψήφος ανά λογαριασμό, χωρίς όνομα
  const p = { q: 'Ποια μέρα;', o: ['Α', 'Β'], to: 'p', tm: [], until: '', multi: false, anon: true, st: 'draft', at: today }; await put('polls', 'z', p);
  assert.equal((await P(c, 'vote', { id: 'z', o: [0] })).status, 404); await adm('p/publish', { ok: true, kind: 'poll', id: 'z', seen: JSON.stringify([p.q, p.o, 'p', [], '', false, true]) });
  assert.equal((await P(c, 'vote', { id: 'z', o: [0, 1] })).status, 400); assert.equal((await P(c, 'vote', { id: 'z', o: [5] })).status, 400); await P(c, 'vote', { id: 'z', o: [0] }); await P(c, 'vote', { id: 'z', o: [1] });
  s = await snap(); const V = Object.entries(s.docs.votes); assert.equal(V.length, 1); assert.deepEqual(V[0][1], { p: 'z', o: [1] }); assert.ok(!V[0][0].includes(s.pu.find(u => u.role === 'p').uid));

  assert.equal((await P(c, 'sub', { endpoint: 'https://127.0.0.1/x', keys: {} })).status, 400);
  await adm('p/revoke', { ok: true, uid: s.pu.find(u => u.role === 'p').uid }); assert.equal((await fetch(U + '/api/p/me', { headers: { cookie: c } })).status, 401);
});

test('κρυπτογράφηση ειδοποίησης και έλεγχος διεύθυνσης', () => {
  // Παράδειγμα του RFC 8291, παράρτημα Α
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } };
  assert.equal(wp.encrypt(sub, 'When I grow up, I want to be a watermelon', { key: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' }).toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  assert.ok(wp.validSub(sub)); for (const e of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.gr/x', 'https://fcm.googleapis.com:8443/x', 'https://localhost/x']) assert.ok(!wp.validSub({ ...sub, endpoint: e }), e);
  const k = wp.newKeys(), [h, p, g] = /t=([^,]+)/.exec(wp.auth(sub.endpoint, k, 'https://x.gr'))[1].split('.');
  assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + p), { key: crypto.createPublicKey({ key: k.jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(g, 'base64url')));
});
