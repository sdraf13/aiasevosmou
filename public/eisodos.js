// Σελίδα γονέων (/goneis) και προπονητών (/proponites)
{
  const ROLE = document.body.dataset.role, P = ROLE === 'p', $ = i => document.getElementById(i), E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAYS = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'], wd = s => DAYS[new Date(s.slice(0, 10) + 'T12:00:00').getDay()], dm = s => +s.slice(8, 10) + '/' + +s.slice(5, 7), fd = s => s ? dm(s) + '/' + s.slice(0, 4) : '', eur = n => (Math.round(n * 100) / 100).toLocaleString('el-GR') + ' €';
  const TABS = P ? [['programma', 'Πρόγραμμα'], ['minymata', 'Ειδοποιήσεις'], ['psifoi', 'Δημοσκοπήσεις'], ['pliromes', 'Πληρωμές'], ['logariasmos', 'Λογαριασμός']] : [['programma', 'Πρόγραμμα'], ['parousies', 'Παρουσίες'], ['athlites', 'Αθλητές'], ['proponisi', 'Πλάνα'], ['minymata', 'Ειδοποιήσεις'], ['psifoi', 'Δημοσκοπήσεις'], ['logariasmos', 'Λογαριασμός']];
  let me = null, screen = 'login', token = '', team = '', kid = '', msg = '', sub = null, sw = null, miss = '';
  const api = async (p, body) => {
    let r; try { r = await fetch('/api/p/' + p, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch { throw new Error('Δεν υπάρχει σύνδεση. Δοκίμασε ξανά σε λίγο.'); }
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Κάτι δεν πήγε καλά. Δοκίμασε ξανά.'), { status: r.status }); return j;
  };
  const f = (n, l, t, ac, x = 'required') => `<div class="f"><label for="${n}">${l}</label><input id="${n}" name="${n}" type="${t}" autocomplete="${ac}" ${x}></div>`, ln = (k, t) => `<p><button type="button" class="ln" data-go="${k}">${t}</button></p>`;
  const form = (id, t, b, btn, after = '') => `<form class="login" id="${id}"><h1>${t}</h1>${b}<p class="err" id="err" role="alert"></p><button type="submit">${btn}</button>${after}</form>`;
  const np = f('pass', 'Νέος κωδικός', 'password', 'new-password', 'required minlength="8"') + f('again', 'Ξανά ο νέος κωδικός', 'password', 'new-password') + '<p class="hint">Τουλάχιστον 8 χαρακτήρες.</p>';
  const S = {
    login: () => form('login', P ? 'Είσοδος γονέων' : 'Είσοδος προπονητών', f('user', 'Username', 'text', 'username', 'required autocapitalize="none" spellcheck="false"') + f('pass', 'Password', 'password', 'current-password'), 'Σύνδεση', ln('forgot', 'Ξέχασα τον κωδικό μου') + ln('ask', 'Δεν έχω κωδικό, ζητώ πρόσβαση') + (P ? '<p><a href="/proponites">Είσοδος προπονητών</a></p>' : '<p><a href="/goneis">Είσοδος γονέων</a></p>')),
    ask: () => form('ask', 'Αίτημα πρόσβασης', `<p>Ο σύλλογος ελέγχει κάθε αίτημα. Μόλις εγκριθεί, θα λάβεις τους κωδικούς σου.</p>${f('name', 'Το ονοματεπώνυμό σου', 'text', 'name')}${P ? f('kids', 'Ονοματεπώνυμο παιδιού ή παιδιών', 'text', 'off') : ''}${f('email', 'Email', 'email', 'email', '')}${f('phone', 'Κινητό', 'tel', 'tel', '')}<label class="opt"><input type="checkbox" name="ok"><span>Συμφωνώ να χρησιμοποιηθούν τα στοιχεία για την πρόσβαση και την επικοινωνία με τον σύλλογο.</span></label><input name="website" tabindex="-1" autocomplete="off" hidden>`, 'Αποστολή αιτήματος', ln('login', 'Πίσω στη σύνδεση')),
    asked: () => `<div class="login"><h1>Το αίτημα στάλθηκε</h1><p>Θα λάβεις τους κωδικούς όταν το εγκρίνει ο σύλλογος.</p>${ln('login', 'Πίσω στη σύνδεση')}</div>`,
    forgot: () => form('forgot', 'Νέος κωδικός', '<p>Γράψε το username ή το email σου. Θα λάβεις σύνδεσμο για νέο κωδικό.</p>' + f('user', 'Username ή email', 'text', 'username', 'required autocapitalize="none"'), 'Αποστολή συνδέσμου', ln('login', 'Πίσω στη σύνδεση')),
    sent: () => `<div class="login"><h1>Έλεγξε τα μηνύματά σου</h1><p>Αν υπάρχει λογαριασμός με αυτά τα στοιχεία, στείλαμε σύνδεσμο που ισχύει για μία ώρα.</p>${ln('login', 'Πίσω στη σύνδεση')}</div>`,
    first: () => form('first', 'Βάλε δικό σου κωδικό', f('old', 'Ο κωδικός που σου στείλαμε', 'password', 'current-password') + np, 'Αποθήκευση και συνέχεια'),
    reset: () => form('reset', 'Βάλε νέο κωδικό', np, 'Αποθήκευση'),
  };
  // ---- ειδοποιήσεις στη συσκευή
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), solo = matchMedia('(display-mode: standalone)').matches || navigator.standalone, can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const u8 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const bell = () => !can ? (ios && !solo ? '<div class="pushb"><p><b>Ειδοποιήσεις στο iPhone:</b> άνοιξε τη σελίδα στο Safari, πάτησε «Κοινοποίηση» και «Προσθήκη στην οθόνη Αφετηρίας». Μετά άνοιξέ την από το εικονίδιο.</p></div>' : '') : sub ? '' : Notification.permission === 'denied' ? '<div class="pushb"><p>Οι ειδοποιήσεις είναι κλειστές για αυτή τη σελίδα. Άνοιξέ τες από τις ρυθμίσεις του browser.</p></div>' : '<div class="pushb"><p><b>Θέλεις ειδοποιήσεις στο κινητό;</b> Για αλλαγές, ακυρώσεις και δημοσκοπήσεις.</p><button type="button" data-do="push">Ενεργοποίηση</button></div>';
  async function swInit() { if (!can) return; try { sw = await navigator.serviceWorker.register('/eisodos-sw.js'); sub = await sw.pushManager.getSubscription(); if (sub && me) await api('sub', sub.toJSON()); } catch { sub = null; } if (me) draw(); }
  const pushOff = async () => { if (!sub) return; const e = sub.endpoint; try { await api('unsub', { endpoint: e }); } catch {} try { await sub.unsubscribe(); } catch {} sub = null; };
  // ---- οθόνες
  const K = () => me.kids.find(k => k.id === kid) || me.kids[0], T = () => me.teams.find(t => t.id === team) || me.teams[0], pick = (L, v, id, l) => L.length > 1 ? `<div class="pick"><label for="${id}">${l}</label><select class="sel" id="${id}">${L.map(x => `<option value="${E(x.id)}"${x.id === v ? ' selected' : ''}>${E(x.name)}</option>`).join('')}</select></div>` : '';
  const what = x => x.kind === 'training' ? 'Προπόνηση' : x.kind === 'match' ? 'Αγώνας: ' + x.title : x.title || 'Έκτακτη προπόνηση', head = x => `<strong>${wd(x.date)} ${dm(x.date)}, ${E(x.s)}${x.e ? '–' + E(x.e) : ''}</strong>${x.off ? ' <span class="tag">Ακυρώνεται</span>' : ''}<br>${E([what(x), x.venue].filter(Boolean).join(', '))}${x.text ? `<br><span class="mut">${E(x.text)}</span>` : ''}`;
  const V = {
    programma: () => {
      if (P) { const k = K(); return pick(me.kids, k.id, 'kid', 'Παιδί') + `<h2>${E(k.name)}</h2><p class="mut">${E(k.teams.join(', '))}${k.att ? '. Παρουσίες στη σεζόν: ' + k.att.p + ' από ' + k.att.n : ''}</p>` + (k.items.map(x => `<div class="ses">${head(x)}${x.off ? '' : `<div class="ans"><button type="button" data-r="y" data-s="${E(x.key)}" class="${x.r?.v === 'y' ? 'on' : ''}" aria-pressed="${x.r?.v === 'y'}">Θα έρθει</button><button type="button" data-r="n" data-s="${E(x.key)}" class="nope ${x.r?.v === 'n' ? 'on' : ''}" aria-pressed="${x.r?.v === 'n'}">Δεν θα έρθει</button></div>${miss === x.key ? `<form id="miss" data-s="${E(x.key)}"><input class="why" name="why" maxlength="200" aria-label="Λόγος απουσίας" placeholder="Λόγος, αν θέλεις να τον γράψεις"><div class="ans"><button type="submit">Αποστολή</button></div></form>` : x.r?.why ? `<p class="mut">${E(x.r.why)}</p>` : ''}`}</div>`).join('') || '<p class="mut">Δεν υπάρχει κάτι στο πρόγραμμα για τις επόμενες 3 εβδομάδες.</p>'); }
      const t = T(); if (!t) return none; const nm = i => t.ath.find(a => a.id === i)?.name; return pick(me.teams, t.id, 'team', 'Τμήμα') + `<h2>${E(t.name)}</h2>` + (t.items.map(x => `<div class="ses">${head(x)}${x.off ? '' : `<br><span class="mut">Θα έρθουν ${x.yes.length}, δεν θα έρθουν ${x.no.length}, χωρίς απάντηση ${Math.max(0, t.ath.length - x.yes.length - x.no.length)}</span>${x.no.length ? `<p>Λείπουν: ${x.no.map(n => E(nm(n.k)) + (n.why ? ' (' + E(n.why) + ')' : '')).join(', ')}</p>` : ''}`}</div>`).join('') || '<p class="mut">Δεν υπάρχει κάτι στο πρόγραμμα.</p>');
    },
    parousies: () => { const t = T(); if (!t) return none; return pick(me.teams, t.id, 'team', 'Τμήμα') + `<h2>Παρουσίες, ${E(t.name)}</h2><p class="mut">Οι προπονήσεις των τελευταίων 14 ημερών.</p>` + (t.past.map((x, i) => `<details${!x.p && !i ? ' open' : ''}><summary>${wd(x.date)} ${dm(x.date)}, ${E(x.s)}: ${x.p ? x.p.length + ' παρόντες' : 'χωρίς καταγραφή'}</summary><form class="att roll" data-k="${E(x.key)}">${t.ath.map(a => `<label><input type="checkbox" name="p" value="${E(a.id)}"${x.p?.includes(a.id) ? ' checked' : ''}>${E(a.name)}</label>`).join('')}<div class="ans"><button type="button" data-do="all">Όλοι</button><button type="submit">Αποθήκευση</button></div></form></details>`).join('') || '<p class="mut">Δεν έγινε προπόνηση.</p>'); },
    athlites: () => { const t = T(); if (!t) return none; return pick(me.teams, t.id, 'team', 'Τμήμα') + `<h2>${E(t.name)}, ${t.ath.length} αθλητές</h2>` + t.ath.map(a => `<div class="ses"><strong>${E(a.name)}</strong>${a.tel ? `<br><a href="tel:${E(a.tel.replace(/[^\d+]/g, ''))}">${E(a.tel)}</a>` : ''}${a.emer ? `<br><span class="mut">Ανάγκη: ${E(a.emer)}</span>` : ''}${a.med ? `<br><b>Προσοχή: ${E(a.med)}</b>` : ''}</div>`).join(''); },
    proponisi: () => { const t = T(), N = ['Προθέρμανση', 'Τεχνική', 'Τακτική', 'Παιχνίδι', 'Φυσική κατάσταση', 'Αποθεραπεία']; if (!t) return none; return pick(me.teams, t.id, 'team', 'Τμήμα') + `<h2>Πλάνα προπόνησης</h2>${t.plans.map(p => `<div class="note"><h3>${wd(p.d)} ${dm(p.d)}${p.t ? ', ' + E(p.t) : ''}</h3>${p.st.map((x, i) => x.m || x.x ? `<p><b>${N[i]}${x.m ? ', ' + E(x.m) + ' λεπτά' : ''}</b>${x.x ? '\n' + E(x.x) : ''}</p>` : '').join('')}</div>`).join('') || '<p class="mut">Δεν υπάρχει πλάνο για τις επόμενες ημέρες.</p>'}${t.links.length ? `<h2 style="margin-top:22px">Υλικό</h2>${t.links.map(x => `<p><a href="${E(x.url)}" target="_blank" rel="noopener noreferrer">${E(x.t)}</a> <span class="mut">${E(x.kd || '')}</span></p>`).join('')}` : ''}`; },
    minymata: () => bell() + me.notices.map(n => `<article class="note"><h3>${E(n.t)}</h3><span class="mut">${fd(n.at)}, ${n.at.slice(11)}</span><p>${E(n.b)}</p>${n.ask ? `<form class="rep" data-id="${E(n.id)}"><label>Η απάντησή σου<textarea name="t" rows="2" maxlength="1000">${E(n.mine)}</textarea></label><div class="ans"><button type="submit">${n.mine ? 'Αλλαγή απάντησης' : 'Αποστολή απάντησης'}</button></div></form>` : ''}</article>`).join('') + (me.notices.length ? '' : '<p class="mut">Δεν υπάρχει ειδοποίηση.</p>') + (P || !me.teams.length ? '' : `<h2 style="margin-top:24px">Νέα ειδοποίηση προς γονείς</h2><p class="mut">Στέλνεται μόνο αφού την εγκρίνει ο σύλλογος.</p><form id="propose">${f('t', 'Τίτλος', 'text', 'off', 'required maxlength="80"')}<label>Κείμενο<textarea name="b" rows="4" maxlength="600" required></textarea></label>${me.teams.map(t => `<label class="opt"><input type="checkbox" name="tm" value="${E(t.id)}">${E(t.name)}</label>`).join('')}<label class="opt"><input type="checkbox" name="ask">Να μπορούν να απαντήσουν</label><button type="submit">Υποβολή για έγκριση</button></form>${me.props.map(x => `<p>${E(x.t)}, ${fd(x.at)}: <span class="mut">${{ pend: 'περιμένει έγκριση', on: 'στάλθηκε', no: 'δεν εγκρίθηκε' }[x.st] || 'περιμένει έγκριση'}</span></p>`).join('')}`),
    psifoi: () => me.polls.map(x => `<form class="note vote" data-id="${E(x.id)}"><h3>${E(x.q)}</h3><span class="mut">${[x.open ? x.until ? 'Έως ' + fd(x.until) : '' : 'Έκλεισε', x.multi ? 'Μπορείς να διαλέξεις πολλά' : '', x.anon ? 'Ανώνυμη: ο σύλλογος βλέπει μόνο τα σύνολα' : ''].filter(Boolean).join('. ')}</span>${x.o.map((o, i) => `<label class="opt"><input type="${x.multi ? 'checkbox' : 'radio'}" name="o" value="${i}"${x.mine?.includes(i) ? ' checked' : ''}${x.open ? '' : ' disabled'}>${E(o)}</label>`).join('')}${x.open ? `<button type="submit">${x.mine ? 'Αλλαγή απάντησης' : 'Υποβολή'}</button>` : ''}${x.mine ? '<p class="saved">Έχεις απαντήσει.</p>' : ''}</form>`).join('') || '<p class="mut">Δεν υπάρχει δημοσκόπηση.</p>',
    pliromes: () => { const k = K(); return pick(me.kids, k.id, 'kid', 'Παιδί') + `<h2>Πληρωμές που έχουν καταχωριστεί</h2>${k.pays.length ? `<table><thead><tr><th>Ημερομηνία</th><th>Για</th><th>Ποσό</th></tr></thead><tbody>${k.pays.map(p => `<tr><td>${fd(p.d)}</td><td>${E(p.f)}</td><td>${eur(p.amt)}</td></tr>`).join('')}</tbody></table>` : '<p class="mut">Δεν έχει καταχωριστεί πληρωμή.</p>'}<p class="hint">Για το υπόλοιπο ή αν λείπει πληρωμή, ρώτησε τη γραμματεία.</p>`; },
    logariasmos: () => bell() + `<p>${E(me.name)}, username: <b>${E(me.username)}</b></p>${sub ? '<p>Οι ειδοποιήσεις είναι ενεργές σε αυτή τη συσκευή. <button type="button" class="ln" data-do="off">Απενεργοποίηση</button></p>' : ''}<h2 style="margin-top:20px">Αλλαγή κωδικού</h2><form class="acct" id="change">${f('old', 'Τωρινός κωδικός', 'password', 'current-password')}${np}<p class="err" id="err" role="alert"></p><button type="submit">Αλλαγή κωδικού</button></form>`,
  };
  const none = '<p class="mut">Δεν σου έχει ανατεθεί ακόμη τμήμα.</p>', tab = () => { const h = location.hash.slice(1); return TABS.some(t => t[0] === h) ? h : 'programma'; };
  function draw() {
    $('out').hidden = !me && screen !== 'first'; if (!me) { $('app').innerHTML = S[screen](); $('app').querySelector('input:not([hidden])')?.focus(); return; }
    const t = tab(), np_ = me.polls.filter(x => x.open && !x.mine).length;
    $('app').innerHTML = `<div class="hello"><div><h1>${E(me.name)}</h1></div></div><nav class="tabs" aria-label="Ενότητες">${TABS.map(([k, l]) => `<a href="#${k}"${k === t ? ' aria-current="page"' : ''}>${l}${k === 'psifoi' && np_ ? ` (${np_})` : ''}</a>`).join('')}</nav><div class="panel">${msg ? `<p class="saved" role="status">${E(msg)}</p>` : ''}${t === 'programma' ? bell() : ''}${V[t]()}</div>`; msg = '';
  }
  async function load() {
    try { const j = await api('me'); if (j.mustChange) { me = null; screen = 'first'; } else if (j.role !== ROLE) { location.replace((j.role === 'c' ? '/proponites' : '/goneis') + location.hash); return; } else me = j; }
    catch (e) { me = null; if (e.status === 401) screen = 'login'; else { $('app').innerHTML = `<p class="panel err">${E(e.message)}</p>`; $('out').hidden = e.status !== 403; return; } }
    draw();
  }
  const act = async (p, b, t) => { try { await api(p, b); msg = t; await load(); } catch (e) { msg = e.message; draw(); } };
  document.addEventListener('change', e => { if (e.target.id === 'kid') { kid = e.target.value; draw(); } if (e.target.id === 'team') { team = e.target.value; draw(); } });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.go) { screen = d.go; draw(); }
    if (d.r) { const x = K().items.find(y => y.key === d.s); if (x.r?.v === d.r) { miss = ''; return act('rsvp', { kid: K().id, s: d.s, v: '' }, 'Η απάντηση αναιρέθηκε.'); } miss = d.r === 'n' ? d.s : ''; return act('rsvp', { kid: K().id, s: d.s, v: d.r }, d.r === 'y' ? 'Δηλώθηκε ότι θα έρθει.' : 'Δηλώθηκε ότι δεν θα έρθει.'); }
    if (d.do === 'all') b.form.querySelectorAll('[name=p]').forEach(x => x.checked = true);
    if (d.do === 'off') { await pushOff(); msg = 'Οι ειδοποιήσεις απενεργοποιήθηκαν σε αυτή τη συσκευή.'; draw(); }
    if (d.do === 'push') { b.disabled = true; try { if (await Notification.requestPermission() === 'granted') { sw ??= await navigator.serviceWorker.register('/eisodos-sw.js'); await navigator.serviceWorker.ready; const n = await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(me.push) }); await api('sub', n.toJSON()); sub = n; msg = 'Οι ειδοποιήσεις ενεργοποιήθηκαν.'; } } catch { msg = 'Οι ειδοποιήσεις δεν ενεργοποιήθηκαν. Δοκίμασε ξανά ή άνοιξε τη σελίδα με Chrome ή Safari.'; } draw(); }
  });
  $('out').addEventListener('click', async () => { await pushOff(); try { await api('logout', {}); } catch {} me = null; screen = 'login'; history.replaceState(null, '', location.pathname); draw(); });
  document.addEventListener('submit', async e => {
    e.preventDefault(); const t = e.target, D = new FormData(t), v = Object.fromEntries(D), id = t.id;
    if (id === 'miss') { miss = ''; return act('rsvp', { kid: K().id, s: t.dataset.s, v: 'n', why: v.why }, 'Ο λόγος στάλθηκε.'); }
    if (t.matches('.att')) return act('att', { team: T().id, key: t.dataset.k, p: D.getAll('p') }, 'Οι παρουσίες αποθηκεύτηκαν.');
    if (t.matches('.rep')) return act('reply', { id: t.dataset.id, t: v.t }, v.t.trim() ? 'Η απάντηση στάλθηκε.' : 'Η απάντηση σβήστηκε.');
    if (t.matches('.vote')) return act('vote', { id: t.dataset.id, o: D.getAll('o').map(Number) }, 'Η απάντησή σου καταχωρίστηκε.');
    if (id === 'propose') return act('propose', { t: v.t, b: v.b, ask: !!v.ask, tm: D.getAll('tm') }, 'Η ειδοποίηση περιμένει έγκριση.');
    const err = $('err'), b = t.querySelector('[type=submit]'); err.textContent = '';
    if ('again' in v && v.pass !== v.again) { err.textContent = 'Οι δύο κωδικοί δεν είναι ίδιοι.'; return; }
    b.disabled = true;
    try {
      if (id === 'login') await api('login', v);
      if (id === 'ask') { await api('ask', { ...v, role: ROLE }); screen = 'asked'; draw(); return; }
      if (id === 'forgot') { await api('forgot', v); screen = 'sent'; draw(); return; }
      if (id === 'first' || id === 'change') await api('password', v);
      if (id === 'reset') await api('reset', { token, pass: v.pass });
      if (id === 'change') msg = 'Ο κωδικός άλλαξε.';
      await load(); if (sub && me) await api('sub', sub.toJSON()).catch(() => {});
    } catch (x) { err.textContent = x.message; b.disabled = false; }
  });
  addEventListener('hashchange', () => { if (me) { draw(); $('app').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && me && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) load(); });
  const r = /^#r-([a-f0-9]{64})$/.exec(location.hash);
  if (r) { token = r[1]; screen = 'reset'; history.replaceState(null, '', location.pathname); draw(); } else load(); swInit();
}
