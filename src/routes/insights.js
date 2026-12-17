// AI insights: why quotations are lost, where follow-up is weak, and how each salesperson is doing.
// The numbers are always computed here; the AI only turns them into plain-language suggestions.
const express = require('express');
const { q, one, getSettings, setSetting } = require('../db');
const { authenticate, allow } = require('../auth');
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const r = express.Router();
r.use(authenticate, allow('owner'));

async function stats(days) {
  const D = `now() - interval '${days} days'`;
  const quotes = await one(`SELECT count(*)::int total, count(*) FILTER (WHERE status IN ('accepted','converted'))::int won, count(*) FILTER (WHERE status='rejected')::int lost,
      count(*) FILTER (WHERE status IN ('sent','approved') AND created_at + (validity_days || ' days')::interval < now())::int expired,
      count(*) FILTER (WHERE status IN ('sent','approved','draft','pending_approval') AND created_at + (validity_days || ' days')::interval >= now())::int open,
      count(*) FILTER (WHERE status='sent' AND coalesce(opened_count,0)=0)::int never_opened,
      coalesce(sum(total) FILTER (WHERE status IN ('accepted','converted')),0)::float won_value, coalesce(sum(total) FILTER (WHERE status='rejected'),0)::float lost_value,
      coalesce(avg(CASE WHEN subtotal>0 THEN discount/subtotal*100 END),0)::float avg_discount_pct
    FROM quotations WHERE created_at > ${D}`);
  const lostReasons = await q(`SELECT coalesce(nullif(trim(lost_reason),''),'(no reason given)') reason, count(*)::int n FROM (
      SELECT lost_reason FROM quotations WHERE status='rejected' AND created_at > ${D}
      UNION ALL SELECT lost_reason FROM leads WHERE stage='lost' AND updated_at > ${D}) x GROUP BY 1 ORDER BY 2 DESC LIMIT 12`);
  const people = await q(`SELECT u.id, u.name, u.role,
      (SELECT count(*)::int FROM leads l WHERE l.owner_id=u.id AND l.created_at > ${D}) leads,
      (SELECT count(*)::int FROM leads l WHERE l.owner_id=u.id AND l.stage='won' AND l.updated_at > ${D}) won,
      (SELECT count(*)::int FROM leads l WHERE l.owner_id=u.id AND l.stage='lost' AND l.updated_at > ${D}) lost,
      (SELECT count(*)::int FROM quotations x WHERE x.user_id=u.id AND x.created_at > ${D}) quotes,
      (SELECT count(*)::int FROM quotations x WHERE x.user_id=u.id AND x.status IN ('accepted','converted') AND x.created_at > ${D}) quotes_won,
      (SELECT coalesce(sum(total),0)::float FROM orders o WHERE o.user_id=u.id AND o.status<>'cancelled' AND o.created_at > ${D}) sales,
      (SELECT count(*)::int FROM followups f WHERE f.user_id=u.id AND f.done AND f.done_at > ${D}) fu_done,
      (SELECT count(*)::int FROM followups f WHERE f.user_id=u.id AND NOT f.done AND f.due_at < now()) fu_overdue,
      (SELECT count(*)::int FROM activities a WHERE a.user_id=u.id AND a.created_at > ${D}) activities,
      (SELECT round(avg(extract(epoch FROM (fa.first_at - l.created_at))/3600)::numeric,1)::float FROM leads l
         JOIN LATERAL (SELECT min(a.created_at) first_at FROM activities a WHERE a.lead_id=l.id AND a.user_id IS NOT NULL) fa ON fa.first_at IS NOT NULL
         WHERE l.owner_id=u.id AND l.created_at > ${D}) first_response_hrs,
      u.target
    FROM users u WHERE u.active AND u.deleted_at IS NULL AND u.role IN ('sales','owner') ORDER BY u.role DESC, u.name`);
  const sources = await q(`SELECT source, count(*)::int leads, count(*) FILTER (WHERE stage='won')::int won, count(*) FILTER (WHERE stage='lost')::int lost FROM leads WHERE created_at > ${D} GROUP BY 1 ORDER BY 2 DESC`);
  const cats = await q(`SELECT coalesce(category,'other') category, count(*)::int leads, count(*) FILTER (WHERE stage='won')::int won, count(*) FILTER (WHERE stage='lost')::int lost FROM leads WHERE created_at > ${D} GROUP BY 1 ORDER BY 2 DESC`);
  const gaps = await one(`SELECT
      (SELECT count(*)::int FROM leads l WHERE l.created_at > ${D} AND l.stage NOT IN ('won','lost') AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.lead_id=l.id AND a.user_id IS NOT NULL)) untouched_leads,
      (SELECT count(*)::int FROM leads l WHERE l.stage NOT IN ('won','lost') AND NOT EXISTS (SELECT 1 FROM followups f WHERE f.lead_id=l.id AND NOT f.done)) no_next_followup,
      (SELECT count(*)::int FROM quotations x WHERE x.status='sent' AND x.created_at > ${D} AND x.created_at < now() - interval '3 days' AND NOT EXISTS (SELECT 1 FROM followups f WHERE f.lead_id=x.lead_id AND f.created_at > x.created_at)) quotes_without_followup,
      (SELECT count(*)::int FROM quotations x WHERE x.opened_count > 1 AND x.status='sent' AND x.created_at > ${D}) quotes_opened_many_times,
      (SELECT count(*)::int FROM followups f WHERE NOT f.done AND f.due_at < now()) followups_overdue`);
  const lostQuotes = await q(`SELECT x.number, x.total::float, x.discount::float, x.lost_reason, x.opened_count, u.name sales, c.name customer,
      (SELECT string_agg(qi.description, ', ') FROM (SELECT description FROM quotation_items WHERE quotation_id=x.id ORDER BY id LIMIT 4) qi) items
    FROM quotations x LEFT JOIN users u ON u.id=x.user_id LEFT JOIN customers c ON c.id=x.customer_id WHERE x.status='rejected' AND x.created_at > ${D} ORDER BY x.id DESC LIMIT 15`);
  return { days, quotes, lostReasons, people, sources, cats, gaps, lostQuotes };
}

