// Marketing: tracked links for social media (UTM → lead source), short links with click counts, email campaigns.
const express = require('express');
const crypto = require('crypto');
const { q, one, getSettings } = require('../db');
const { authenticate, allow, audit } = require('../auth');
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const PLATFORMS = { facebook: ['Facebook', 'social'], instagram: ['Instagram', 'social'], whatsapp: ['WhatsApp', 'social'], linkedin: ['LinkedIn', 'social'], youtube: ['YouTube', 'video'],
  twitter: ['X (Twitter)', 'social'], google: ['Google Business / Ads', 'cpc'], email: ['Email', 'email'], indiamart: ['IndiaMART', 'referral'], sms: ['SMS', 'sms'] };
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
let lastHost = '';
async function base() { const s = await getSettings(); return String(s.public_url || lastHost || '').replace(/\/$/, ''); }
function withUtm(target, platform, campaign, content) {
  const u = new URL(target);
  u.searchParams.set('utm_source', platform); u.searchParams.set('utm_medium', (PLATFORMS[platform] || ['', 'social'])[1]);
  if (campaign) u.searchParams.set('utm_campaign', slug(campaign)); if (content) u.searchParams.set('utm_content', slug(content));
  return u.toString();
}
const unsubToken = (email) => crypto.createHmac('sha256', require('../auth').SECRET).update(String(email).toLowerCase()).digest('hex').slice(0, 20);

