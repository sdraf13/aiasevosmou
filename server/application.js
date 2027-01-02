// Αίτηση εγγραφής μέλους Lifelong: πεδία, όροι συμμετοχής, έλεγχος και σελίδα /aitisi.
// Η αίτηση μένει «σε αναμονή» μέχρι να την εγκρίνει ο διαχειριστής στο /diaxeirisi.
const TERMS_VERSION = '1.0', SEASON = '2026-2027', FEE = 40;
const CLUB_EMAIL = process.env.CLUB_EMAIL || 'info@aiasevosmou.gr';

const GENDERS = ['Άνδρας', 'Γυναίκα', 'Άλλο'];
const GOALS = ['Βελτίωση φυσικής κατάστασης', 'Ευεξία', 'Συμμετοχή σε αγώνες', 'Εκμάθηση βόλεϊ', 'Κοινωνικοποίηση', 'Διασκέδαση'];
const HELP = ['Γιατρός', 'Φυσικοθεραπευτής', 'Εκπαιδευτικός', 'Γραφίστας', 'Φωτογράφος', 'Videographer', 'Νομικός', 'Marketing', 'IT Support', 'Χορηγίες', 'Διοργάνωση εκδηλώσεων'];
const MEDIA = { photo_video: 'Φωτογραφίες και βίντεο', photo: 'Μόνο φωτογραφίες', video: 'Μόνο βίντεο', none: 'Δεν επιτρέπω δημοσίευση' };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function termsHtml() {
  return `
<ol>
<li>Συμμετέχω στις προπονήσεις και τις δραστηριότητες του AIAS Lifelong Volleyball με δική μου ευθύνη.</li>
<li>Έχω κάνει τις απαραίτητες ιατρικές εξετάσεις, μαζί με καρδιολογικό έλεγχο, και δεν γνωρίζω λόγο υγείας που να με εμποδίζει να αθλούμαι. Θα ενημερώνω τους προπονητές για κάθε αλλαγή στην υγεία μου.</li>
<li>Η συνδρομή για την περίοδο ${SEASON} είναι ${FEE} € τον μήνα. Χρεώνεται κάθε μήνας στον οποίο ήρθα έστω σε μία προπόνηση. Μήνας που έλειπα ολόκληρος δεν χρεώνεται.</li>
<li>Σέβομαι τους συναθλητές, τους προπονητές και τους κανόνες του συλλόγου και των γηπέδων.</li>
</ol>
<h3 id="privacy">Πολιτική προστασίας δεδομένων</h3>
<p>Ο ΑΠΣ Αίας Ευόσμου χρησιμοποιεί τα στοιχεία της αίτησης μόνο για τη λειτουργία του τμήματος: εγγραφή, επικοινωνία, λογαριασμό μέλους, παρουσίες, συνδρομές και έκτακτη ανάγκη, σύμφωνα με τον Γενικό Κανονισμό Προστασίας Δεδομένων (ΕΕ) 2016/679. Τις πληροφορίες υγείας τις βλέπουν μόνο οι υπεύθυνοι και οι προπονητές.</p>
<p>Μπορείς να ζητήσεις πρόσβαση, διόρθωση ή διαγραφή των στοιχείων σου, ή να ανακαλέσεις μια συγκατάθεση, στο <b>${esc(CLUB_EMAIL)}</b>. Οι επιλογές για φωτογραφίες, newsletter και χορηγούς είναι προαιρετικές και δεν επηρεάζουν την εγγραφή.</p>`;
}

