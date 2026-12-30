// Ρυθμίσεις από μεταβλητές περιβάλλοντος ή από το αρχείο .env
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadDotEnv();

const env = process.env;

module.exports = {
  ROOT,
  PUBLIC_DIR: path.join(ROOT, 'public'),
  SCHEDULE_FILE: path.join(ROOT, 'public', 'schedule.json'),
  PORT: Number(env.PORT || 3000),
  DB_FILE: env.DB_FILE || path.join(ROOT, 'data', 'members.db'),
  SITE_URL: (env.SITE_URL || 'http://localhost:3000').replace(/\/$/, ''),
  ADMIN_PASSWORD: env.ADMIN_PASSWORD || '',
  // Χωρίς DRY_RUN=false δεν στέλνεται τίποτα: τα μηνύματα γράφονται μόνο στο log.
  DRY_RUN: env.DRY_RUN !== 'false',
  BREVO_API_KEY: env.BREVO_API_KEY || '',
  EMAIL_FROM: env.EMAIL_FROM || '',
  // Πού πηγαίνουν οι απαντήσεις των παραληπτών
  EMAIL_REPLY_TO: env.EMAIL_REPLY_TO || env.CLUB_EMAIL || '',
  EMAIL_FROM_NAME: env.EMAIL_FROM_NAME || 'Αίας Ευόσμου Volleyball',
  SMS_SENDER: env.SMS_SENDER || 'AiasVolley',
  SMS_LATIN: env.SMS_LATIN === 'true',
  SEND_EMAIL: env.SEND_EMAIL !== 'false',
  SEND_SMS: env.SEND_SMS !== 'false',
};
