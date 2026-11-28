// Αίτηση εγγραφής μέλους: πεδία, όροι συμμετοχής, έλεγχος και σελίδα /aitisi.
// Η αίτηση μένει «σε αναμονή» μέχρι να την εγκρίνει ο διαχειριστής.
const { groupIds } = require('./schedule');

const TERMS_VERSION = '1.0';
const CLUB_EMAIL = process.env.CLUB_EMAIL || 'info@aiasevosmou.gr';

const GENDERS = ['Άνδρας', 'Γυναίκα', 'Άλλο', 'Επιθυμώ να μην δηλώσω'];
const GOALS = ['Βελτίωση φυσικής κατάστασης', 'Εκμάθηση βόλεϊ', 'Ευεξία', 'Κοινωνικοποίηση', 'Συμμετοχή σε αγώνες', 'Διασκέδαση', 'Άλλο'];
const HELP = ['Γιατρός', 'Φυσικοθεραπευτής', 'Εκπαιδευτικός', 'Γραφίστας', 'Φωτογράφος', 'Videographer', 'Νομικός', 'Marketing', 'IT Support', 'Χορηγίες', 'Διοργάνωση εκδηλώσεων', 'Άλλο'];
const MEDIA = {
  photo_video: 'Επιτρέπω χρήση φωτογραφιών και βίντεο',
  photo: 'Επιτρέπω μόνο φωτογραφίες',
  video: 'Επιτρέπω μόνο βίντεο',
  none: 'Δεν επιτρέπω δημοσίευση',
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function termsHtml(season) {
  return `
<p><b>Δηλώνω ότι έχω ενημερωθεί για τους όρους συμμετοχής και τους αποδέχομαι.</b></p>
<ol>
<li>Συμμετέχω στις προπονήσεις και τις δραστηριότητες του τμήματος βόλεϊ ενηλίκων του Α.Π.Σ. Αίας Ευόσμου με δική μου ευθύνη.</li>
<li>Έχω κάνει τις απαραίτητες ιατρικές εξετάσεις, μαζί με καρδιολογικό έλεγχο, και δεν υπάρχει λόγος υγείας που να με εμποδίζει να αθλούμαι. Θα ενημερώνω τους προπονητές για κάθε αλλαγή στην υγεία μου.</li>
<li>Δεν θα εγείρω αξιώσεις κατά του συλλόγου για τραυματισμό ή ζημιά που θα πάθω κατά τη συμμετοχή μου.</li>
<li>Η μηνιαία συνδρομή για την περίοδο ${esc(season.name)} είναι ${esc(String(season.fee).replace('.', ','))} € και πληρώνεται στην αρχή κάθε μήνα.</li>
<li>Σέβομαι τους συναθλητές, τους προπονητές, τους κανόνες του συλλόγου και των γηπέδων.</li>
<li>Συναινώ στη χρήση του ονόματός μου σε ανακοινώσεις του συλλόγου (π.χ. συνθέσεις, αποτελέσματα). Για φωτογραφίες και βίντεο ισχύει η επιλογή που κάνω στην αίτηση.</li>
</ol>
<h3>Προσωπικά δεδομένα</h3>
<p>Ο σύλλογος χρησιμοποιεί τα στοιχεία της αίτησης μόνο για τη λειτουργία του τμήματος: εγγραφή, επικοινωνία, υπενθυμίσεις προπονήσεων, συνδρομές και επικοινωνία σε περίπτωση έκτακτης ανάγκης, σύμφωνα με τον Γενικό Κανονισμό Προστασίας Δεδομένων (ΕΕ) 2016/679. Τις πληροφορίες υγείας τις βλέπουν μόνο οι υπεύθυνοι και οι προπονητές του τμήματος.</p>
<p>Μπορείς οποτεδήποτε να ζητήσεις πρόσβαση, διόρθωση ή διαγραφή των στοιχείων σου, ή να ανακαλέσεις μια συγκατάθεση, στέλνοντας email στο <b>${esc(CLUB_EMAIL)}</b>. Η αποδοχή των όρων καταγράφεται χωριστά από τις επιλογές σου για φωτογραφίες, βίντεο, newsletter και χορηγούς.</p>`;
}

// Έλεγχος αίτησης. Επιστρέφει { errors } ή { member, details }
function parseApplication(b, season, normalizePhone, today) {
  const t = (k, n = 120) => String(b[k] ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
  const list = (k, allowed) => [].concat(b[k] || []).filter(x => allowed.includes(x));
  const yes = k => b[k] === true || b[k] === 'on' || b[k] === 'true';
  const e = {};
  const d = {
    last_name: t('last_name', 60), first_name: t('first_name', 60), birth_date: t('birth_date', 10),
    address: t('address'), city: t('city', 60), postal_code: t('postal_code', 10), gender: t('gender', 40),
    phone: t('phone', 30), email: t('email').toLowerCase(), group: t('group', 10),
    emergency_name: t('emergency_name', 80), emergency_relation: t('emergency_relation', 40), emergency_phone: t('emergency_phone', 30),
    health_notes: String(b.health_notes ?? '').trim().slice(0, 1000), medication: t('medication', 3), medication_notes: t('medication_notes', 300),
    goals: list('goals', GOALS), goals_other: t('goals_other', 120),
    help: list('help', HELP), help_other: t('help_other', 120),
    gdpr: yes('gdpr'), media: MEDIA[b.media] ? b.media : '', reminders: yes('reminders'), newsletter: yes('newsletter'), sponsors: yes('sponsors'),
    terms: yes('terms'), declaration: yes('declaration'), signature: t('signature', 80),
  };
  if (d.last_name.length < 2) e.last_name = 'Γράψε το επώνυμό σου.';
  if (d.first_name.length < 2) e.first_name = 'Γράψε το όνομά σου.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.birth_date) || d.birth_date > today || d.birth_date < '1920-01-01') e.birth_date = 'Γράψε την ημερομηνία γέννησης.';
  if (d.postal_code && !/^\d{3}\s?\d{2}$/.test(d.postal_code)) e.postal_code = 'Ο Τ.Κ. έχει 5 ψηφία.';
  if (d.gender && !GENDERS.includes(d.gender)) e.gender = 'Διάλεξε από τη λίστα.';
  const phone = normalizePhone(d.phone);
  if (!phone) e.phone = 'Γράψε ελληνικό κινητό, π.χ. 69XXXXXXXX.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) e.email = 'Το email δεν φαίνεται σωστό.';
  if (!groupIds().includes(d.group)) e.group = 'Διάλεξε γκρουπ.';
  if (d.emergency_name.length < 2) e.emergency_name = 'Γράψε ένα πρόσωπο για έκτακτη ανάγκη.';
  if (!/^\+?[\d\s\-()]{10,}$/.test(d.emergency_phone)) e.emergency_phone = 'Γράψε τηλέφωνο με 10 ψηφία.';
  if (!['yes', 'no'].includes(d.medication)) e.medication = 'Απάντησε Ναι ή Όχι.';
  if (!d.gdpr) e.gdpr = 'Χρειάζεται η αποδοχή της πολιτικής προστασίας δεδομένων.';
  if (!d.media) e.media = 'Διάλεξε τι επιτρέπεις για φωτογραφίες και βίντεο.';
  if (!d.reminders) e.reminders = 'Χρειάζεται για να σου στέλνουμε τις υπενθυμίσεις προπόνησης.';
  if (!d.terms) e.terms = 'Χρειάζεται η αποδοχή των όρων συμμετοχής.';
  if (!d.declaration) e.declaration = 'Χρειάζεται η αποδοχή της δήλωσης μέλους.';
  if (d.signature.length < 4) e.signature = 'Γράψε το ονοματεπώνυμό σου ως υπογραφή.';
  if (Object.keys(e).length) return { errors: e };
  const details = { ...d, phone: '+' + phone, signed_on: today, season: season.name, terms_version: TERMS_VERSION, submitted_at: new Date().toISOString() };
  return { member: { name: `${d.first_name} ${d.last_name}`, email: d.email, phone, groupId: d.group, details } };
}

// Για τη διαχείριση: τα στοιχεία της αίτησης σε ενότητες
const fmtDay = x => x ? x.split('-').reverse().join('/') : '';
function detailSections(d) {
  if (!d) return [];
  const yn = v => v ? 'Ναι' : 'Όχι';
  const age = d.birth_date ? Math.floor((Date.now() - new Date(d.birth_date + 'T00:00:00Z')) / 31557600000) : '';
  return [
    ['Προσωπικά στοιχεία', [['Επώνυμο', d.last_name], ['Όνομα', d.first_name], ['Γέννηση', d.birth_date ? `${fmtDay(d.birth_date)} (${age} ετών)` : ''],
      ['Διεύθυνση', [d.address, d.city, d.postal_code].filter(Boolean).join(', ')], ['Φύλο', d.gender]]],
    ['Επικοινωνία', [['Κινητό', d.phone], ['Email', d.email], ['Γκρουπ', d.group]]],
    ['Έκτακτη ανάγκη', [['Ονοματεπώνυμο', d.emergency_name], ['Σχέση', d.emergency_relation], ['Τηλέφωνο', d.emergency_phone]]],
    ['Ιατρικές πληροφορίες', [['Θέμα υγείας', d.health_notes || 'Κανένα'], ['Φαρμακευτική αγωγή', d.medication === 'yes' ? `Ναι${d.medication_notes ? ': ' + d.medication_notes : ''}` : 'Όχι']]],
    ['Στόχοι', [['Επιλογές', [...(d.goals || []), d.goals_other].filter(Boolean).join(', ') || '–']]],
    ['Μπορεί να βοηθήσει ως', [['Επιλογές', [...(d.help || []), d.help_other].filter(Boolean).join(', ') || '–']]],
    ['Συγκαταθέσεις', [['Πολιτική προστασίας δεδομένων', yn(d.gdpr)], ['Φωτογραφίες / βίντεο', MEDIA[d.media] || '–'], ['Υπενθυμίσεις email/SMS', yn(d.reminders)],
      ['Newsletter', yn(d.newsletter)], ['Email σε χορηγούς', yn(d.sponsors)],
      ['Όροι συμμετοχής', d.terms ? `Αποδέχθηκε (περίοδος ${d.season}, έκδοση ${d.terms_version})` : 'Όχι'], ['Δήλωση μέλους', yn(d.declaration)],
      ['Υπογραφή', `${d.signature} · ${fmtDay(d.signed_on)}`]]],
  ];
}

// ---------- Σελίδα /aitisi ----------
function applicationPage(season, today) {
  const field = (name, label, input, hint = '') => `<div class="field"><label for="f-${name}">${label}</label>${input}${hint ? `<span class="hint">${hint}</span>` : ''}<span class="err" data-for="${name}"></span></div>`;
  const inp = (name, attrs = '') => `<input id="f-${name}" name="${name}" ${attrs}>`;
  const checks = (name, items) => `<div class="checks">${items.map((x, i) => `<label><input type="checkbox" name="${name}" value="${esc(x)}" id="f-${name}-${i}"><span>${esc(x)}</span></label>`).join('')}</div>`;
  const consent = (name, text, req) => `<label class="consent" for="f-${name}"><input type="checkbox" id="f-${name}" name="${name}"><span>${text}${req ? '' : ' <em>(προαιρετικό)</em>'}</span></label><span class="err" data-for="${name}"></span>`;
  const step = (n, title, body) => `<fieldset class="step"><legend><span class="num">${String(n).padStart(2, '0')}</span>${title}</legend>${body}</fieldset>`;
  return `<!doctype html>
<html lang="el"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Αίτηση εγγραφής · Αίας Ευόσμου Volleyball</title>
<link rel="icon" href="images/logo.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Commissioner:wght@400;500;600&family=Fira+Sans+Extra+Condensed:wght@600;700&family=Gochi+Hand&display=swap">
<link rel="stylesheet" href="styles.css">
</head><body>
<header class="site-header"><div class="wrap">
<a class="brand" href="/"><img src="images/logo-white.png" alt="Σήμα Αίαντα Ευόσμου"><span>Αίας Ευόσμου<small>VOLLEYBALL</small></span></a>
<nav class="nav app-nav"><a href="/">← Αρχική</a></nav>
</div></header>
<main class="section app-page"><div class="wrap">
<div class="section-head">
<p class="eyebrow">Περίοδος ${esc(season.name)}</p>
<h2>Αίτηση εγγραφής μέλους</h2>
<hr class="rule">
<p>Συμπλήρωσε τα στοιχεία σου για να γίνεις μέλος του τμήματος βόλεϊ ενηλίκων. Η αίτηση ελέγχεται από τον υπεύθυνο του τμήματος και μετά την έγκριση αρχίζεις να παίρνεις υπενθυμίσεις για τις προπονήσεις του γκρουπ σου.</p>
</div>
<form class="register application" id="app-form" novalidate>
${step(1, 'Προσωπικά στοιχεία', `<div class="grid2">
${field('last_name', 'Επώνυμο', inp('last_name', 'autocomplete="family-name" required'))}
${field('first_name', 'Όνομα', inp('first_name', 'autocomplete="given-name" required'))}
${field('birth_date', 'Ημερομηνία γέννησης', inp('birth_date', `type="date" max="${today}" required`))}
${field('gender', 'Φύλο <em>(προαιρετικό)</em>', `<select id="f-gender" name="gender"><option value="">Επιλέξτε…</option>${GENDERS.map(g => `<option>${g}</option>`).join('')}</select>`)}
${field('address', 'Διεύθυνση κατοικίας <em>(προαιρετικό)</em>', inp('address', 'autocomplete="street-address"'))}
<div class="grid2 tight">
${field('city', 'Πόλη', inp('city', 'autocomplete="address-level2"'))}
${field('postal_code', 'Τ.Κ.', inp('postal_code', 'inputmode="numeric" autocomplete="postal-code" maxlength="6"'))}
</div></div>`)}
${step(2, 'Στοιχεία επικοινωνίας', `<div class="grid2">
${field('phone', 'Κινητό τηλέφωνο', inp('phone', 'type="tel" inputmode="tel" autocomplete="tel" placeholder="69XXXXXXXX" required'))}
${field('email', 'Email', inp('email', 'type="email" autocomplete="email" required'))}
</div>
<div class="field"><span class="flabel">Γκρουπ</span><div class="group-pick">${groupIds().map(g => `<label><input type="radio" name="group" value="${g}" id="f-group-${g}"><span>${g}</span></label>`).join('')}</div><span class="err" data-for="group"></span></div>`)}
${step(3, 'Στοιχεία έκτακτης ανάγκης', `<div class="grid3">
${field('emergency_name', 'Ονοματεπώνυμο', inp('emergency_name', 'required'))}
${field('emergency_relation', 'Σχέση <em>(προαιρετικό)</em>', inp('emergency_relation', 'placeholder="π.χ. σύζυγος"'))}
${field('emergency_phone', 'Τηλέφωνο', inp('emergency_phone', 'type="tel" inputmode="tel" required'))}
</div>`)}
${step(4, 'Ιατρικές πληροφορίες', `
${field('health_notes', 'Υπάρχει κάποιο θέμα υγείας που πρέπει να γνωρίζουν οι προπονητές; <em>(προαιρετικό)</em>', '<textarea id="f-health_notes" name="health_notes" rows="3" maxlength="1000"></textarea>')}
<div class="field"><span class="flabel">Λαμβάνετε φαρμακευτική αγωγή;</span>
<div class="inline-radios"><label><input type="radio" name="medication" value="yes" id="f-med-yes"> Ναι</label><label><input type="radio" name="medication" value="no" id="f-med-no"> Όχι</label></div>
<span class="err" data-for="medication"></span></div>
<div class="field" id="med-notes" hidden><label for="f-medication_notes">Ποια; <em>(προαιρετικό)</em></label><input id="f-medication_notes" name="medication_notes" maxlength="300"></div>
<p class="hint">Τις πληροφορίες υγείας τις βλέπουν μόνο οι υπεύθυνοι και οι προπονητές του τμήματος.</p>`)}
${step(5, 'Προσωπικοί στόχοι', `<p class="hint">Τι θα ήθελες να πετύχεις συμμετέχοντας; Μπορείς να διαλέξεις περισσότερα από ένα.</p>
${checks('goals', GOALS)}<input id="f-goals_other" name="goals_other" class="other" placeholder="Άλλο: γράψε εδώ" maxlength="120">`)}
${step(6, 'Ενδιαφέρον για την ομάδα', `<p class="hint">Θα μπορούσα να βοηθήσω την ομάδα ως: <em>(προαιρετικό)</em></p>
${checks('help', HELP)}<input id="f-help_other" name="help_other" class="other" placeholder="Άλλο: γράψε εδώ" maxlength="120">`)}
${step(7, 'Συγκαταθέσεις & δηλώσεις', `
${consent('gdpr', 'Αποδέχομαι την πολιτική προστασίας δεδομένων του συλλόγου, όπως περιγράφεται στους <button type="button" class="linklike" data-open-terms>όρους</button>.', true)}
<div class="field"><span class="flabel">Φωτογραφίες και βίντεο από τις δραστηριότητες του συλλόγου</span>
<div class="stack-radios">${Object.entries(MEDIA).map(([k, v]) => `<label><input type="radio" name="media" value="${k}" id="f-media-${k}"> ${v}</label>`).join('')}</div>
<span class="err" data-for="media"></span></div>
${consent('reminders', 'Θέλω να λαμβάνω υπενθυμίσεις προπόνησης με email και SMS, με λινκ για να δηλώνω αν θα έρθω. Μπορώ να τις σταματήσω οποτεδήποτε από το λινκ στο email.', true)}
${consent('newsletter', 'Θέλω να λαμβάνω στο email μου νέα του συλλόγου για προπονήσεις, εκδηλώσεις και δράσεις.', false)}
${consent('sponsors', 'Επιτρέπω να δοθεί το email μου σε χορηγούς και συνεργάτες του συλλόγου για προσφορές, διαγωνισμούς και εκπτώσεις.', false)}
<div class="terms-box">
<div><b>Υπεύθυνη Δήλωση & Όροι Συμμετοχής</b><span class="hint">Περίοδος ${esc(season.name)} · Έκδοση ${TERMS_VERSION}</span></div>
<button type="button" class="btn ghost-dark small" data-open-terms>Προβολή όρων</button>
</div>
${consent('terms', `Έχω διαβάσει και αποδέχομαι την Υπεύθυνη Δήλωση και τους Όρους Συμμετοχής της περιόδου ${esc(season.name)}.`, true)}
<div class="terms-box"><div><b>Δήλωση μέλους</b><span class="hint">Δηλώνω ότι τα στοιχεία που έδωσα είναι αληθή, ότι θέλω να γίνω ενεργό μέλος του τμήματος και ότι θα σέβομαι τις αξίες και τους κανόνες του συλλόγου.</span></div></div>
${consent('declaration', 'Αποδέχομαι την παραπάνω δήλωση μέλους.', true)}
<div class="grid2">
${field('signature', 'Ονοματεπώνυμο / ηλεκτρονική υπογραφή', inp('signature', 'autocomplete="name" required'))}
${field('sign_date', 'Ημερομηνία', `<input id="f-sign_date" value="${today.split('-').reverse().join('/')}" readonly>`)}
</div>`)}
<input type="text" name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
<p class="hint">Με την υποβολή, η αίτηση μένει σε αναμονή μέχρι να την ελέγξει ο υπεύθυνος του τμήματος.</p>
<button class="btn" type="submit" id="app-submit">Υποβολή αίτησης</button>
<p class="form-status" id="app-status" role="status" aria-live="polite"></p>
</form>
<div class="register app-done" id="app-done" hidden>
<h3>Η αίτηση καταχωρήθηκε</h3>
<p>Ευχαριστούμε! Ο υπεύθυνος του τμήματος θα ελέγξει την αίτησή σου. Μόλις εγκριθεί, θα αρχίσεις να παίρνεις υπενθυμίσεις για τις προπονήσεις του γκρουπ σου.</p>
<p><a class="btn" href="/">Επιστροφή στην αρχική</a></p>
</div>
<p class="app-foot">Περίοδος ${esc(season.name)} · Έκδοση όρων ${TERMS_VERSION} · Για απορίες: 693 665 4028</p>
</div></main>
<dialog id="terms-dialog" class="terms-dialog" aria-labelledby="terms-title">
<div class="terms-head"><h3 id="terms-title">Υπεύθυνη Δήλωση & Όροι Συμμετοχής</h3><button type="button" class="close" data-close aria-label="Κλείσιμο">×</button></div>
<div class="terms-body">${termsHtml(season)}</div>
<div class="terms-actions"><button type="button" class="btn ghost-dark" data-close>Κλείσιμο χωρίς αποδοχή</button><button type="button" class="btn" data-accept>Αποδέχομαι τους όρους</button></div>
</dialog>
<script src="aitisi.js"></script>
</body></html>`;
}

module.exports = { parseApplication, applicationPage, detailSections, termsHtml, MEDIA, TERMS_VERSION };
