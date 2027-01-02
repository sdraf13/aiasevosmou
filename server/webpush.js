// Ειδοποιήσεις Web Push χωρίς βιβλιοθήκες: κρυπτογράφηση RFC 8291 (aes128gcm) και υπογραφή VAPID (RFC 8292)
const crypto = require('node:crypto');
const b64 = b => Buffer.from(b).toString('base64url'), un = s => Buffer.from(String(s), 'base64url');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();

// Μόνο οι υπηρεσίες των browser. Η διεύθυνση έρχεται από τη συσκευή του χρήστη, άρα δεν τη δεχόμαστε χωρίς έλεγχο.
const HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
function validSub(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && s.endpoint.length < 1000 && HOSTS.some(h => h.test(u.hostname)) && un(s.keys.p256dh).length === 65 && un(s.keys.p256dh)[0] === 4 && un(s.keys.auth).length === 16;
  } catch { return false; }
}

function encrypt(sub, text, opt = {}) {
  const ua = un(sub.keys.p256dh), e = crypto.createECDH('prime256v1');
  if (opt.key) e.setPrivateKey(un(opt.key)); else e.generateKeys();
  const as = e.getPublicKey(), salt = opt.salt ? un(opt.salt) : crypto.randomBytes(16);
  const ikm = hmac(hmac(un(sub.keys.auth), e.computeSecret(ua)), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as, Buffer.from([1])]));
  const prk = hmac(salt, ikm), cek = hmac(prk, 'Content-Encoding: aes128gcm\0\x01').subarray(0, 16), nonce = hmac(prk, 'Content-Encoding: nonce\0\x01').subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce), body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(5); rs.writeUInt32BE(4096); rs[4] = 65;
  return Buffer.concat([salt, rs, as, body]);
}

function newKeys() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }), jwk = privateKey.export({ format: 'jwk' });
  return { jwk, pub: b64(Buffer.concat([Buffer.from([4]), un(jwk.x), un(jwk.y)])) };
}
function auth(endpoint, keys, subject) {
  const h = b64('{"typ":"JWT","alg":"ES256"}') + '.' + b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  return `vapid t=${h}.${b64(crypto.sign('sha256', Buffer.from(h), { key: crypto.createPrivateKey({ key: keys.jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }))}, k=${keys.pub}`;
}
// Επιστρέφει 'ok', 'gone' (η συσκευή έφυγε) ή 'no'
async function push(sub, data, keys, subject) {
  try {
    const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000), headers: { authorization: auth(sub.endpoint, keys, subject), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'normal' }, body: encrypt(sub, JSON.stringify(data)) });
    return r.ok ? 'ok' : r.status === 404 || r.status === 410 ? 'gone' : 'no';
  } catch { return 'no'; }
}
module.exports = { validSub, encrypt, newKeys, auth, push };
