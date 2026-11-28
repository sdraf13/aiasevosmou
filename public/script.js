// Μενού για κινητά
(function () {
  document.documentElement.lang = "el";
  var toggle = document.getElementById('menu-toggle');
  var nav = document.getElementById('nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    nav.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') {
        nav.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // Αντιγραφή τηλεφώνου
  var copyBtn = document.getElementById('copy-phone');
  var status = document.getElementById('copy-status');
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      var num = '6936654028';
      function fallback() {
        var el = document.getElementById('phone-number');
        var range = document.createRange();
        range.selectNodeContents(el);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        status.textContent = 'Ο αριθμός επιλέχθηκε. Πάτα αντιγραφή.';
      }
      try {
        navigator.clipboard.writeText(num).then(function () {
          status.textContent = 'Αντιγράφηκε';
        }, fallback);
      } catch (e) { fallback(); }
    });
  }

  var y = document.getElementById('year');
  if (y) y.textContent = new Date().getFullYear();
})();

// Πρόγραμμα γκρουπ από το schedule.json
(function () {
  var DAYS = ['', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο', 'Κυριακή'];
  var box = document.getElementById('groups');
  if (!box || !window.fetch) return;
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  fetch('schedule.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (s) {
    box.innerHTML = s.groups.map(function (g) {
      var list = g.sessions.slice().sort(function (a, b) { return a.day - b.day; });
      var body = list.length
        ? '<ul>' + list.map(function (x) {
            return '<li><span class="d">' + esc(DAYS[x.day] || '') + '</span><span>' + esc(x.start) + (x.end ? '–' + esc(x.end) : '') +
              '</span><span class="c">' + esc(s.courts[x.court] || x.court) + '</span></li>';
          }).join('') + '</ul>'
        : '<p class="todo">Το πρόγραμμα ανακοινώνεται σύντομα</p>';
      return '<article class="group-card"><h3>' + esc(g.id) + '</h3>' + body + '</article>';
    }).join('');
  }).catch(function () { /* μένει το στατικό περιεχόμενο */ });
})();

// Φόρμα εγγραφής
(function () {
  var form = document.getElementById('register-form');
  if (!form) return;
  var status = document.getElementById('reg-status');
  var submit = document.getElementById('reg-submit');

  function setErrors(fields) {
    form.querySelectorAll('.err').forEach(function (el) { el.textContent = (fields && fields[el.dataset.for]) || ''; });
    form.querySelectorAll('input').forEach(function (el) {
      if (el.name && el.type !== 'radio') el.setAttribute('aria-invalid', fields && fields[el.name] ? 'true' : 'false');
    });
  }

  function validate(d) {
    var e = {};
    if (d.name.trim().length < 2) e.name = 'Γράψε το ονοματεπώνυμό σου.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email.trim())) e.email = 'Το email δεν φαίνεται σωστό.';
    var p = d.phone.replace(/[\s\-().]/g, '').replace(/^\+?(00)?30(?=69)/, '');
    if (!/^69\d{8}$/.test(p)) e.phone = 'Γράψε ελληνικό κινητό, π.χ. 69XXXXXXXX.';
    if (!d.group) e.group = 'Διάλεξε γκρουπ.';
    if (!d.consent) e.consent = 'Χρειάζεται η συγκατάθεσή σου για τις ειδοποιήσεις.';
    return e;
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var fd = new FormData(form);
    var data = {
      name: fd.get('name') || '', email: fd.get('email') || '', phone: fd.get('phone') || '',
      group: fd.get('group') || '', consent: !!fd.get('consent'), website: fd.get('website') || ''
    };
    var errs = validate(data);
    setErrors(errs);
    status.className = 'form-status';
    if (Object.keys(errs).length) { status.textContent = 'Έλεγξε τα πεδία με κόκκινο.'; status.classList.add('bad'); return; }

    submit.disabled = true;
    status.textContent = 'Γίνεται εγγραφή…';
    fetch('/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (res.ok) {
          form.reset(); setErrors(null);
          status.textContent = res.j.updated
            ? 'Τα στοιχεία σου ενημερώθηκαν. Γκρουπ: ' + res.j.group + '.'
            : 'Έγινες μέλος του ' + res.j.group + '. Θα λαμβάνεις υπενθύμιση το πρωί κάθε προπόνησης.';
          status.classList.add('ok');
        } else {
          setErrors(res.j.fields);
          status.textContent = res.j.error || 'Η εγγραφή δεν ολοκληρώθηκε. Δοκίμασε ξανά.';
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
