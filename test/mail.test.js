// Μαζικά email με ψεύτικο Brevo: χωριστό email ανά παραλήπτη, ιστορικό, επανάληψη αποτυχημένων
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');

const PORT = 3978, U = 'http://localhost:' + PORT, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aias-')), log = path.join(dir, 'out');
const h = { authorization: 'Basic ' + Buffer.from('a:p').toString('base64'), 'content-type': 'application/json' };
const adm = async (p, b) => { const r = await fetch(U + '/diaxeirisi/api/' + p, { headers: h, ...(b ? { method: 'POST', body: JSON.stringify(b) } : {}) }); return { status: r.status, ...await r.json() }; };
const settled = async id => { for (;;) { const m = (await adm('docs')).docs.msgs[id]; if (!m.l.some(x => x.s === 'q')) return m; await new Promise(r => setTimeout(r, 30)); } };
const sent = () => fs.readFileSync(log, 'utf8').trim().split('\n').map(x => JSON.parse(x));
let srv;
before(async () => {
  fs.writeFileSync(path.join(dir, 'mock.js'), `const fs=require('fs');let bad=1;globalThis.fetch=async(u,o)=>{const b=JSON.parse(o.body);if(b.to[0].email==='bad@example.com'&&bad){bad=0;return new Response('x',{status:500})}fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(b)+'\\n');return new Response('{}',{status:201})}`);
  srv = spawn(process.execPath, ['-r', path.join(dir, 'mock.js'), 'server/server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DB_FILE: path.join(dir, 't.db'), ADMIN_PASSWORD: 'p', DRY_RUN: 'false', BREVO_API_KEY: 'k', EMAIL_FROM: 'from@example.com', EMAIL_REPLY_TO: 'club@example.com', SITE_URL: U }, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise(r => srv.stdout.once('data', r));
});
after(() => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('μαζική αποστολή, ιστορικό και επανάληψη', async () => {
  assert.equal((await adm('mail', { ok: true, sub: 'α', body: 'β', l: [{ n: 'x', e: 'όχι email' }] })).status, 400);
  const l = [{ n: 'Άννα', e: 'a@example.com', v: { όνομα: 'Άννα' } }, { n: 'Κακός', e: 'bad@example.com', v: { όνομα: '<b>' } }, ...Array.from({ length: 12 }, (_, i) => ({ n: 'Μ' + i, e: `m${i}@example.com` }))];
  assert.equal((await adm('mail', { sub: 'Χωρίς έγκριση', body: 'β', l })).status, 400);
  const r = await adm('mail', { ok: true, sub: 'Νέα για {όνομα}', body: 'Γεια {όνομα},\n\n[κείμενο] {άγνωστο}', to: 'Γονείς', au: 'p', l });
  assert.equal(r.status, 200);
  let m = await settled(r.id);
  assert.equal(m.l.filter(x => x.s === 'ok').length, 13); assert.equal(m.l[1].s, 'no'); assert.equal(m.to, 'Γονείς'); assert.match(m.body, /{όνομα}/);
  let o = sent(); assert.equal(o.length, 13); assert.ok(o.every(x => x.to.length === 1 && !x.cc && !x.bcc));
  const a = o.find(x => x.to[0].email === 'a@example.com');
  assert.equal(a.subject, 'Νέα για Άννα'); assert.equal(a.textContent, 'Γεια Άννα,\n\n[κείμενο] {άγνωστο}'); assert.equal(a.replyTo.email, 'club@example.com');
  assert.equal((await adm('retry', { id: r.id })).status, 200);
  m = await settled(r.id); assert.ok(m.l.every(x => x.s === 'ok'));
  o = sent(); assert.equal(o.length, 14, 'μόνο ο αποτυχημένος ξαναστέλνεται'); assert.match(o[13].htmlContent, /&lt;b&gt;/);
});

test('μεγάλο αίτημα με ελληνικά δεν χαλάει', async () => {
  const t = 'ώ'.repeat(90000); await adm('write', { coll: 'tasks', id: 'big', data: { t } });
  assert.equal((await adm('docs')).docs.tasks.big.t, t);
});
