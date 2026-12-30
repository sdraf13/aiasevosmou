// Σελίδα μέλους Lifelong: σύνδεση, ενημερώσεις, προπονήσεις, εκδηλώσεις, πληρωμές, στοιχεία
{
  const $ = i => document.getElementById(i), E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAYS = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'], SH = ['Κυρ', 'Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ'];
  const MON = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος', 'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];
  const wd = s => new Date(s + 'T12:00:00').getDay(), dm = s => +s.slice(8) + '/' + +s.slice(5, 7), fd = s => s ? dm(s) + '/' + s.slice(0, 4) : '', eur = n => (Math.round(n * 100) / 100).toLocaleString('el-GR') + ' €';
  const TABS = [['arxiki', 'Αρχική'], ['proponiseis', 'Προπονήσεις'], ['ekdiloseis', 'Εκδηλώσεις'], ['pliromes', 'Πληρωμές'], ['stoixeia', 'Τα στοιχεία μου']];
  let me = null, screen = 'login', token = '';

  const api = async (p, body) => {
    let r; try { r = await fetch('/api/' + p, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch { throw new Error('Δεν υπάρχει σύνδεση. Δοκίμασε ξανά σε λίγο.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Κάτι δεν πήγε καλά. Δοκίμασε ξανά.'), { status: r.status });
    return j;
  };
  const f = (n, label, type, ac, extra = '') => `<div class="f"><label for="${n}">${label}</label><input id="${n}" name="${n}" type="${type}" autocomplete="${ac}" required ${extra}></div>`;
  const form = (id, title, body, btn, after = '') => `<form class="login" id="${id}"><h1>${title}</h1>${body}<p class="err" id="err" role="alert"></p><button type="submit">${btn}</button>${after}</form>`;
  const np = f('pass', 'Νέος κωδικός', 'password', 'new-password', 'minlength="8"') + f('again', 'Ξανά ο νέος κωδικός', 'password', 'new-password') + '<p class="hint">Τουλάχιστον 8 χαρακτήρες.</p>';
  const S = {
    login: () => form('login', 'Σύνδεση μέλους', f('user', 'Username', 'text', 'username', 'autocapitalize="none" spellcheck="false"') + f('pass', 'Password', 'password', 'current-password'), 'Σύνδεση', '<p><button type="button" class="ln" data-go="forgot">Ξέχασα τον κωδικό μου</button></p><p>Δεν είσαι ακόμη μέλος; <a href="/aitisi">Κάνε αίτηση εγγραφής</a></p>'),
    forgot: () => form('forgot', 'Νέος κωδικός', '<p>Γράψε το username ή το email σου. Θα λάβεις σύνδεσμο για να βάλεις νέο κωδικό.</p>' + f('user', 'Username ή email', 'text', 'username', 'autocapitalize="none"'), 'Αποστολή συνδέσμου', '<p><button type="button" class="ln" data-go="login">Πίσω στη σύνδεση</button></p>'),
    sent: () => '<div class="login"><h1>Έλεγξε τα μηνύματά σου</h1><p>Αν υπάρχει λογαριασμός με αυτά τα στοιχεία, στείλαμε σύνδεσμο που ισχύει για μία ώρα.</p><p><button type="button" class="ln" data-go="login">Πίσω στη σύνδεση</button></p></div>',
    first: () => form('first', 'Βάλε δικό σου κωδικό', f('old', 'Ο κωδικός που σου στείλαμε', 'password', 'current-password') + np, 'Αποθήκευση και συνέχεια'),
    reset: () => form('reset', 'Βάλε νέο κωδικό', np, 'Αποθήκευση'),
  };

  const time = d => `<time datetime="${d}">${SH[wd(d)]}<b>${dm(d)}</b></time>`;
  const session = x => `<div class="when${x.off ? ' off' : ''}">${time(x.date)}<div><strong>${E(x.s)}${x.e ? '–' + E(x.e) : ''}</strong>${x.off ? ' <span class="tag">Ακυρώνεται</span>' : ''}<br>${E([x.title, x.venue].filter(Boolean).join(', '))}${x.coaches?.length ? `<br><span class="mut">${E(x.coaches.join(', '))}</span>` : ''}</div></div>`;
  const event = x => `<div class="when">${time(x.date)}<div><strong>${E(x.title || 'Έκτακτη προπόνηση')}</strong><br>${E([x.s && x.s + (x.e ? '–' + x.e : ''), x.venue].filter(Boolean).join(', '))}${x.text ? `<br><span class="mut">${E(x.text)}</span>` : ''}</div></div>`;
  const items = (l, fn, none) => l.length ? `<div class="items">${l.map(fn).join('')}</div>` : `<p class="mut">${none}</p>`;
  const ST = { paid: ['Πληρώθηκε', 'paid'], part: ['Μένουν ', 'due'], due: ['Οφειλή', 'due'], exempt: ['Εξαίρεση', 'mut'], none: ['Χωρίς χρέωση', 'mut'] };
  const V = {
    arxiki: () => `<div class="two"><section><h2>Ενημερώσεις</h2>${items(me.news, n => `<article class="news"><h3 style="margin:0">${E(n.title)}</h3><span class="mut">${fd(n.d)}</span>${n.body ? `<p>${E(n.body)}</p>` : ''}</article>`, 'Δεν υπάρχει ενημέρωση αυτή τη στιγμή.')}</section>
      <div><section><h2>Επόμενες προπονήσεις</h2>${items(me.trainings.slice(0, 3), session, 'Δεν υπάρχει προγραμματισμένη προπόνηση.')}</section>${me.events.length ? `<section class="step"><h2>Εκδηλώσεις</h2>${items(me.events.slice(0, 2), event, '')}</section>` : ''}</div></div>`,
    proponiseis: () => `<h2>Προπονήσεις των επόμενων 4 εβδομάδων</h2>${items(me.trainings, session, me.from > me.today ? 'Ξεκινάς στις ' + fd(me.from) + '.' : 'Δεν υπάρχει προγραμματισμένη προπόνηση.')}`,
    ekdiloseis: () => `<h2>Εκδηλώσεις, αγώνες και έκτακτα</h2>${items(me.events, event, 'Δεν υπάρχει κάτι προγραμματισμένο.')}`,
    pliromes: () => { const a = me.account; return `<div class="two">${a.life ? `<section><h2>Χρεώσεις ανά μήνα</h2>${a.rows.length ? `<table><thead><tr><th>Μήνας</th><th>Ποσό</th><th>Κατάσταση</th></tr></thead><tbody>${a.rows.slice().reverse().map(r => `<tr><td>${MON[r.month.slice(5) - 1]} ${r.month.slice(0, 4)}<br><span class="mut">${r.visits === 1 ? '1 παρουσία' : r.visits + ' παρουσίες'}</span></td><td>${eur(r.charge)}</td><td class="${ST[r.state][1]}">${ST[r.state][0]}${r.state === 'part' ? eur(r.open) : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="mut">Δεν υπάρχει ακόμη χρέωση.</p>'}<p class="hint">Η συνδρομή είναι ${eur(a.rate)} τον μήνα. Χρεώνεται κάθε μήνας με έστω μία παρουσία.${a.kit ? ' Στο σύνολο υπάρχουν και ρούχα: ' + eur(a.kit) + '.' : ''}</p></section>` : ''}
      ${a.old.length ? `<section><h2>Οφειλές περασμένων ετών</h2><table><thead><tr><th>Περίοδος</th><th>Για</th><th>Μένουν</th></tr></thead><tbody>${a.old.map(x => `<tr><td>${E(x.y)}</td><td>${E(x.f)}${x.what ? `<br><span class="mut">${E(x.what)}</span>` : ''}</td><td class="due">${eur(x.open)}</td></tr>`).join('')}</tbody></table></section>` : ''}
      <section><h2>Οι πληρωμές μου</h2>${a.pays.length ? `<table><thead><tr><th>Ημερομηνία</th><th>Για</th><th>Ποσό</th></tr></thead><tbody>${a.pays.map(p => `<tr><td>${fd(p.d)}</td><td>${E(p.f)}${p.how ? `<br><span class="mut">${E(p.how)}</span>` : ''}</td><td>${eur(p.amt)}</td></tr>`).join('')}</tbody></table>` : '<p class="mut">Δεν έχει καταχωρηθεί πληρωμή.</p>'}<p class="hint">Αν λείπει πληρωμή σου, ενημέρωσε τη γραμματεία.</p></section></div>`; },
    stoixeia: () => `<div class="two"><section><h2>Τα στοιχεία μου</h2><div class="items"><div><span class="mut">Τμήμα</span><br>${E(me.teams.join(', '))}</div><div><span class="mut">Κινητό</span><br>${E(me.phone || 'Δεν έχει δηλωθεί')}</div><div><span class="mut">Email</span><br>${E(me.email || 'Δεν έχει δηλωθεί')}</div><div><span class="mut">Username</span><br>${E(me.username)}</div></div><p class="hint">Για αλλαγή στοιχείων ενημέρωσε τη γραμματεία.</p></section>
      <section><h2>Αλλαγή κωδικού</h2><form class="acct" id="change">${f('old', 'Τωρινός κωδικός', 'password', 'current-password')}${np}<p class="err" id="err" role="alert"></p><button type="submit">Αλλαγή κωδικού</button></form></section></div>`,
  };
  const tab = () => { const h = location.hash.slice(1); return V[h] ? h : 'arxiki'; };
  function draw() {
    $('out').hidden = !me && screen !== 'first';
    if (!me) { $('app').innerHTML = S[screen](); $('app').querySelector('input')?.focus(); return; }
    const a = me.account, first = me.name.split(/\s+/).slice(1).join(' ') || me.name, t = tab();
    $('app').innerHTML = `<div class="hello"><div><h1>Γεια σου, ${E(first)}</h1><p class="lead">${E(me.teams.join(', '))}</p></div><div class="owe${a.debt || a.oldDebt ? ' due' : ''}">${a.debt ? `Οφειλή<b>${eur(a.debt)}</b>` : a.credit ? `Προπληρωμένα<b>${eur(a.credit)}</b>` : a.oldDebt ? `Παλιά οφειλή<b>${eur(a.oldDebt)}</b>` : 'Δεν έχεις οφειλή<b>0 €</b>'}${a.debt && a.oldDebt ? `<span>και από περασμένα έτη ${eur(a.oldDebt)}</span>` : ''}</div></div>
      <nav class="tabs" aria-label="Ενότητες">${TABS.map(([k, l]) => `<a href="#${k}"${k === t ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav><div class="panel">${V[t]()}</div>`;
  }
  async function load() {
    try { const j = await api('me'); if (j.mustChange) { me = null; screen = 'first'; } else me = j; }
    catch (e) { me = null; if (e.status === 401) screen = 'login'; else { $('app').innerHTML = `<p class="panel err">${E(e.message)}</p>`; $('out').hidden = e.status !== 403; return; } }
    draw();
  }
  document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) { screen = g.dataset.go; draw(); } });
  $('out').addEventListener('click', async () => { try { await api('logout', {}); } catch {} me = null; screen = 'login'; history.replaceState(null, '', location.pathname); draw(); });
  document.addEventListener('submit', async e => {
    e.preventDefault(); const id = e.target.id, v = Object.fromEntries(new FormData(e.target)), err = $('err'), b = e.target.querySelector('[type=submit]');
    err.textContent = '';
    if (Object.values(v).some(x => !x)) { err.textContent = 'Συμπλήρωσε όλα τα πεδία.'; return; }
    if ('again' in v && v.pass !== v.again) { err.textContent = 'Οι δύο κωδικοί δεν είναι ίδιοι.'; return; }
    b.disabled = true;
    try {
      if (id === 'login') await api('login', v);
      if (id === 'forgot') { await api('forgot', v); screen = 'sent'; draw(); return; }
      if (id === 'first' || id === 'change') await api('password', v);
      if (id === 'reset') await api('reset', { token, pass: v.pass });
      if (id === 'change') { e.target.reset(); err.className = 'paid'; err.textContent = 'Ο κωδικός άλλαξε.'; b.disabled = false; return; }
      await load();
    } catch (x) { err.textContent = x.message; b.disabled = false; }
  });
  addEventListener('hashchange', () => { if (me) { draw(); $('app').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); } });
  const r = /^#r-([a-f0-9]{64})$/.exec(location.hash);
  if (r) { token = r[1]; screen = 'reset'; history.replaceState(null, '', location.pathname); draw(); } else load();
}