// Έλεγχος αίτησης. Επιστρέφει { errors } ή { app }
function parseApplication(b, normalizePhone, today) {
  const t = (k, n = 120) => (typeof b[k] === 'string' ? b[k] : '').trim().replace(/\s+/g, ' ').slice(0, n);
  const list = (k, allowed) => [].concat(b[k] || []).filter(x => allowed.includes(x));
  const yes = k => b[k] === true, yn = k => ['yes', 'no'].includes(b[k]) ? b[k] : '';
  const e = {};
  const d = {
    last_name: t('last_name', 60), first_name: t('first_name', 60), birth_date: t('birth_date', 10), gender: t('gender', 20),
    address: t('address'), city: t('city', 60), postal_code: t('postal_code', 10), phone: t('phone', 30), email: t('email').toLowerCase(),
    emergency_name: t('emergency_name', 80), emergency_relation: t('emergency_relation', 40), emergency_phone: t('emergency_phone', 30),
    health: yn('health'), medication: yn('medication'), health_notes: t('health_notes', 1000),
    goals: list('goals', GOALS), goals_other: t('goals_other'), help: list('help', HELP), help_other: t('help_other'),
    privacy: yes('privacy'), photo: yes('photo'), video: yes('video'), no_media: yes('no_media'), newsletter: yes('newsletter'), sponsors: yes('sponsors'),
    terms: yes('terms'), declaration: yes('declaration'), signature: t('signature', 80),
  };
  if (d.last_name.length < 2) e.last_name = 'Γράψε το επώνυμό σου.';
  if (d.first_name.length < 2) e.first_name = 'Γράψε το όνομά σου.';
  const adult = (+today.slice(0, 4) - 18) + today.slice(4);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.birth_date) || isNaN(new Date(d.birth_date)) || d.birth_date > today || d.birth_date < '1920-01-01') e.birth_date = 'Γράψε την ημερομηνία γέννησης.';
  else if (d.birth_date > adult) e.birth_date = 'Το Lifelong είναι για ενήλικες. Για μικρότερες ηλικίες στείλε μας στο ' + CLUB_EMAIL + '.';
  if (d.gender && !GENDERS.includes(d.gender)) e.gender = 'Διάλεξε από τη λίστα.';
  if (d.postal_code && !/^\d{3}\s?\d{2}$/.test(d.postal_code)) e.postal_code = 'Ο Τ.Κ. έχει 5 ψηφία.';
  const phone = d.phone ? normalizePhone(d.phone) : null;
  if (!d.phone && !d.email) e.phone = 'Συμπλήρωσε κινητό ή email. Εκεί θα σου στείλουμε τους κωδικούς.';
  if (d.phone && !phone) e.phone = 'Γράψε ελληνικό κινητό, π.χ. 69XXXXXXXX.';
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) e.email = 'Το email δεν φαίνεται σωστό.';
  if (d.emergency_name.length < 2) e.emergency_name = 'Γράψε ένα πρόσωπο για έκτακτη ανάγκη.';
  if (!/^\+?[\d\s\-()]{10,}$/.test(d.emergency_phone)) e.emergency_phone = 'Γράψε τηλέφωνο με 10 ψηφία.';
  if (!d.health) e.health = 'Απάντησε Ναι ή Όχι.';
  if (!d.medication) e.medication = 'Απάντησε Ναι ή Όχι.';
  if ((d.health === 'yes' || d.medication === 'yes') && !d.health_notes) e.health_notes = 'Γράψε με λίγα λόγια τι πρέπει να ξέρουμε.';
  if (d.no_media && (d.photo || d.video)) e.media = 'Διάλεξε είτε τι επιτρέπεις είτε «Δεν επιτρέπω δημοσίευση».';
  if (!d.privacy) e.privacy = 'Χρειάζεται για να εξετάσουμε την αίτηση.';
  if (!d.terms) e.terms = 'Χρειάζεται η αποδοχή των όρων συμμετοχής.';
  if (!d.declaration) e.declaration = 'Χρειάζεται η αποδοχή της δήλωσης μέλους.';
  if (d.signature.length < 4) e.signature = 'Γράψε το ονοματεπώνυμό σου ως υπογραφή.';
  if (Object.keys(e).length) return { errors: e };
  // Χωρίς επιλογή ισχύει ότι δεν επιτρέπεται δημοσίευση
  const media = d.photo && d.video ? 'photo_video' : d.photo ? 'photo' : d.video ? 'video' : 'none';
  delete d.photo; delete d.video; delete d.no_media;
  return { app: { ...d, media, phone: phone ? phone.slice(2) : '', signed_on: today, season: SEASON, terms_version: TERMS_VERSION } };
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

// ---------- Κοινά κομμάτια για τις δύο αιτήσεις ----------
const err = n => `<span class="err" id="e-${n}" data-for="${n}"></span>`;
const f = (n, label, attrs = '', cls = '') => `<div class="f ${cls}"><label for="f-${n}">${label}</label><input id="f-${n}" name="${n}" aria-describedby="e-${n}" ${attrs}>${err(n)}</div>`;
const ok = (n, text) => `<label class="ck"><input type="checkbox" id="f-${n}" name="${n}"><span>${text}</span></label>${err(n)}`;
const step = (n, title, body, sub = '') => `<section class="step" aria-labelledby="s${n}"><h2 id="s${n}"><span>0${n} |</span> ${title}${sub ? ` <small>${sub}</small>` : ''}</h2>${body}</section>`;

