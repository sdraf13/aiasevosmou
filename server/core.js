// Κοινοί κανόνες Lifelong: χρεώσεις, προπονήσεις, έγκριση αίτησης, τι βλέπει το μέλος.
// Χωρίς βάση και χωρίς δίκτυο: δουλεύει πάνω σε έγγραφα D = { συλλογή: { id: δεδομένα } },
// τα ίδια που κρατά η εφαρμογή διαχείρισης. Οι χρεώσεις πρέπει να συμφωνούν με το manage.html.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.AiasCore = make();
})(this, function () {
  const p2 = n => String(n).padStart(2, '0');
  const D8 = s => { const [a, b, c] = s.split('-'); return new Date(Date.UTC(+a, b - 1, +c)); };
  const add = (s, n) => { const d = D8(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const list = (D, c) => Object.entries(D[c] || {}).map(([id, d]) => ({ ...d, id }));
  const setts = D => ({ start: '2026-09', end: '2027-05', ...(D.settings || {}).main });
  const isLife = (D, t) => D.teams?.[t]?.cat === 'life';
  const teamsOf = a => [a.team, ...(a.also || [])].filter(Boolean);

  function months(D) {
    const { start, end } = setts(D), r = []; let [y, m] = start.split('-').map(Number);
    for (let i = 0; i < 24; i++) { const k = y + '-' + p2(m); if (k > end) break; r.push(k); if (++m > 12) { m = 1; y++; } }
    return r;
  }
  const inSeason = (D, d) => !!d && d >= setts(D).start.slice(0, 4) + '-06-01';

  // Παρουσίες μέλους ανά μήνα, από όλα τα τμήματα Lifelong
  function presence(D, id) {
    const o = {};
    for (const doc of list(D, 'att')) {
      const t = doc.id.split('~')[0];
      if (D.teams?.[t] && !isLife(D, t)) continue;
      for (const [k, x] of Object.entries(doc.d || {})) if ((x.p || []).includes(id)) { const m = k.slice(-10, -3); o[m] = (o[m] || 0) + 1; }
    }
    return o;
  }

  // Δικό του ποσό, αλλιώς εκπτωτικό πακέτο, αλλιώς του τμήματος
  function rateOf(D, a) {
    const base = +(D.teams?.[a.team]?.fee ?? 0), p = D.packs?.[a.pack];
    if (a.fee != null) return +a.fee;
    if (!p || (p.cat && (p.cat === 'life') !== isLife(D, a.team))) return base;
    const v = p.kind === 'pct' ? base * (100 - p.val) / 100 : p.kind === 'price' ? Math.min(base, +p.val) : base - p.val;
    return Math.max(0, Math.round(v * 100) / 100);
  }

  // Οφειλές περασμένων ετών (a.old), χωριστά από τη φετινή συνδρομή
  function oldOf(a) {
    return (a.old || []).map(x => ({ y: x.y, f: x.f, what: x.what || '', amt: +x.amt,
      open: Math.max(0, +x.amt - (x.pays || []).reduce((s, p) => s + +p.amt, 0)) })).filter(x => x.open > 0);
  }

  // Ένας μήνας χρεώνεται ολόκληρος με την πρώτη παρουσία, εκτός αν έχει οριστεί αλλιώς (a.lm)
  function account(D, id, today) {
    const a = { ...D.athletes[id], id }, life = isLife(D, a.team), pres = presence(D, id);
    const rate = rateOf(D, a);
    const pays = (a.pays || []).filter(p => inSeason(D, p.d)).sort((x, y) => y.d.localeCompare(x.d));
    const paid = pays.reduce((s, p) => s + +p.amt, 0), kit = life ? +(a.kit ?? 0) : 0;
    let left = paid - kit, total = kit + (life ? 0 : rate); const rows = [];
    if (life) for (const m of months(D)) {
      const own = a.lm?.[m], c = own ? +own.amt || 0 : pres[m] ? rate : 0;
      total += c;
      const st = !c ? (own ? 'exempt' : 'none') : left >= c ? 'paid' : left > 0 ? 'part' : 'due';
      if (m <= today.slice(0, 7) || own) rows.push({ month: m, charge: c, state: st, visits: pres[m] || 0, open: Math.max(0, Math.min(c, c - left)) });
      left -= c;
    }
    const old = oldOf(a);
    return { old, oldDebt: old.reduce((s, x) => s + x.open, 0), rate, life, kit, total, paid, debt: Math.max(0, total - paid), credit: life ? Math.max(0, paid - total) : 0, rows,
      pays: pays.map(p => ({ d: p.d, amt: +p.amt, how: p.how || '', f: p.f || 'Συνδρομή' })) };
  }

  // Όσα φαίνονται στο μέλος για τις επόμενες μέρες. Οι εσωτερικές σημειώσεις δεν βγαίνουν ποτέ εδώ.
  function agenda(D, a, today, days = 28, kind = 'life') {
    const ours = t => !!D.teams?.[t] && isLife(D, t) === (kind === 'life');
    const mine = teamsOf(a).filter(t => ours(t) && !D.teams[t].hold), out = [], ev = D.events || {};
    const coach = l => (l || []).map(c => D.coaches?.[c]?.name).filter(Boolean), venue = v => D.venues?.[v]?.name || '';
    for (let i = 0; i < days; i++) {
      const d = add(today, i), wd = D8(d).getUTCDay();
      if (a.from && d < a.from) continue;
      for (const s of list(D, 'slots')) {
        if (!mine.includes(s.team) || +s.day !== wd || (s.from && s.from > d) || (s.to && d >= s.to) || s.gap?.some(g => g.f <= d && d <= g.t)) continue;
        const sub = coach(ev['c_' + s.id + '_' + d]?.coaches);
        out.push({ kind: 'training', key: s.id + '_' + d, team: s.team, date: d, s: s.s, e: s.e, title: D.teams[s.team].name, venue: venue(s.venue),
          coaches: sub.length ? sub : coach(s.coaches?.length ? s.coaches : D.teams[s.team].coaches), off: !!ev['x_' + s.id + '_' + d] });
      }
    }
    const events = list(D, 'events').filter(e => ['match', 'extra', 'meet'].includes(e.kind) && e.date >= today && (e.pub ? (e.team ? mine.includes(e.team) : kind === 'life' ? !e.u || e.u === 'life' : e.u !== 'life') : e.kind !== 'meet' && mine.includes(e.team)))
      .map(e => ({ kind: e.kind, key: e.id, team: e.team || '', date: e.date, s: e.s || '', e: e.e || '', title: (e.title || '') + (e.res ? ' ' + e.res : ''), venue: venue(e.venue) || e.pl || '', text: e.pub ? e.note || '' : '' }));
    const by = (x, y) => (x.date + x.s).localeCompare(y.date + y.s);
    return { trainings: out.sort(by), events: events.sort(by) };
  }

  function portal(D, id, today) {
    const a = D.athletes?.[id];
    if (!a || a.off || a.conf || !teamsOf(a).some(t => isLife(D, t))) return null;
    const mine = teamsOf(a);
    return {
      today, season: setts(D).start.slice(0, 4) + '-' + setts(D).end.slice(0, 4), name: a.name, email: a.email || '', phone: a.phone || '', from: a.from || '',
      teams: mine.filter(t => isLife(D, t)).map(t => D.teams[t].hold ? 'Αναμονή για τμήμα' : D.teams[t].name),
      news: list(D, 'news').filter(n => (!n.team || mine.includes(n.team)) && (!n.d || n.d <= today) && (!n.until || n.until >= today))
        .sort((x, y) => (!!y.pin - !!x.pin) || String(y.d).localeCompare(String(x.d))).slice(0, 30).map(n => ({ title: n.title, body: n.body || '', d: n.d || '', pin: !!n.pin })),
      ...agenda(D, { ...a, id }, today), account: account(D, id, today),
    };
  }

  // ---- Έγκριση
  const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ').trim();
  const nameKey = s => norm(s).split(/[^a-zα-ω]+/).filter(Boolean).sort().join(' ');
  const digits = s => String(s || '').replace(/\D/g, '').slice(-10);
  // Υπάρχει ήδη μέλος που μοιάζει με τον αιτούντα; (ίδιο όνομα ή ίδια επικοινωνία)
  // Στην ακαδημία μετρά μόνο το όνομα, γιατί τα αδέλφια έχουν την ίδια επικοινωνία.
  const matches = (D, app) => app.kind === 'aca' ? list(D, 'athletes').filter(a => !isLife(D, a.team) && nameKey(a.name) === nameKey(app.last_name + ' ' + app.first_name)).map(a => ({ id: a.id, name: a.name }))
    : list(D, 'athletes').filter(a => !a.conf && isLife(D, a.team) && (nameKey(a.name) === nameKey(app.last_name + ' ' + app.first_name)
    || (app.email && norm(a.email) === norm(app.email)) || (app.phone && digits(a.phone) === digits(app.phone)))).map(a => ({ id: a.id, name: a.name }));
  // Το έγγραφο του μέλους μετά την έγκριση. Σε υπάρχον μέλος συμπληρώνονται μόνο τα κενά του.
  function memberFrom(D, app, { team, from, link }) {
    const old = link ? D.athletes?.[link] : null;
    const base = { name: (app.last_name + ' ' + app.first_name).trim(), phone: app.phone || '', email: app.email || '', dob: app.birth_date || '',
      ...(app.kind === 'aca' ? { parent: app.parent || '', note: app.clothing_size ? 'Μέγεθος: ' + app.clothing_size : '' } : {}) };
    if (!old) return { ...base, team, also: [], pays: [], ...(from ? { from } : {}) };
    const n = { ...old, off: false }; delete n.conf; for (const k in base) if (!n[k]) n[k] = base[k];
    if (team !== n.team) { n.team = team; n.also = (n.also || []).filter(x => x !== team); }
    if (from) n.from = from;
    return n;
  }
  const GR = { α:'a',β:'v',γ:'g',δ:'d',ε:'e',ζ:'z',η:'i',θ:'th',ι:'i',κ:'k',λ:'l',μ:'m',ν:'n',ξ:'x',ο:'o',π:'p',ρ:'r',σ:'s',τ:'t',υ:'y',φ:'f',χ:'ch',ψ:'ps',ω:'o' };
  const latin = s => norm(s).replace(/ου/g, 'ou').replace(/[α-ω]/g, c => GR[c] || '').replace(/[^a-z0-9]/g, '');
  // «ΠΑΠΑΔΟΠΟΥΛΟΣ ΓΙΩΡΓΟΣ» → papadopoulos.g, και papadopoulos.g2 αν υπάρχει ήδη
  function username(name, taken) {
    const [l, f] = String(name).trim().split(/\s+/), b = (latin(l) || 'melos').slice(0, 20) + (f && latin(f) ? '.' + latin(f)[0] : '');
    for (let i = 1; ; i++) { const u = i > 1 ? b + i : b; if (!taken(u)) return u; }
  }
  return { months, presence, rateOf, account, agenda, portal, matches, memberFrom, username, isLife, teamsOf, add, list };
});
