// WhatsApp quick replies & follow-up templates — {placeholders} are filled from the lead, its latest quotation and the sender.
const express = require('express');
const { q, one, getSettings } = require('../db');
const { authenticate, allow } = require('../auth');
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const r = express.Router();
r.use(authenticate, allow('owner', 'sales', 'tech'));

const DEFAULTS = [
  ['followup', 'Quotation update', 'Namaste {name} ji 🙏\nHumne {quote_date} ko aapko quotation {quote_no} ({quote_total}) bheja tha. Kya aapne dekh liya?\nKoi sawal ho ya kuch badlav chahiye to batayein — hum turant revise kar denge.\nQuotation: {quote_link}\n— {my_name}, {company_name} {my_phone}'],
  ['followup', 'Gentle reminder', 'Namaste {name} ji, aapki requirement “{need}” ke baare mein follow-up kar rahe hain. Kya hum aage badhein? Kisi bhi samay call kar sakte hain: {my_phone}\n— {my_name}, {company_name}'],
  ['followup', 'Site visit', 'Namaste {name} ji, {need} ke liye hum site visit karke sahi solution bata sakte hain. Aapke liye kaunsa din aur samay theek rahega?\n— {my_name}, {company_name}'],
  ['followup', 'Offer valid till', 'Namaste {name} ji, quotation {quote_no} ke rates {quote_valid} tak valid hain. Order confirm karna ho to bata dijiye, stock reserve kar dete hain.\n— {my_name}, {company_name}'],
  ['quick', 'Thank you', 'Thank you {name} ji! Aapki requirement mil gayi hai, hum jaldi aapse sampark karenge.\n— Team {company_name}'],
  ['quick', 'Location', 'Hamara showroom: {address}\nMap & contact: {site}/contact'],
  ['quick', 'Working hours', 'Hum Monday–Saturday, 10:00 AM – 8:00 PM khule rehte hain. Sunday ko pehle se time lekar aayein.'],
  ['quick', 'Price list / catalogue', 'Hamare products aur rates yahan dekhein: {site}/products\nKisi product ka best price chahiye to model bata dijiye.'],
  ['quick', 'Will call back', 'Namaste {name} ji, abhi main ek meeting mein hoon — 30 minute mein call karta hoon.\n— {my_name}'],
  ['quick', 'Payment details', 'Payment ke liye details: {bank}\nPayment ke baad screenshot share kar dijiye.'],
];
async function seed() {
  const n = await one('SELECT count(*)::int n FROM msg_templates');
  if (n && n.n) return;
  const s = await getSettings();
  let i = 0; for (const [kind, title, body] of DEFAULTS) await q('INSERT INTO msg_templates(kind,title,body,sort) VALUES($1,$2,$3,$4)', [kind, title, body, i++]);
  try { for (const t of JSON.parse(s.quick_replies || '[]')) if (typeof t === 'string' && !DEFAULTS.some(d => d[1] === t)) await q('INSERT INTO msg_templates(kind,title,body,sort) VALUES($1,$2,$3,$4)', ['quick', t, t, i++]); } catch (e) { /* old list not JSON */ }
}
let seeded = null;
r.use((req, res, next) => { (seeded = seeded || seed()).then(() => next(), next); });

