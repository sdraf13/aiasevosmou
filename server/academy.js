// Αίτηση εγγραφής αθλητή ακαδημίας (/aitisi-akadimia). Τα πεδία ακολουθούν τη φόρμα του συλλόγου
// στο team-manager.aiasevosmou.gr, μαζί με συγκατάθεση και υπογραφή γονέα.
const { err, f, ok, step, esc, CLUB_EMAIL, SEASON } = require('./application');

const REFERRAL = ['Από προπονητή ή στέλεχος της ομάδας', 'Από φίλους/γνωστούς', 'Από το σχολείο', 'Από αφίσα/φυλλάδιο', 'Facebook, Instagram, TikTok', 'Άλλο'];

// Επιστρέφει { errors } ή { app }
function parseAcademy(b, normalizePhone, today) {
  const t = (k, n = 120) => (typeof b[k] === 'string' ? b[k] : '').trim().replace(/\s+/g, ' ').slice(0, n);
  const e = {}, d = {
    kind: 'aca', last_name: t('last_name', 100), first_name: t('first_name', 100), birth_date: t('birth_date', 10), nationality: t('nationality', 100),
    medical: t('medical', 5000), school: t('school', 180), hobby: t('hobby', 255), clothing_size: t('clothing_size', 50), address: t('address', 255),
    email: t('email', 190).toLowerCase(), phone: t('phone', 30),
    father_name: t('father_name', 180), father_phone: t('father_phone', 30), father_job: t('father_job', 500),
    mother_name: t('mother_name', 180), mother_phone: t('mother_phone', 30), mother_job: t('mother_job', 500),
    viber: ['yes', 'no'].includes(b.viber) ? b.viber : '', referral: REFERRAL.includes(b.referral) ? b.referral : '', referral_other: t('referral_other', 255), notes: t('notes', 5000),
    privacy: b.privacy === true, guardian: b.guardian === true, photos: b.photos === true, signature: t('signature', 100),
  };
  const mobile = p => normalizePhone(p)?.slice(2) || '';
  if (d.last_name.length < 2) e.last_name = 'Γράψτε το επώνυμο.';
  if (d.first_name.length < 2) e.first_name = 'Γράψτε το όνομα.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.birth_date) || isNaN(new Date(d.birth_date)) || d.birth_date > today || d.birth_date < '1950-01-01') e.birth_date = 'Γράψτε την ημερομηνία γέννησης.';
  if (!d.email && !d.phone) e.email = 'Συμπληρώστε email ή τηλέφωνο επικοινωνίας.';
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) e.email = 'Το email δεν φαίνεται σωστό.';
  if (d.phone && d.phone.replace(/\D/g, '').length < 10) e.phone = 'Γράψτε τηλέφωνο με 10 ψηφία.';
  for (const k of ['father', 'mother']) if (d[k + '_phone'] && !mobile(d[k + '_phone'])) e[k + '_phone'] = 'Γράψτε ελληνικό κινητό, π.χ. 69XXXXXXXX.';
  const minor = d.birth_date > (+today.slice(0, 4) - 18) + today.slice(4);
  if (minor && !(d.father_name && d.father_phone) && !(d.mother_name && d.mother_phone)) e.guardians = 'Για ανήλικο χρειάζεται ονοματεπώνυμο και κινητό τουλάχιστον ενός γονέα ή κηδεμόνα.';
  if (!d.privacy) e.privacy = 'Χρειάζεται για να εξετάσουμε την αίτηση.';
  if (!d.guardian) e.guardian = 'Χρειάζεται η δήλωση για να υποβληθεί η αίτηση.';
  if (d.signature.length < 4) e.signature = 'Γράψτε το ονοματεπώνυμό σας ως υπογραφή.';
  if (Object.keys(e).length) return { errors: e };
  for (const k of ['father', 'mother']) d[k + '_phone'] = mobile(d[k + '_phone']);
  // Ένα κινητό για τα SMS: το τηλέφωνο επικοινωνίας, αλλιώς του γονέα
  d.landline = d.phone && !mobile(d.phone) ? d.phone : '';
  d.phone = mobile(d.phone) || d.father_phone || d.mother_phone || d.phone.replace(/\D/g, '').slice(-10);
  if (d.referral !== 'Άλλο') d.referral_other = '';
  return { app: { ...d, parent: [d.father_name, d.mother_name].filter(Boolean).join(', ') || d.signature, signed_on: today, season: SEASON } };
}

