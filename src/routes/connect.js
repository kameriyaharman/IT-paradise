// Connect any number of other websites to this CRM: each site gets its own key.
//   POST /api/connect/lead      (JSON or normal HTML form post; CORS open; key in header X-Site-Key or field "key")
//   GET  /connect/embed.js?key= (drop-in enquiry form + auto-capture of existing forms)
//   /api/sites  (owner) — manage connected websites
const express = require('express');
const crypto = require('crypto');
const { q, one, getSettings } = require('../db');
const { authenticate, allow, audit } = require('../auth');
const { captureLead } = require('../leads');
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const pub = express.Router();
const cors = (req, res, next) => { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Site-Key'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); if (req.method === 'OPTIONS') return res.sendStatus(204); next(); };
const hits = new Map();
pub.options('/api/connect/lead', cors);
pub.post('/api/connect/lead', cors, express.urlencoded({ extended: true }), h(async (req, res) => {
  const b = req.body || {}; const key = req.get('x-site-key') || b.key || req.query.key;
  const site = key && await one('SELECT * FROM connected_sites WHERE api_key=$1 AND active', [String(key)]);
  const html = !req.is('application/json') && !req.xhr && /text\/html/.test(req.get('accept') || '');
  if (!site) return html ? res.status(401).send('Invalid website key') : res.status(401).json({ error: 'Invalid or inactive website key' });
  const ip = req.ip; const now = Date.now(); const list = (hits.get(ip) || []).filter(t => now - t < 600e3);
  if (list.length >= 20) return res.status(429).json({ error: 'Too many requests' }); list.push(now); hits.set(ip, list);
  const name = b.name || b.full_name || b['your-name'] || [b.first_name, b.last_name].filter(Boolean).join(' ');
  const phone = b.phone || b.mobile || b['your-phone'] || b.tel; const email = b.email || b['your-email'];
  if (!name && !phone && !email) return html ? res.status(400).send('Please enter your name and mobile') : res.status(400).json({ error: 'Name and phone/email required' });
  const result = await captureLead({ name: name || phone || email, phone, email, company: b.company, city: b.city,
    need: b.need || b.message || b.requirement || b['your-message'] || b.subject, quantity: b.quantity, budget: b.budget,
    source: 'website', source_detail: site.name + (b.form ? ' · ' + b.form : ''), page_url: b.page_url || req.get('referer'), referrer: b.referrer,
    utm: { utm_source: b.utm_source, utm_medium: b.utm_medium, utm_campaign: b.utm_campaign, gclid: b.gclid, fbclid: b.fbclid } });
  await q('UPDATE connected_sites SET last_lead_at=now() WHERE id=$1', [site.id]);
  await q('UPDATE leads SET site_key_id=$2 WHERE id=$1', [result.lead.id, site.id]);
  if (html) return res.redirect(303, b.redirect || site.thank_you_url || (req.get('referer') || '/'));
  res.json({ ok: true, lead_id: result.lead.id, duplicate: result.duplicate, message: 'Thank you! We will contact you shortly.' });
}));

pub.get('/connect/embed.js', h(async (req, res) => {
  const s = await getSettings();
  const origin = (s.public_url || (req.protocol + '://' + req.get('host'))).replace(/\/$/, '');
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8'); res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(`/* ${s.company_name || 'IT Paradise'} CRM — website connector */
(function(){var KEY=${JSON.stringify(String(req.query.key || ''))},API=${JSON.stringify(origin + '/api/connect/lead')};
var sc=document.currentScript; if(sc&&sc.dataset.key)KEY=sc.dataset.key;
try{var u=new URLSearchParams(location.search),s=JSON.parse(localStorage.getItem('itp_c_src')||'null');if(!s&&(u.get('utm_source')||u.get('gclid')||u.get('fbclid'))){s={utm_source:u.get('utm_source'),utm_medium:u.get('utm_medium'),utm_campaign:u.get('utm_campaign'),gclid:u.get('gclid'),fbclid:u.get('fbclid'),referrer:document.referrer};localStorage.setItem('itp_c_src',JSON.stringify(s));}}catch(e){s=null}
function send(data,cb){data.key=KEY;data.page_url=location.href;if(s)for(var k in s)if(s[k]&&!data[k])data[k]=s[k];fetch(API,{method:'POST',headers:{'Content-Type':'application/json','X-Site-Key':KEY},body:JSON.stringify(data)}).then(function(r){return r.json()}).then(cb).catch(function(){cb({error:'Network error'})});}
window.ITPCRM={send:send};
var css='.itpf{font-family:inherit;max-width:420px;display:grid;gap:10px}.itpf input,.itpf textarea{width:100%;padding:11px 12px;border:1px solid #d5deea;border-radius:10px;font:inherit;box-sizing:border-box}.itpf button{padding:12px;border:0;border-radius:10px;background:linear-gradient(120deg,#1E9BE0,#1373C9);color:#fff;font-weight:600;cursor:pointer;font:inherit}.itpf .ok{color:#13753C}.itpf .err{color:#B42318}';
function mount(el){if(el.dataset.itpMounted)return;el.dataset.itpMounted=1;var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);
el.innerHTML='<form class="itpf"><input name="name" placeholder="Your name *" required><input name="phone" placeholder="Mobile *" required inputmode="tel"><input name="email" type="email" placeholder="Email"><input name="company" placeholder="Company / school"><textarea name="message" rows="3" placeholder="Your requirement"></textarea><button>'+(el.dataset.button||'Send enquiry')+'</button><div class="msg"></div></form>';
var f=el.querySelector('form');f.onsubmit=function(e){e.preventDefault();var d={},b=f.querySelector('button');new FormData(f).forEach(function(v,k){d[k]=v});d.form=el.dataset.form||'Embedded form';b.disabled=true;send(d,function(r){b.disabled=false;var m=f.querySelector('.msg');m.className='msg '+(r.ok?'ok':'err');m.textContent=r.ok?(el.dataset.thanks||r.message):(r.error||'Could not send');if(r.ok)f.reset();});};}
function hook(f){if(f.dataset.itpHooked)return;f.dataset.itpHooked=1;f.addEventListener('submit',function(){var d={};new FormData(f).forEach(function(v,k){if(typeof v==='string')d[k]=v});d.form=f.dataset.itpCapture||f.getAttribute('name')||f.id||'Website form';send(d,function(){});});}
function scan(){document.querySelectorAll('[data-itp-form]').forEach(mount);document.querySelectorAll('form[data-itp-capture]').forEach(hook);}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',scan);else scan();})();`);
}));

const admin = express.Router();
admin.use(authenticate, allow('owner'));
admin.get('/', h(async (req, res) => res.json(await q(`SELECT s.*, (SELECT count(*)::int FROM leads l WHERE l.site_key_id=s.id) leads, (SELECT count(*)::int FROM leads l WHERE l.site_key_id=s.id AND l.created_at > now() - interval '30 days') leads_30d FROM connected_sites s ORDER BY s.id`))));
admin.post('/', h(async (req, res) => { const d = req.body; if (!d.name) return res.status(400).json({ error: 'Website name required' });
  const r = await one('INSERT INTO connected_sites(name,domain,api_key,thank_you_url) VALUES($1,$2,$3,$4) RETURNING *', [d.name, (d.domain || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '') || null, 'site_' + crypto.randomBytes(12).toString('hex'), d.thank_you_url || null]);
  await audit(req, 'create', 'connected_site', r.id); res.json(r); }));
admin.put('/:id', h(async (req, res) => { const d = req.body; res.json(await one('UPDATE connected_sites SET name=coalesce($2,name), domain=coalesce($3,domain), active=coalesce($4,active), thank_you_url=$5 WHERE id=$1 RETURNING *', [req.params.id, d.name || null, d.domain || null, d.active == null ? null : !!d.active, d.thank_you_url || null])); }));
admin.post('/:id/new-key', h(async (req, res) => res.json(await one('UPDATE connected_sites SET api_key=$2 WHERE id=$1 RETURNING *', [req.params.id, 'site_' + crypto.randomBytes(12).toString('hex')]))));
admin.delete('/:id', h(async (req, res) => { await q('UPDATE leads SET site_key_id=NULL WHERE site_key_id=$1', [req.params.id]); await q('DELETE FROM connected_sites WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));

module.exports = { pub, admin };