const inr = (n) => '₹' + Math.round(+n || 0).toLocaleString('en-IN');
async function fill(body, { leadId, phone, user }) {
  const s = await getSettings();
  const lead = leadId ? await one('SELECT * FROM leads WHERE id=$1', [leadId]) : phone ? await one('SELECT * FROM leads WHERE phone=$1 ORDER BY id DESC LIMIT 1', [phone]) : null;
  const qt = lead ? await one('SELECT * FROM quotations WHERE lead_id=$1 OR (customer_id IS NOT NULL AND customer_id=$2) ORDER BY id DESC LIMIT 1', [lead.id, lead.customer_id || -1]) : null;
  const me = user ? await one('SELECT name, phone FROM users WHERE id=$1', [user.id]) : null;
  const base = String(s.public_url || (user && user.host) || '').replace(/\/$/, '');
  const d = qt ? new Date(qt.created_at) : null;
  const v = {
    name: lead ? (lead.name || '').split(' ')[0] === lead.name ? lead.name : lead.name : 'Sir', full_name: lead ? lead.name : '', company: lead ? lead.company || '' : '', need: lead ? lead.need || 'aapki requirement' : 'aapki requirement',
    quote_no: qt ? qt.number : '', quote_total: qt ? inr(qt.total) : '', quote_date: d ? d.toLocaleDateString('en-IN') : '', quote_link: qt ? `${base}/q/${qt.token}` : '',
    quote_valid: qt ? new Date(d.getTime() + (qt.validity_days || 7) * 864e5).toLocaleDateString('en-IN') : '', quote_subject: qt ? qt.subject || '' : '',
    my_name: me ? me.name : '', my_phone: me && me.phone ? '+' + me.phone : (s.phone_sales || ''), company_name: s.company_name || 'IT PARADISE',
    address: s.address || '', site: base, bank: [s.bank_name, s.bank_account && 'A/c ' + s.bank_account, s.bank_ifsc && 'IFSC ' + s.bank_ifsc, s.upi_id && 'UPI ' + s.upi_id].filter(Boolean).join(' · '),
  };
  // a line whose {placeholder} has no value (e.g. no quotation yet) is left out instead of sending blanks
  const text = String(body).split('\n').filter(line => !(line.match(/\{(\w+)\}/g) || []).some(m => { const k = m.slice(1, -1); return /^quote_/.test(k) && k in v && !v[k]; }))
    .join('\n').replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)).replace(/\(\s*\)/g, '').replace(/[ \t]+\n/g, '\n').trim();
  return { text, phone: lead ? lead.phone : phone || null, lead_id: lead ? lead.id : null, has_quote: !!qt };
}

r.get('/', h(async (req, res) => {
  const kind = req.query.kind; const rows = await q(`SELECT * FROM msg_templates ${kind ? 'WHERE kind=$1' : ''} ORDER BY kind, sort, id`, kind ? [kind] : []);
  res.json(req.query.all ? rows : rows.filter(x => x.active));
}));
r.post('/', h(async (req, res) => {
  const d = req.body; if (!d.title || !d.body) return res.status(400).json({ error: 'Title and message required' });
  const m = await one('SELECT coalesce(max(sort),0)+1 s FROM msg_templates');
  res.json(await one('INSERT INTO msg_templates(kind,title,body,sort,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *', [d.kind === 'followup' ? 'followup' : 'quick', String(d.title).slice(0, 80), String(d.body).slice(0, 2000), m.s, req.user.id]));
}));
r.put('/:id', h(async (req, res) => {
  const t = await one('SELECT * FROM msg_templates WHERE id=$1', [req.params.id]); if (!t) return res.status(404).json({ error: 'Not found' });
  if (req.user.role !== 'owner' && t.created_by !== req.user.id) return res.status(403).json({ error: 'Only the owner can change shared templates' });
  const d = req.body;
  res.json(await one('UPDATE msg_templates SET title=coalesce($2,title), body=coalesce($3,body), active=coalesce($4,active), sort=coalesce($5,sort), kind=coalesce($6,kind) WHERE id=$1 RETURNING *', [t.id, d.title || null, d.body || null, d.active == null ? null : !!d.active, d.sort == null ? null : +d.sort, d.kind || null]));
}));
r.delete('/:id', h(async (req, res) => {
  const t = await one('SELECT * FROM msg_templates WHERE id=$1', [req.params.id]); if (!t) return res.json({ ok: true });
  if (req.user.role !== 'owner' && t.created_by !== req.user.id) return res.status(403).json({ error: 'Only the owner can delete shared templates' });
  await q('DELETE FROM msg_templates WHERE id=$1', [t.id]); res.json({ ok: true });
}));
r.post('/:id/fill', h(async (req, res) => {
  const t = await one('SELECT * FROM msg_templates WHERE id=$1', [req.params.id]); if (!t) return res.status(404).json({ error: 'Template not found' });
  res.json({ ...(await fill(t.body, { leadId: +req.body.lead_id || null, phone: req.body.phone || null, user: { ...req.user, host: req.protocol + '://' + req.get('host') } })), needs_quote: /\{quote_/.test(t.body) });
}));
r.post('/fill-text', h(async (req, res) => res.json(await fill(req.body.body || '', { leadId: +req.body.lead_id || null, phone: req.body.phone || null, user: req.user }))));
module.exports = r;
module.exports.fill = fill;