r.get('/', h(async (req, res) => {
  const days = Math.min(365, Math.max(7, +req.query.days || 90));
  const s = await getSettings(); let last = null; try { last = JSON.parse(s.ai_insights_last || 'null'); } catch (e) { last = null; }
  res.json({ ...(await stats(days)), ai: last, ai_ready: !!s.ai_api_key });
}));
r.post('/ai', h(async (req, res) => {
  const days = Math.min(365, Math.max(7, +req.body.days || 90));
  const st = await stats(days);
  const lang = req.body.lang === 'en' ? 'simple English' : 'simple Hinglish (Hindi written in English letters, like the owner talks)';
  const system = `You are a sharp, practical sales coach for a small IT & security solutions business in India (CCTV, computers, networking, attendance, UPS; B2B and B2C, quotations followed by orders).
Analyse the CRM numbers given as JSON for the last ${days} days. Write in ${lang}. Be specific: quote the numbers and names. No generic advice, no fluff.
Format in Markdown with exactly these sections:
## Kyun quotation haar rahe hain (why we lose)
## Kya kami reh rahi hai (gaps in process)
## Team performance (one line per person: strengths, weakness, one action)
## Agle 7 din mein ye karein (5–7 concrete actions, highest impact first)
If data is too little to judge something, say so in one line.`;
  try {
    const text = await require('../ai').chat({ system, messages: [{ role: 'user', content: JSON.stringify(st) }], maxTokens: 1600, temperature: 0.3 });
    const out = { text, at: new Date().toISOString(), days };
    await setSetting('ai_insights_last', JSON.stringify(out));
    res.json(out);
  } catch (e) { res.status(e.code === 'NO_AI' ? 400 : 502).json({ error: e.message }); }
}));
module.exports = r;