function academyPage(today) {
  const area = (n, label, ph = '') => `<div class="f c6"><label for="f-${n}">${label}</label><textarea id="f-${n}" name="${n}" rows="2" maxlength="5000" aria-describedby="e-${n}" placeholder="${ph}"></textarea>${err(n)}</div>`;
  const radio = (n, v, label, i) => `<label class="ck"><input type="radio" name="${n}" value="${v}" id="f-${n}-${i}">${label}</label>`;
  const parent = (k, title) => `<div class="par"><h3>${title}</h3>${f(k + '_name', 'Ονοματεπώνυμο', 'maxlength="180"')}${f(k + '_phone', 'Κινητό τηλέφωνο', 'type="tel" placeholder="69XXXXXXXX" maxlength="30"')}${f(k + '_job', 'Επάγγελμα (αναλυτικά)', 'maxlength="500"')}</div>`;
  return `<!doctype html>
<html lang="el"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Αίτηση εγγραφής, Ακαδημία βόλεϊ Αίας Ευόσμου</title>
<link rel="icon" href="images/logo.png">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto+Condensed:wght@400;500;700&display=swap">
<link rel="stylesheet" href="lifelong.css">
</head><body class="paper">
<main class="sheet">
<header class="top aca">
<a href="/"><img src="images/logo.png" alt="ΑΠΣ Αίας Ευόσμου" class="club"></a>
<div><h1>ΑΠΣ ΑΙΑΣ ΕΥΟΣΜΟΥ<br>ΑΚΑΔΗΜΙΑ ΒΟΛΕΪ</h1><p class="lead">ΑΙΤΗΣΗ ΕΓΓΡΑΦΗΣ ΑΘΛΗΤΗ</p><p class="season">Περίοδος: 2026 - 2027</p></div>
<p class="intro">Συμπληρώστε τα παρακάτω στοιχεία. Η αίτηση θα ελεγχθεί από τη γραμματεία πριν δημιουργηθεί η καρτέλα του αθλητή, και μετά θα σας ενημερώσουμε για το τμήμα και τις ώρες. Για ενήλικες υπάρχει η <a href="/aitisi">αίτηση Lifelong</a>.</p>
</header>
<form id="app-form" data-kind="aca" novalidate>
${step(1, 'Στοιχεία συμμετέχοντα', `<div class="g">
${f('last_name', 'Επώνυμο', 'maxlength="100"', 'c3')}${f('first_name', 'Όνομα', 'maxlength="100"', 'c3')}
${f('birth_date', 'Ημερομηνία γέννησης', `type="date" max="${today}"`, 'c3')}${f('nationality', 'Εθνικότητα', 'maxlength="100"', 'c3')}
${area('medical', 'Ιατρική κατάσταση', 'Αλλεργίες, τραυματισμοί, φαρμακευτική αγωγή ή άλλη πληροφορία που πρέπει να γνωρίζει η ομάδα')}
${f('school', 'Σχολείο φοίτησης', 'maxlength="180"', 'c2')}${f('hobby', 'Άλλη δραστηριότητα (χόμπι)', 'maxlength="255"', 'c2')}${f('clothing_size', 'Μέγεθος ένδυσης', 'maxlength="50" placeholder="π.χ. 12Y, S, M"', 'c2')}
${f('address', 'Διεύθυνση κατοικίας', 'maxlength="255" autocomplete="street-address"', 'c6')}
${f('email', 'Email επικοινωνίας', 'type="email" maxlength="190" autocomplete="email"', 'c3')}${f('phone', 'Τηλέφωνο επικοινωνίας', 'type="tel" maxlength="30" autocomplete="tel"', 'c3')}
</div><p class="hint">Συμπληρώστε τουλάχιστον ένα email ή τηλέφωνο επικοινωνίας.</p>`)}
${step(2, 'Στοιχεία γονέα / κηδεμόνα', `<div class="sub pars"><div class="two">${parent('father', 'Πατέρας')}${parent('mother', 'Μητέρα')}</div>${err('guardians')}</div>
<div class="yn"><span id="q-viber">Έχετε Viber;</span><span class="row" role="radiogroup" aria-labelledby="q-viber">${radio('viber', 'yes', 'Ναι', 0)}${radio('viber', 'no', 'Όχι', 1)}</span></div>`)}
${step(3, 'Πώς μας γνωρίσατε;', `<div class="opts o3" role="radiogroup" aria-labelledby="s3">${REFERRAL.map((r, i) => radio('referral', esc(r), esc(r), i)).join('')}</div><div id="ref-other" hidden>${f('referral_other', 'Άλλο', 'maxlength="255"')}</div><div class="g" style="margin-top:14px">${area('notes', 'Παρατηρήσεις')}</div>`)}
${step(4, 'Συγκαταθέσεις και υπογραφή', `
${ok('privacy', 'Έχω διαβάσει και αποδέχομαι την <button type="button" class="ln" data-terms="privacy">Πολιτική Προστασίας Δεδομένων</button>')}
${ok('guardian', 'Είμαι γονέας ή έχω την επιμέλεια του παιδιού και συμφωνώ να συμμετέχει στις προπονήσεις (ή είμαι ο ίδιος ενήλικος αθλητής).')}
${ok('photos', 'Συναινώ στη χρήση φωτογραφιών και βίντεο από προπονήσεις και αγώνες για τα κανάλια του συλλόγου (προαιρετικό).')}`)}
<section class="step sign"><div class="g">${f('signature', 'Ονοματεπώνυμο γονέα ή κηδεμόνα / Ηλεκτρονική υπογραφή', 'autocomplete="name" maxlength="100"', 'c4')}<div class="f c2"><span class="lb">Ημερομηνία</span><output>${today.split('-').reverse().join('/')}</output></div></div>
<input type="text" name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
<p class="hint mid">Με την υποβολή, η αίτηση παραμένει σε αναμονή μέχρι να ελεγχθεί από διαχειριστή.</p>
<p id="app-status" role="alert"></p>
<button type="submit" id="app-submit">ΥΠΟΒΟΛΗ ΑΙΤΗΣΗΣ</button></section>
</form>
<section id="app-done" class="step done" tabindex="-1" hidden><h2>Η αίτηση καταχωρήθηκε</h2><p>Η γραμματεία θα την ελέγξει και θα σας ενημερώσει για το τμήμα και τις ώρες των προπονήσεων.</p><p><a href="/aitisi-akadimia">Αίτηση για άλλο παιδί</a></p></section>
<footer>Περίοδος 2026-2027 · ΑΠΣ ΑΙΑΣ ΕΥΟΣΜΟΥ · <a href="mailto:${esc(CLUB_EMAIL)}">${esc(CLUB_EMAIL)}</a></footer>
</main>
<dialog id="terms-dialog" aria-labelledby="privacy"><h2 id="privacy">Πολιτική Προστασίας Δεδομένων</h2>
<p>Ο ΑΠΣ Αίας Ευόσμου χρησιμοποιεί τα στοιχεία της αίτησης μόνο για τη λειτουργία της ακαδημίας: εγγραφή, επικοινωνία με τους γονείς, τμήματα, παρουσίες, συνδρομές, ρούχα και έκτακτη ανάγκη, σύμφωνα με τον Γενικό Κανονισμό Προστασίας Δεδομένων (ΕΕ) 2016/679.</p>
<p>Τις ιατρικές πληροφορίες τις βλέπουν μόνο οι υπεύθυνοι και οι προπονητές, για την ασφάλεια του παιδιού.</p>
<p>Μπορείτε να ζητήσετε πρόσβαση, διόρθωση ή διαγραφή των στοιχείων, ή να ανακαλέσετε μια συγκατάθεση, στο <b>${esc(CLUB_EMAIL)}</b>. Η συγκατάθεση για φωτογραφίες είναι προαιρετική και δεν επηρεάζει την εγγραφή.</p>
<button type="button" data-close>Κλείσιμο</button></dialog>
<script src="aitisi.js"></script>
</body></html>`;
}

module.exports = { parseAcademy, academyPage };
