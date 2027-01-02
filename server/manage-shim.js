// Στο claude.ai η σελίδα διαχείρισης παίρνει τη βάση από το window.claude. Εδώ την παίρνει από τον server.
{
  const base = '/diaxeirisi/api/', A = self.AIAS = { acc: {}, pu: [] }, subs = [];
  let docs = {}, rev = '', busy = 0;
  const ask = async (url, opt) => {
    const r = await fetch(url, opt), j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Κάτι δεν πήγε καλά. Δοκίμασε ξανά.'), { code: r.status >= 500 ? 'unavailable' : 'denied' });
    return j;
  };
  const send = (p, b) => ask(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const tell = s => s.cb({ docs: Object.entries(docs[s.c] || {}).map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: false } });
  async function pull() {
    if (busy) return;
    const j = await ask(base + 'docs?rev=' + rev);
    if (j.same || busy) return;
    docs = j.docs; rev = j.rev; A.acc = j.acc; A.pu = j.pu; subs.forEach(tell);
  }
  A.post = async (p, b) => { const r = await send(p, b); rev = ''; await pull(); return r; };
  A.pull = pull;
  const write = async (path, data) => {
    const [coll, id] = path.split('/'); busy++;
    try { await send('write', { coll, id, data }); } finally { busy--; }
  };
  let first;
  const db = {
    collection: c => ({ limit: () => ({ onSnapshot: (cb, err) => { const s = { c, cb }; subs.push(s); (first ??= pull()).then(() => tell(s), err); } }) }),
    doc: p => ({ set: d => write(p, d), delete: () => write(p, null) }),
  };
  const downloads = { save: async ({ filename, data }) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } };
  self.claude = { use: async n => n === 'db' ? db : downloads };
  // Αλλαγές από άλλη συσκευή, και νέες αιτήσεις
  setInterval(() => { if (!document.hidden) pull().catch(() => {}); }, 20000);
}
