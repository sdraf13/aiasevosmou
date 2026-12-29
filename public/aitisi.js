// Αίτηση εγγραφής Lifelong: όροι σε παράθυρο, έλεγχος πεδίων, αποστολή
{
  const $ = i => document.getElementById(i), form = $('app-form'), status = $('app-status'), dlg = $('terms-dialog');
  const CHECKS = ['privacy', 'photo', 'video', 'no_media', 'newsletter', 'sponsors', 'terms', 'declaration'];

  document.querySelectorAll('[data-terms]').forEach(b => b.addEventListener('click', e => {
    e.preventDefault(); dlg.showModal(); if (b.dataset.terms === 'privacy') $('privacy').scrollIntoView();
  }));
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());

  // Διευκρίνιση μόνο αν κάποια ιατρική ερώτηση είναι «Ναι»
  const more = () => { $('more').hidden = !['health', 'medication'].some(n => form.elements[n].value === 'yes'); };
  form.addEventListener('change', e => {
    more();
    if (e.target.id === 'f-no_media' && e.target.checked) $('f-photo').checked = $('f-video').checked = false;
    if (['f-photo', 'f-video'].includes(e.target.id) && e.target.checked) $('f-no_media').checked = false;
  });

  const errors = fields => {
    form.querySelectorAll('.err').forEach(x => { x.textContent = fields?.[x.dataset.for] || ''; });
    form.querySelectorAll('input[id]').forEach(x => x.toggleAttribute('aria-invalid', !!fields?.[x.name]));
    form.querySelectorAll('[aria-invalid]').forEach(x => x.setAttribute('aria-invalid', 'true'));
    const first = form.querySelector('.err:not(:empty)');
    if (first) { const box = first.closest('.f,.yn,.sub') || first.previousElementSibling; (box.matches('input') ? box : box.querySelector('input'))?.focus(); box.scrollIntoView({ block: 'center' }); }
  };

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form), data = Object.fromEntries(fd);
    data.goals = fd.getAll('goals'); data.help = fd.getAll('help');
    CHECKS.forEach(k => { data[k] = fd.has(k); });
    if ($('more').hidden) data.health_notes = '';
    $('app-submit').disabled = true; status.textContent = '';
    try {
      const r = await fetch('/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }), j = await r.json();
      if (r.ok) { form.hidden = true; form.reset(); $('app-done').hidden = false; $('app-done').focus(); $('app-done').scrollIntoView({ block: 'center' }); }
      else { errors(j.fields); status.textContent = j.error || 'Η αίτηση δεν υποβλήθηκε. Δοκίμασε ξανά.'; }
    } catch { status.textContent = 'Δεν υπάρχει σύνδεση. Τα στοιχεία σου μένουν εδώ, δοκίμασε ξανά σε λίγο.'; }
    $('app-submit').disabled = false;
  });
}
