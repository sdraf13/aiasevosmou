// Αίτηση εγγραφής: όροι σε παράθυρο, έλεγχος πεδίων, αποστολή
(function () {
  var form = document.getElementById('app-form');
  if (!form) return;
  var status = document.getElementById('app-status');
  var submit = document.getElementById('app-submit');
  var dlg = document.getElementById('terms-dialog');

  // Παράθυρο όρων
  function openTerms() { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
  function closeTerms() { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); }
  document.querySelectorAll('[data-open-terms]').forEach(function (b) { b.addEventListener('click', openTerms); });
  dlg.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', closeTerms); });
  dlg.querySelector('[data-accept]').addEventListener('click', function () {
    document.getElementById('f-terms').checked = true;
    document.getElementById('f-gdpr').checked = true;
    closeTerms();
  });

  // «Ποια;» μόνο αν παίρνει φάρμακα
  var medNotes = document.getElementById('med-notes');
  form.querySelectorAll('input[name="medication"]').forEach(function (r) {
    r.addEventListener('change', function () { medNotes.hidden = r.value !== 'yes' || !r.checked; });
  });
  // Η υπογραφή προτείνεται από το όνομα
  var sig = document.getElementById('f-signature');
  function suggestSig() {
    if (sig.dataset.touched) return;
    sig.value = (document.getElementById('f-first_name').value + ' ' + document.getElementById('f-last_name').value).trim();
  }
  sig.addEventListener('input', function () { sig.dataset.touched = '1'; });
  ['f-first_name', 'f-last_name'].forEach(function (id) { document.getElementById(id).addEventListener('input', suggestSig); });

  function collect() {
    var fd = new FormData(form), data = {};
    fd.forEach(function (v, k) {
      if (k === 'goals' || k === 'help') (data[k] = data[k] || []).push(v);
      else data[k] = v;
    });
    ['gdpr', 'reminders', 'newsletter', 'sponsors', 'terms', 'declaration'].forEach(function (k) { data[k] = !!fd.get(k); });
    return data;
  }

  function setErrors(fields) {
    form.querySelectorAll('.err').forEach(function (el) { el.textContent = (fields && fields[el.dataset.for]) || ''; });
    form.querySelectorAll('input,select,textarea').forEach(function (el) {
      if (el.name && el.type !== 'radio' && el.type !== 'checkbox') el.setAttribute('aria-invalid', fields && fields[el.name] ? 'true' : 'false');
    });
    var first = fields && form.querySelector('.err:not(:empty)');
    if (first) first.closest('.step').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var data = collect();
    submit.disabled = true;
    status.className = 'form-status';
    status.textContent = 'Γίνεται υποβολή…';
    fetch('/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (res.ok) {
          form.hidden = true;
          var done = document.getElementById('app-done');
          done.hidden = false;
          done.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          setErrors(res.j.fields);
          status.textContent = res.j.error || 'Η αίτηση δεν υποβλήθηκε. Δοκίμασε ξανά.';
          status.classList.add('bad');
        }
      })
      .catch(function () {
        status.textContent = 'Δεν υπάρχει σύνδεση με τον server. Δοκίμασε ξανά ή τηλεφώνησε στο 693 665 4028.';
        status.classList.add('bad');
      })
      .then(function () { submit.disabled = false; });
  });
})();