// ---------- Σελίδα /aitisi ----------
function applicationPage(today) {
  const checks = (n, items, cls) => `<div class="opts ${cls}">${items.map((x, i) => `<label class="ck"><input type="checkbox" name="${n}" value="${esc(x)}" id="f-${n}-${i}">${esc(x)}</label>`).join('')}<div class="ck other"><label for="f-${n}_other">Άλλο:</label><input id="f-${n}_other" name="${n}_other" maxlength="120"></div></div>`;
  const yn = (n, q) => `<div class="yn"><span id="q-${n}">${q}</span><span class="row" role="radiogroup" aria-labelledby="q-${n}"><label class="ck"><input type="radio" name="${n}" value="yes" id="f-${n}-yes">Ναι</label><label class="ck"><input type="radio" name="${n}" value="no" id="f-${n}-no">Όχι</label></span>${err(n)}</div>`;
  return `<!doctype html>
<html lang="el"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Αίτηση εγγραφής, AIAS Lifelong Volleyball</title>
<link rel="icon" href="images/logo.png">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto+Condensed:wght@400;500;700&display=swap">
<link rel="stylesheet" href="lifelong.css">
</head><body class="paper">
<main class="sheet">
<header class="top">
<a href="/"><img src="images/logo.png" alt="ΑΠΣ Αίας Ευόσμου" class="club"></a>
<div><h1>ΑΠΣ ΑΙΑΣ ΕΥΟΣΜΟΥ<br>AIAS LIFELONG VOLLEYBALL</h1><p class="lead">ΑΙΤΗΣΗ ΕΓΓΡΑΦΗΣ ΜΕΛΟΥΣ / MEMBER REGISTRATION FORM</p><p class="season">Περίοδος: 2026 - 2027</p></div>
<img src="images/lifelong.png" alt="Lifelong Volleyball" class="life">
<p class="intro">Συμπλήρωσε τα στοιχεία σου για να ενταχθείς στην κοινότητα AIAS Lifelong Volleyball. Η γραμματεία ελέγχει την αίτηση, σε τοποθετεί σε τμήμα και σου στέλνει τους κωδικούς για τη <a href="/melos">σελίδα μέλους</a>.</p>
</header>
<form id="app-form" novalidate>
${step(1, 'Προσωπικά στοιχεία', `<div class="g">
${f('last_name', 'Επώνυμο', 'autocomplete="family-name" maxlength="60"', 'c3')}${f('first_name', 'Όνομα', 'autocomplete="given-name" maxlength="60"', 'c3')}
${f('birth_date', 'Ημερομηνία γέννησης', `type="date" max="${today}" autocomplete="bday"`, 'c3')}
<div class="f c3"><span class="lb" id="q-gender">Φύλο (προαιρετικό)</span><span class="row" role="radiogroup" aria-labelledby="q-gender">${GENDERS.map((g, i) => `<label class="ck"><input type="radio" name="gender" value="${g}" id="f-gender-${i}">${g}</label>`).join('')}</span>${err('gender')}</div>
${f('address', 'Διεύθυνση κατοικίας', 'autocomplete="street-address" maxlength="120"', 'c3')}${f('city', 'Πόλη', 'autocomplete="address-level2" maxlength="60"', 'c2')}${f('postal_code', 'Τ.Κ.', 'inputmode="numeric" autocomplete="postal-code" maxlength="6"', 'c1')}
</div>`)}
${step(2, 'Στοιχεία επικοινωνίας', `<div class="g">${f('phone', 'Κινητό τηλέφωνο', 'type="tel" autocomplete="tel" placeholder="69XXXXXXXX"', 'c3')}${f('email', 'Email', 'type="email" autocomplete="email"', 'c3')}</div><p class="hint">Συμπλήρωσε τουλάχιστον ένα email ή κινητό τηλέφωνο. Εκεί θα λάβεις τους κωδικούς σου.</p>`)}
${step(3, 'Στοιχεία έκτακτης ανάγκης', `<div class="g">${f('emergency_name', 'Ονοματεπώνυμο', 'maxlength="80"', 'c2')}${f('emergency_relation', 'Σχέση', 'maxlength="40"', 'c2')}${f('emergency_phone', 'Τηλέφωνο', 'type="tel"', 'c2')}</div>`)}
${step(4, 'Ιατρικές πληροφορίες', `${yn('health', 'Υπάρχει κάποιο θέμα υγείας που πρέπει να γνωρίζουν οι προπονητές;')}${yn('medication', 'Λαμβάνεις φαρμακευτική αγωγή;')}<div id="more" hidden>${f('health_notes', 'Εάν ναι, διευκρίνισε', 'maxlength="1000"')}</div><p class="hint">Τις βλέπουν μόνο οι υπεύθυνοι και οι προπονητές.</p>`)}
${step(5, 'Προσωπικοί στόχοι', checks('goals', GOALS, 'o3'), '(Επίλεξε όσα θέλεις)')}
${step(6, 'Ενδιαφέρον για την κοινότητα', checks('help', HELP, 'o4'), '(Θα μπορούσα να βοηθήσω ως:)')}
${step(7, 'Συγκαταθέσεις και δηλώσεις', `
${ok('privacy', 'Αποδέχομαι την <button type="button" class="ln" data-terms="privacy">Πολιτική Προστασίας Δεδομένων</button>')}
<div class="sub"><p id="q-media">Χρήση φωτογραφιών ή βίντεο από δράσεις του συλλόγου (προαιρετικό):</p><div class="row" role="group" aria-labelledby="q-media"><label class="ck"><input type="checkbox" id="f-photo" name="photo">Επιτρέπω χρήση φωτογραφιών.</label><label class="ck"><input type="checkbox" id="f-video" name="video">Επιτρέπω χρήση βίντεο.</label><label class="ck"><input type="checkbox" id="f-no_media" name="no_media">Δεν επιτρέπω δημοσίευση.</label></div>${err('media')}</div>
${ok('newsletter', 'Συναινώ στη χρήση του προσωπικού μου email για την αποστολή ενημερωτικών newsletters από τον σύλλογο (προαιρετικό).')}
${ok('sponsors', 'Συναινώ στη διάθεση του προσωπικού μου email προς χορηγούς και συνεργάτες του συλλόγου (προαιρετικό).')}
${ok('terms', 'Έχω διαβάσει και αποδέχομαι την <button type="button" class="ln" data-terms="terms">Υπεύθυνη Δήλωση και τους Όρους Συμμετοχής (2026-2027)</button>')}
${ok('declaration', 'Αποδέχομαι τη Δήλωση Μέλους (δεσμεύομαι να σέβομαι τις αξίες, τους κανονισμούς και την κουλτούρα της κοινότητας).')}`)}
<section class="step sign"><div class="g">${f('signature', 'Ονοματεπώνυμο / Ηλεκτρονική υπογραφή', 'autocomplete="name" maxlength="80"', 'c4')}<div class="f c2"><span class="lb">Ημερομηνία</span><output>${today.split('-').reverse().join('/')}</output></div></div>
<input type="text" name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
<p class="hint mid">Με την υποβολή, η αίτηση παραμένει σε αναμονή μέχρι να ελεγχθεί από διαχειριστή.</p>
<p id="app-status" role="alert"></p>
<button type="submit" id="app-submit">ΥΠΟΒΟΛΗ ΑΙΤΗΣΗΣ / SUBMIT APPLICATION</button></section>
</form>
<section id="app-done" class="step done" tabindex="-1" hidden><h2>Η αίτησή σου υποβλήθηκε</h2><p>Η γραμματεία θα την ελέγξει. Μόλις εγκριθεί και μπεις σε τμήμα, θα λάβεις username και password για τη σελίδα μέλους.</p></section>
<footer>Περίοδος 2026-2027 · Έκδοση ${TERMS_VERSION} · ΑΠΣ ΑΙΑΣ ΕΥΟΣΜΟΥ · <a href="mailto:${esc(CLUB_EMAIL)}">${esc(CLUB_EMAIL)}</a></footer>
</main>
<dialog id="terms-dialog" aria-labelledby="terms-title"><h2 id="terms-title">Υπεύθυνη Δήλωση και Όροι Συμμετοχής</h2>${termsHtml()}<button type="button" data-close>Κλείσιμο</button></dialog>
<script src="aitisi.js"></script>
</body></html>`;
}

module.exports = { err, f, ok, step, esc, CLUB_EMAIL, SEASON, parseApplication, applicationPage, detailSections, termsHtml, MEDIA, TERMS_VERSION };
