// Αποστολή email και SMS μέσω Brevo (ένας λογαριασμός για τα δύο).
// Με DRY_RUN (προεπιλογή) τα μηνύματα μόνο τυπώνονται.
const cfg = require('./config');

const BREVO = 'https://api.brevo.com/v3';

async function brevo(pathname, body) {
  const res = await fetch(BREVO + pathname, {
    method: 'POST',
    headers: { 'api-key': cfg.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Brevo ${pathname} ${res.status}: ${text.slice(0, 300)}`);
  return text;
}

async function sendEmail({ to, name, subject, text, html }) {
  if (cfg.DRY_RUN) {
    console.log(`[dry-run] EMAIL → ${to}\n  Θέμα: ${subject}\n  ${text.replace(/\n/g, '\n  ')}`);
    return 'dry-run';
  }
  if (!cfg.BREVO_API_KEY || !cfg.EMAIL_FROM) throw new Error('Λείπει BREVO_API_KEY ή EMAIL_FROM');
  await brevo('/smtp/email', {
    sender: { name: cfg.EMAIL_FROM_NAME, email: cfg.EMAIL_FROM },
    to: [{ email: to, name }],
    ...(cfg.EMAIL_REPLY_TO ? { replyTo: { email: cfg.EMAIL_REPLY_TO } } : {}),
    subject,
    textContent: text,
    htmlContent: html,
  });
  return 'sent';
}

// Greeklish για SMS: τα ελληνικά χωράνε 70 χαρακτήρες ανά SMS, τα λατινικά 160,
// οπότε με SMS_LATIN=true το κάθε μήνυμα κοστίζει περίπου το μισό.
const GR = { α:'a',β:'v',γ:'g',δ:'d',ε:'e',ζ:'z',η:'i',θ:'th',ι:'i',κ:'k',λ:'l',μ:'m',ν:'n',ξ:'x',ο:'o',π:'p',ρ:'r',σ:'s',ς:'s',τ:'t',υ:'y',φ:'f',χ:'ch',ψ:'ps',ω:'o' };
function toLatin(s) {
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2013\u2014]/g, '-')
    .replace(/ου/g, 'ou').replace(/Ου/g, 'Ou').replace(/ΟΥ/g, 'OU')
    .replace(/ευ/g, 'ev').replace(/Ευ/g, 'Ev').replace(/αυ/g, 'av').replace(/Αυ/g, 'Av');
  return s.replace(/[\u0370-\u03ff]/g, ch => {
    const lo = ch.toLowerCase(), t = GR[lo];
    if (!t) return ch;
    return ch === lo ? t : t[0].toUpperCase() + t.slice(1);
  });
}

// phone σε μορφή 3069XXXXXXXX
async function sendSms({ to, text }) {
  if (cfg.SMS_LATIN) text = toLatin(text);
  if (cfg.DRY_RUN) {
    console.log(`[dry-run] SMS → +${to} (${text.length} χαρ.)\n  ${text}`);
    return 'dry-run';
  }
  if (!cfg.BREVO_API_KEY) throw new Error('Λείπει BREVO_API_KEY');
  await brevo('/transactionalSMS/sms', {
    sender: cfg.SMS_SENDER,
    recipient: to,
    content: text,
    type: 'transactional',
    unicodeEnabled: !cfg.SMS_LATIN,
  });
  return 'sent';
}

module.exports = { sendEmail, sendSms };
