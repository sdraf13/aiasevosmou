// Ανάγνωση προγράμματος (public/schedule.json) και υπολογισμός ώρας Ελλάδας
const fs = require('node:fs');
const { SCHEDULE_FILE } = require('./config');

const DAY_NAMES = ['', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο', 'Κυριακή'];
const GROUP_IDS = ['GROUP1', 'GROUP2', 'GROUP3', 'GROUP4'];
const GROUP_ID_RE = /^[A-Za-z0-9Α-Ωα-ωΆ-Ώά-ώ_-]{1,20}$/;

function loadSchedule() {
  // Αν το πρόγραμμα έχει αλλάξει από τη διαχείριση, ισχύει αυτό (αποθηκεύεται στη βάση,
  // ώστε να μη χάνεται σε νέο ανέβασμα). Αλλιώς διαβάζεται το public/schedule.json.
  const saved = require('./db').getSetting('schedule');
  if (saved) return JSON.parse(saved);
  return JSON.parse(fs.readFileSync(SCHEDULE_FILE, 'utf8'));
}

// Τα γκρουπ όπως είναι στο πρόγραμμα (προστίθενται/αφαιρούνται από τη διαχείριση)
function groupIds() {
  try { return loadSchedule().groups.map(g => g.id); } catch { return GROUP_IDS.slice(); }
}

// Τρέχουσα ημερομηνία/ώρα/μέρα εβδομάδας στη ζώνη ώρας του προγράμματος
function localNow(timezone, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
    }).formatToParts(date).map(p => [p.type, p.value])
  );
  const weekday = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[parts.weekday];
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, weekday };
}

function weekdayOf(dayStr) {
  const d = new Date(dayStr + 'T12:00:00Z').getUTCDay();
  return d === 0 ? 7 : d;
}

// Η προπόνηση ενός γκρουπ σε συγκεκριμένη μέρα (ή null)
function sessionFor(schedule, groupId, dayStr) {
  const g = schedule.groups.find(x => x.id === groupId);
  if (!g) return null;
  const s = g.sessions.find(x => x.day === weekdayOf(dayStr));
  if (!s) return null;
  return { ...s, courtName: schedule.courts[s.court] || s.court, dayName: DAY_NAMES[s.day] };
}

module.exports = { loadSchedule, localNow, sessionFor, weekdayOf, DAY_NAMES, GROUP_IDS, GROUP_ID_RE, groupIds };
