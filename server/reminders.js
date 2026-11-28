// Πρωινές υπενθυμίσεις: κάθε λεπτό ελέγχει αν πέρασε η ώρα υπενθύμισης και
// στέλνει σε κάθε μέλος ξεχωριστά email και SMS για την προπόνηση της ημέρας,
// με προσωπικό λινκ για το poll παρουσιών. Κάθε μήνυμα στέλνεται μία φορά τη μέρα.
const cfg = require('./config');
const db = require('./db');
const { loadSchedule, localNow, sessionFor } = require('./schedule');
const { sendEmail, sendSms } = require('./notify');

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const firstName = n => String(n).trim().split(/\s+/)[0];

function buildMessages(member, session, day) {
  const poll = `${cfg.SITE_URL}/poll?t=${member.unsub_token}&d=${day}`;
  const unsub = `${cfg.SITE_URL}/unsubscribe?t=${member.unsub_token}`;
  const when = `${session.start}${session.end ? '–' + session.end : ''}`;
  const subject = `Προπόνηση σήμερα ${when} · ${session.courtName}`;
  const text =
`Καλημέρα ${firstName(member.name)}!

Σήμερα (${session.dayName}) έχει προπόνηση το ${member.group_id}:
Ώρα: ${when}
Γήπεδο: ${session.courtName}

Θα έρθεις; Απάντησε εδώ: ${poll}

Αίας Ευόσμου Volleyball
Για να σταματήσεις τις υπενθυμίσεις: ${unsub}`;
  const html =
`<div style="font-family:Arial,sans-serif;font-size:16px;color:#18213a;max-width:520px">
  <p>Καλημέρα ${esc(firstName(member.name))}!</p>
  <p>Σήμερα (${esc(session.dayName)}) έχει προπόνηση το <b>${esc(member.group_id)}</b>.</p>
  <p><b>Ώρα:</b> ${esc(when)}<br><b>Γήπεδο:</b> ${esc(session.courtName)}</p>
  <p><a href="${poll}" style="display:inline-block;background:#b5202b;color:#fff;padding:12px 20px;text-decoration:none;border-radius:4px;font-weight:bold">Θα έρθω; Απάντησε στο poll</a></p>
  <p style="color:#5d6478;font-size:13px">Αίας Ευόσμου Volleyball · <a href="${unsub}" style="color:#5d6478">Διακοπή υπενθυμίσεων</a></p>
</div>`;
  const sms = `Αίας: Σήμερα προπόνηση ${member.group_id} ${when}, ${session.courtName}. Έρχεσαι; ${poll}`;
  return { subject, text, html, sms };
}

let running = false;

async function runReminders({ force = false } = {}) {
  if (running) return;
  running = true;
  try {
    const schedule = loadSchedule();
    const now = localNow(schedule.timezone || 'Europe/Athens');
    if (!force && now.time < (schedule.reminderTime || '09:00')) return;

    for (const group of schedule.groups) {
      const session = sessionFor(schedule, group.id, now.day);
      if (!session) continue;
      // Δεν στέλνουμε αν η προπόνηση έχει ήδη ξεκινήσει (π.χ. ο server ήταν κλειστός)
      if (!force && now.time >= session.start) continue;

      for (const m of db.activeMembersOfGroup(group.id)) {
        const msg = buildMessages(m, session, now.day);
        if (cfg.SEND_EMAIL && !db.alreadySent(m.id, now.day, 'email')) {
          try {
            const st = await sendEmail({ to: m.email, name: m.name, subject: msg.subject, text: msg.text, html: msg.html });
            db.logSend(m.id, now.day, 'email', st);
          } catch (e) { db.logSend(m.id, now.day, 'email', 'failed', e.message); console.error(e.message); }
        }
        if (cfg.SEND_SMS && !db.alreadySent(m.id, now.day, 'sms')) {
          try {
            const st = await sendSms({ to: m.phone, text: msg.sms });
            db.logSend(m.id, now.day, 'sms', st);
          } catch (e) { db.logSend(m.id, now.day, 'sms', 'failed', e.message); console.error(e.message); }
        }
      }
    }
  } finally {
    running = false;
  }
}

function startReminderLoop() {
  runReminders().catch(e => console.error(e));
  setInterval(() => runReminders().catch(e => console.error(e)), 60 * 1000);
}

module.exports = { runReminders, startReminderLoop, buildMessages };

// Χειροκίνητη εκτέλεση: node server/reminders.js --now
if (require.main === module) {
  runReminders({ force: process.argv.includes('--now') }).then(() => console.log('OK'));
}
