// Αίας Ευόσμου Volleyball: ιστοσελίδα + εγγραφές σε γκρουπ + poll παρουσιών + υπενθυμίσεις
// Εκκίνηση: node server/server.js   (Node.js 22.13 ή νεότερη, χωρίς npm install)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const cfg = require('./config');
const db = require('./db');
const { loadSchedule, localNow, sessionFor } = require('./schedule');
const { startReminderLoop } = require('./reminders');
const createAdmin = require('./admin');
const { applicationPage } = require('./application');
const { academyPage } = require('./academy');
const createLifelong = require('./lifelong');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json',
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function send(res, status, body, type = 'text/html; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', ...extra });
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');

function readBody(req, limit = 50_000) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8'); // αλλιώς ένα ελληνικό γράμμα μπορεί να κοπεί στα δύο
    req.on('data', c => { data += c; if (data.length > limit) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}
async function parseBody(req, limit) {
  const raw = await readBody(req, limit);
  if ((req.headers['content-type'] || '').includes('application/json')) return JSON.parse(raw || '{}');
  // Επαναλαμβανόμενα πεδία (π.χ. checkboxes) γίνονται λίστα
  const out = {};
  for (const [k, v] of new URLSearchParams(raw)) out[k] = k in out ? [].concat(out[k], v) : v;
  return out;
}

// ---------- Validation ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Ελληνικό κινητό: 69XXXXXXXX, με ή χωρίς +30 / 0030 / κενά
function normalizePhone(p) {
  const d = String(p || '').replace(/[\s\-().]/g, '').replace(/^\+/, '').replace(/^00/, '');
  const local = d.startsWith('30') && d.length === 12 ? d.slice(2) : d;
  return /^69\d{8}$/.test(local) ? '30' + local : null;
}

// Απλό όριο: έως max προσπάθειες ανά κλειδί (IP, username) την ώρα
const hits = new Map();
const recent = key => (hits.get(key) || []).filter(x => Date.now() - x < 3600_000);
function limited(key, max) {
  const t = Date.now(), list = recent(key);
  list.push(t); hits.set(key, list);
  if (hits.size > 5000) for (const [k, l] of hits) if (t - l[l.length - 1] > 3600_000) hits.delete(k);
  return list.length > max;
}
const clientIp = req => req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
const lifelong = createLifelong({ send, json, parseBody, normalizePhone, limited, clientIp });
const PUBLIC_API = ['/api/register', '/api/login', '/api/logout', '/api/me', '/api/password', '/api/forgot', '/api/reset'];

// ---------- Μικρές σελίδες (poll, διαγραφή, admin) ----------
function page(title, inner) {
  return `<!doctype html><html lang="el"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} · Αίας Ευόσμου</title>
<link rel="icon" href="/images/logo.png">
<style>
:root{--navy:#18213a;--red:#b5202b;--coral:#ef5a3c;--paper:#f3f1ee;--muted:#5d6478;--line:#d9d6d1}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--navy);font:16px/1.5 "Segoe UI",Arial,sans-serif}
header{background:var(--navy);color:#fff;padding:14px 16px;display:flex;gap:10px;align-items:center}
header img{width:36px;height:36px}header b{letter-spacing:.04em;text-transform:uppercase}
main{max-width:640px;margin:0 auto;padding:28px 16px 48px}
h1{font-size:1.7rem;line-height:1.1;margin:0 0 6px;text-transform:uppercase}
.meta{color:var(--muted);margin:0 0 22px}
.answers{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 26px}
.answers button{font:inherit;font-weight:600;padding:12px 18px;border-radius:4px;border:2px solid var(--navy);background:#fff;color:var(--navy);cursor:pointer}
.answers button.on{background:var(--navy);color:#fff}
.answers button.yes.on{background:var(--red);border-color:var(--red)}
.msg{background:#fff;border-left:4px solid var(--coral);padding:10px 14px;margin:0 0 20px}
.cols{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.cols h2{font-size:.8rem;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:0 0 6px}
.cols ul{margin:0;padding-left:18px}.count{font-size:1.6rem;font-weight:700}
table{width:100%;border-collapse:collapse;background:#fff}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);font-size:.92rem}
.scroll{overflow-x:auto}a{color:var(--red)}
@media(max-width:520px){.cols{grid-template-columns:1fr}}
</style></head><body><header><img src="/images/logo-white.png" alt=""><b>Αίας Ευόσμου Volleyball</b></header><main>${inner}</main></body></html>`;
}

const ANSWERS = { yes: 'Έρχομαι', maybe: 'Ίσως', no: 'Δεν έρχομαι' };

function attendanceBlock(groupId, day) {
  const rows = db.attendanceFor(groupId, day);
  const by = k => rows.filter(r => r.answer === k);
  const col = (label, list) => `<div><h2>${label}</h2><div class="count">${list.length}</div>${list.length ? `<ul>${list.map(r => `<li>${esc(r.name)}</li>`).join('')}</ul>` : ''}</div>`;
  return `<div class="cols">${col('Έρχονται', by('yes'))}${col('Ίσως', by('maybe'))}${col('Δεν έρχονται', by('no'))}</div>
<p class="meta" style="margin-top:14px">Δεν απάντησαν ακόμα: ${rows.filter(r => !r.answer).length}</p>`;
}

async function handlePoll(req, res, url) {
  const token = url.searchParams.get('t') || '';
  const day = url.searchParams.get('d') || '';
  const member = /^[a-f0-9]{32}$/.test(token) ? db.memberByToken(token) : null;
  if (!member || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return send(res, 404, page('Poll', '<h1>Το λινκ δεν ισχύει</h1><p>Έλεγξε ότι το άνοιξες ολόκληρο από το μήνυμα.</p>'));

  const schedule = loadSchedule();
  const session = sessionFor(schedule, member.group_id, day);
  const today = localNow(schedule.timezone || 'Europe/Athens').day;
  if (!session) return send(res, 200, page('Poll', `<h1>Δεν υπάρχει προπόνηση</h1><p>Το ${esc(member.group_id)} δεν έχει προπόνηση στις ${esc(day)}.</p>`));
  const closed = day < today;

  let note = '';
  if (req.method === 'POST') {
    if (closed) return send(res, 400, page('Poll', '<h1>Το poll έκλεισε</h1>'));
    const b = await parseBody(req).catch(() => ({}));
    if (!ANSWERS[b.answer]) return send(res, 400, page('Poll', '<h1>Μη έγκυρη απάντηση</h1>'));
    db.setAttendance(member.id, day, member.group_id, b.answer);
    // Post/Redirect/Get, ώστε το refresh να μην ξαναστέλνει τη φόρμα
    return send(res, 303, '', 'text/plain', { location: `/poll?t=${token}&d=${day}&saved=1` });
  }
  if (url.searchParams.get('saved')) note = '<p class="msg">Η απάντησή σου καταχωρήθηκε. Μπορείς να την αλλάξεις όποτε θέλεις.</p>';

  const mine = db.attendanceFor(member.group_id, day).find(r => r.id === member.id)?.answer;
  const when = `${session.start}${session.end ? '–' + session.end : ''}`;
  const buttons = closed ? '<p class="msg">Η προπόνηση αυτή έχει περάσει.</p>' :
    `<form method="post" class="answers">${Object.entries(ANSWERS).map(([k, l]) =>
      `<button name="answer" value="${k}" class="${k}${mine === k ? ' on' : ''}">${l}</button>`).join('')}</form>`;
  send(res, 200, page('Poll παρουσιών', `
<h1>${esc(member.group_id)} · ${esc(session.dayName)} ${esc(day.split('-').reverse().join('/'))}</h1>
<p class="meta">${esc(when)} · ${esc(session.courtName)}</p>
<p>Γεια σου ${esc(member.name)}, θα έρθεις στην προπόνηση;</p>
${note}${buttons}
${attendanceBlock(member.group_id, day)}`));
}

function handleUnsubscribe(res, url) {
  const ok = db.unsubscribe(url.searchParams.get('t') || '');
  send(res, 200, page('Διακοπή', ok
    ? '<h1>Οι υπενθυμίσεις σταμάτησαν</h1><p>Δεν θα λαμβάνεις πλέον email και SMS. Για να τις ξαναενεργοποιήσεις, κάνε ξανά εγγραφή από τη σελίδα.</p>'
    : '<h1>Έγινε ήδη</h1><p>Οι υπενθυμίσεις για αυτό το λινκ είναι ήδη απενεργοποιημένες.</p>'));
}

// ---------- Admin (Basic auth με ADMIN_PASSWORD) ----------
function isAdmin(req) {
  if (!cfg.ADMIN_PASSWORD) return false;
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return false;
  const pass = Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':');
  const a = Buffer.from(pass), b = Buffer.from(cfg.ADMIN_PASSWORD);
  return a.length === b.length && require('node:crypto').timingSafeEqual(a, b);
}

const handleAdmin = createAdmin({ page, send, esc, parseBody, attendanceBlock });

// ---------- Στατικά αρχεία ----------
function serveStatic(res, pathname) {
  const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  const file = path.normalize(path.join(cfg.PUBLIC_DIR, rel));
  if (!file.startsWith(cfg.PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, page('Δεν βρέθηκε', '<h1>Η σελίδα δεν βρέθηκε</h1><p><a href="/">Αρχική</a></p>'));
    res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': file.endsWith('schedule.json') ? 'no-cache' : 'public, max-age=3600' });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (PUBLIC_API.includes(p)) return await lifelong.handlePublic(req, res, p);
    if (lifelong.portal.PUBLIC.includes(p)) return await lifelong.portal.handlePublic(req, res, p);
    if (p === '/goneis' || p === '/proponites') return serveStatic(res, p + '.html');
    if (p === '/api/health') return json(res, 200, { ok: true, dryRun: cfg.DRY_RUN });
    if (p === '/aitisi' || p === '/aitisi.html') return send(res, 200, applicationPage(localNow('Europe/Athens').day));
    if (p === '/aitisi-akadimia') return send(res, 200, academyPage(localNow('Europe/Athens').day));
    if (p === '/melos') return serveStatic(res, '/melos.html');
    if (p === '/poll') return await handlePoll(req, res, url);
    if (p === '/unsubscribe') return handleUnsubscribe(res, url);
    const manage = p === '/diaxeirisi' || p.startsWith('/diaxeirisi/');
    if (manage || p === '/admin' || p.startsWith('/admin/')) {
      // Μετά από 20 λάθος κωδικούς σε μία ώρα δεν ελέγχεται ούτε ο σωστός
      const key = 'bad:' + clientIp(req);
      if (recent(key).length >= 20) return send(res, 429, 'Πολλές προσπάθειες. Δοκίμασε ξανά σε μία ώρα.', 'text/plain; charset=utf-8');
      if (!isAdmin(req)) {
        if (req.headers.authorization) limited(key, 20);
        return send(res, 401, 'Απαιτείται κωδικός', 'text/plain; charset=utf-8', { 'www-authenticate': 'Basic realm="Aias admin", charset="UTF-8"' });
      }
      return manage ? await lifelong.handleManage(req, res, url) : await handleAdmin(req, res, url);
    }
    // Το πρόγραμμα μπορεί να έχει αλλάξει από τη διαχείριση (αποθηκεύεται στη βάση)
    if (p === '/schedule.json') return send(res, 200, JSON.stringify(loadSchedule()), 'application/json; charset=utf-8', { 'cache-control': 'no-cache' });
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(res, p);
    send(res, 405, 'Method not allowed', 'text/plain');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, page('Σφάλμα', '<h1>Κάτι πήγε στραβά</h1><p>Δοκίμασε ξανά σε λίγο.</p>'));
  }
});

server.listen(cfg.PORT, () => {
  console.log(`Αίας Ευόσμου: http://localhost:${cfg.PORT}  (DRY_RUN=${cfg.DRY_RUN})`);
  startReminderLoop();
});