// ---- public: short link redirect + unsubscribe
const pub = express.Router();
pub.get('/go/:code', h(async (req, res, next) => {
  const l = await one('UPDATE mk_links SET clicks=clicks+1 WHERE code=$1 RETURNING *', [req.params.code]);
  if (!l) return next();
  res.redirect(302, withUtm(l.target, l.platform, l.campaign));
}));
pub.get('/unsubscribe', h(async (req, res) => {
  const e = String(req.query.e || '').toLowerCase();
  if (!e || req.query.t !== unsubToken(e)) return res.status(400).send('Invalid link');
  await q('INSERT INTO mk_unsubs(email) VALUES($1) ON CONFLICT DO NOTHING', [e]);
  res.send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div style="font-family:Arial;max-width:480px;margin:60px auto;text-align:center"><h2>You are unsubscribed</h2><p>${e} will not receive marketing emails from us any more.</p><a href="/">Back to website</a></div>`);
}));

// ---- CRM
const r = express.Router();
r.use(authenticate, allow('owner', 'sales'));
r.use((req, res, next) => { lastHost = req.protocol + '://' + req.get('host'); next(); });
r.get('/platforms', (req, res) => res.json(Object.entries(PLATFORMS).map(([k, [l, m]]) => ({ key: k, label: l, medium: m }))));
r.get('/targets', h(async (req, res) => { // things worth sharing: products, categories, solutions, pages
  const s = `%${req.query.q || ''}%`; const b = await base();
  const rows = [
    ...(await q(`SELECT 'Product' t, name, '/product/' || slug u FROM products WHERE published AND (name ILIKE $1 OR sku ILIKE $1) ORDER BY best_seller DESC, name LIMIT 12`, [s])),
    ...(await q(`SELECT 'Category' t, name, '/products/' || slug u FROM categories WHERE name ILIKE $1 ORDER BY sort LIMIT 6`, [s])),
    ...(await q(`SELECT 'Solution' t, name, '/solutions/' || slug u FROM sectors WHERE name ILIKE $1 ORDER BY sort LIMIT 6`, [s])),
    ...(await q(`SELECT 'Page' t, title AS name, '/page/' || slug u FROM pages WHERE title ILIKE $1 LIMIT 6`, [s]).catch(() => [])),
  ];
  const fixed = [['Page', 'Home page', '/'], ['Page', 'All products', '/products'], ['Page', 'Contact us', '/contact'], ['Page', 'Request a quote', '/quote'], ['Page', 'Support / service request', '/support'], ['Page', 'Become a dealer', '/dealer/login?tab=register']]
    .filter(([, n]) => !req.query.q || n.toLowerCase().includes(String(req.query.q).toLowerCase())).map(([t, name, u]) => ({ t, name, u }));
  res.json([...fixed, ...rows].map(x => ({ ...x, url: b + x.u })));
}));
r.post('/links', h(async (req, res) => {
  const d = req.body; let target = String(d.target || '').trim(); const b = await base();
  if (target.startsWith('/')) target = b + target;
  try { new URL(target); } catch (e) { return res.status(400).json({ error: 'Enter a full link, e.g. https://itparadise.in/product/…' }); }
  const plats = (d.platforms || []).filter(p => PLATFORMS[p]); if (!plats.length) return res.status(400).json({ error: 'Choose at least one platform' });
  const out = [];
  for (const p of plats) {
    const code = crypto.randomBytes(4).toString('base64url').replace(/[-_]/g, 'x').slice(0, 6);
    const l = await one('INSERT INTO mk_links(code,title,target,platform,campaign,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [code, d.title || null, target, p, slug(d.campaign) || null, req.user.id]);
    out.push({ ...l, full: withUtm(target, p, l.campaign), short: `${b}/go/${code}` });
  }
  res.json(out);
}));
r.get('/links', h(async (req, res) => {
  const b = await base();
  const rows = await q(`SELECT l.*, u.name uname,
    (SELECT count(*)::int FROM leads x WHERE x.utm->>'utm_source'=l.platform AND coalesce(x.utm->>'utm_campaign','')=coalesce(l.campaign,'') AND x.created_at >= l.created_at) leads
    FROM mk_links l LEFT JOIN users u ON u.id=l.created_by ORDER BY l.id DESC LIMIT 300`);
  res.json(rows.map(l => ({ ...l, full: withUtm(l.target, l.platform, l.campaign), short: `${b}/go/${l.code}` })));
}));
r.delete('/links/:id', h(async (req, res) => { await q('DELETE FROM mk_links WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));
r.get('/results', h(async (req, res) => {
  const days = Math.min(365, +req.query.days || 30);
  const bySource = await q(`SELECT source, count(*)::int leads, count(*) FILTER (WHERE stage='won')::int won, coalesce(sum(value) FILTER (WHERE stage='won'),0) value FROM leads WHERE created_at > now() - ($1 || ' days')::interval GROUP BY source ORDER BY leads DESC`, [String(days)]);
  const byCampaign = await q(`SELECT utm->>'utm_source' src, utm->>'utm_campaign' campaign, count(*)::int leads, count(*) FILTER (WHERE stage='won')::int won FROM leads WHERE utm ? 'utm_source' AND created_at > now() - ($1 || ' days')::interval GROUP BY 1,2 ORDER BY 3 DESC LIMIT 30`, [String(days)]);
  const clicks = await q(`SELECT platform, sum(clicks)::int clicks FROM mk_links GROUP BY platform`);
  res.json({ bySource, byCampaign, clicks });
}));

// ---- Email campaigns
async function audience(a) {
  const parts = []; const p = [];
  const add = (sql) => parts.push(sql);
  if (a.customers) add(`SELECT lower(email) email, coalesce(contact_person, name) name FROM customers WHERE email LIKE '%@%' ${a.city ? `AND city ILIKE '${String(a.city).replace(/'/g, "''")}'` : ''}`);
  if (a.leads) {
    const w = ["email LIKE '%@%'"];
    if (a.lead_stage) { p.push(a.lead_stage); w.push(`stage = $${p.length}`); }
    if (a.lead_source) { p.push(a.lead_source); w.push(`source = $${p.length}`); }
    if (a.lead_category) { p.push(a.lead_category); w.push(`category = $${p.length}`); }
    add(`SELECT lower(email) email, name FROM leads WHERE ${w.join(' AND ')}`);
  }
  if (a.dealers) add(`SELECT lower(email) email, name FROM dealers WHERE status='approved' AND email LIKE '%@%'`);
  const extra = String(a.extra || '').split(/[\s,;]+/).filter(x => /@/.test(x)).map(x => x.toLowerCase());
  const rows = parts.length ? await q(`SELECT DISTINCT ON (email) email, name FROM (${parts.join(' UNION ALL ')}) x WHERE email NOT IN (SELECT email FROM mk_unsubs) ORDER BY email`, p) : [];
  const have = new Set(rows.map(x => x.email));
  for (const e of extra) if (!have.has(e)) { const u = await one('SELECT 1 FROM mk_unsubs WHERE email=$1', [e]); if (!u) rows.push({ email: e, name: '' }); }
  return rows;
}
r.post('/audience/count', h(async (req, res) => { const rows = await audience(req.body || {}); res.json({ count: rows.length, sample: rows.slice(0, 5) }); }));
r.get('/campaigns', h(async (req, res) => res.json(await q('SELECT c.*, u.name uname FROM mk_campaigns c LEFT JOIN users u ON u.id=c.created_by ORDER BY c.id DESC LIMIT 100'))));
async function sendOne(c, to, name) {
  const b = await base(); const { sendEmail } = require('../notify');
  const first = String(name || '').split(' ')[0];
  const text = String(c.body).replace(/\{name\}/g, first || 'Sir/Madam');
  const btn = c.button_url ? { label: c.button_label || 'Know more', url: c.button_url.startsWith('http') ? withUtm(c.button_url, 'email', 'campaign-' + c.id) : withUtm(b + c.button_url, 'email', 'campaign-' + c.id) } : null;
  const unsub = `${b}/unsubscribe?e=${encodeURIComponent(to)}&t=${unsubToken(to)}`;
  return sendEmail(to, c.subject, text + `\n\n—\nTo stop these emails: ${unsub}`, null, { button: btn, unsubscribe: unsub, headers: { 'List-Unsubscribe': `<${unsub}>` } });
}
r.post('/campaigns/test', h(async (req, res) => { const c = req.body; res.json(await sendOne(c, c.test_to || req.user.email, req.user.name)); }));
r.post('/campaigns', allow('owner'), h(async (req, res) => {
  const d = req.body; if (!d.subject || !d.body) return res.status(400).json({ error: 'Subject and message required' });
  const list = await audience(d.audience || {}); if (!list.length) return res.status(400).json({ error: 'No email addresses in this audience' });
  const c = await one(`INSERT INTO mk_campaigns(subject,body,button_label,button_url,audience,status,total,created_by) VALUES($1,$2,$3,$4,$5,'sending',$6,$7) RETURNING *`, [d.subject, d.body, d.button_label || null, d.button_url || null, JSON.stringify(d.audience || {}), list.length, req.user.id]);
  await audit(req, 'create', 'campaign', c.id, { total: list.length });
  res.json(c);
  (async () => { // send in the background, gently
    let sent = 0, failed = 0;
    for (const x of list) {
      const r2 = await sendOne(c, x.email, x.name).catch((e) => ({ ok: false, error: e.message }));
      if (r2.ok) sent++; else failed++;
      if ((sent + failed) % 10 === 0) await q('UPDATE mk_campaigns SET sent=$2, failed=$3 WHERE id=$1', [c.id, sent, failed]);
      await new Promise(rs => setTimeout(rs, 600));
    }
    await q(`UPDATE mk_campaigns SET sent=$2, failed=$3, status='sent', sent_at=now() WHERE id=$1`, [c.id, sent, failed]);
  })().catch(e => console.error('campaign', e.message));
}));
module.exports = { pub, r, withUtm };
