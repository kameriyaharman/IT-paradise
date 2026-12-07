// Tally integration routes
//  /api/tally/*         — owner (CRM): download XML, import masters, status
//  /api/tally-bridge/*  — Tally bridge on the Tally PC, authenticated with the Tally key from Settings
const express = require('express');
const crypto = require('crypto');
const { q, one, getSettings, setSetting } = require('../db');
const { authenticate, allow, audit } = require('../auth');
const T = require('../tally');

const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const raw = express.text({ type: '*/*', limit: '25mb' });

const owner = express.Router();
owner.use(authenticate, allow('owner'));
owner.get('/status', h(async (req, res) => {
  const s = await getSettings(true);
  if (!s.tally_key) { await setSetting('tally_key', crypto.randomBytes(16).toString('hex')); }
  const since = (s.tally_from_date || '2000-01-01').replace(/[^0-9-]/g, '');
  const k = await one(`SELECT (SELECT count(*)::int FROM invoices WHERE tally_synced_at IS NULL AND date >= $1::date) inv_pending,
    (SELECT count(*)::int FROM payments WHERE tally_synced_at IS NULL AND date >= $1::date) pay_pending,
    (SELECT count(*)::int FROM invoices WHERE tally_synced_at IS NOT NULL) inv_synced, (SELECT count(*)::int FROM payments WHERE tally_synced_at IS NOT NULL) pay_synced,
    (SELECT count(*)::int FROM invoices WHERE tally_error IS NOT NULL AND tally_synced_at IS NULL) + (SELECT count(*)::int FROM payments WHERE tally_error IS NOT NULL AND tally_synced_at IS NULL) errors`, [since]);
  const errors = await q(`SELECT 'invoice' t, id, number, tally_error FROM invoices WHERE tally_error IS NOT NULL AND tally_synced_at IS NULL UNION ALL SELECT 'payment', id, number, tally_error FROM payments WHERE tally_error IS NOT NULL AND tally_synced_at IS NULL LIMIT 20`);
  res.json({ ...k, errors_list: errors, key: (await getSettings(true)).tally_key, last_ping: s.tally_last_ping || null, bridge_url: '/static/downloads/tally-bridge.zip' });
}));
owner.get('/export', h(async (req, res) => {
  const types = String(req.query.types || 'sales,receipt').split(',');
  const r = await T.buildExport({ from: req.query.from, to: req.query.to, types, pending: req.query.pending === '1', masters: req.query.masters !== '0' });
  if (req.query.mark === '1' && r.count) {
    if (r.invoices.length) await q('UPDATE invoices SET tally_synced_at=now(), tally_error=NULL WHERE id = ANY($1)', [r.invoices]);
    if (r.payments.length) await q('UPDATE payments SET tally_synced_at=now(), tally_error=NULL WHERE id = ANY($1)', [r.payments]);
  }
  await audit(req, 'export', 'tally', null, { count: r.count });
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="tally-vouchers-${new Date().toISOString().slice(0, 10)}.xml"`);
  res.send(r.xml);
}));
owner.post('/import', raw, h(async (req, res) => {
  const stats = await T.importData(req.body, { kind: req.query.kind, update_stock: req.query.update_stock === '1', all_ledgers: req.query.all === '1' });
  await audit(req, 'import', 'tally', null, stats);
  res.json(stats);
}));
owner.post('/resend', h(async (req, res) => {
  await q('UPDATE invoices SET tally_synced_at=NULL, tally_error=NULL WHERE id = ANY($1)', [(req.body.invoices || []).map(Number)]);
  await q('UPDATE payments SET tally_synced_at=NULL, tally_error=NULL WHERE id = ANY($1)', [(req.body.payments || []).map(Number)]);
  res.json({ ok: true });
}));
owner.post('/new-key', h(async (req, res) => { const k = crypto.randomBytes(16).toString('hex'); await setSetting('tally_key', k); res.json({ key: k }); }));

const bridge = express.Router();
bridge.use(h(async (req, res, next) => {
  const s = await getSettings();
  const k = req.get('x-tally-key') || req.query.key;
  if (!s.tally_key || !k || k !== s.tally_key) return res.status(401).json({ error: 'Invalid Tally key' });
  await setSetting('tally_last_ping', new Date().toISOString());
  next();
}));
bridge.get('/config', h(async (req, res) => { const s = await getSettings(); res.json({ company: s.tally_company || '', auto: s.tally_auto === '1', pull_masters: s.tally_pull_masters !== '0', interval_min: +s.tally_interval_min || 5 }); }));
bridge.get('/pending', h(async (req, res) => {
  const s = await getSettings();
  if (s.tally_auto !== '1') return res.json({ count: 0, paused: true });
  const r = await T.buildExport({ pending: true, limit: 40 });
  res.json(r);
}));
bridge.post('/ack', h(async (req, res) => {
  const { invoices = [], payments = [], ok, error } = req.body || {};
  if (ok) {
    await q('UPDATE invoices SET tally_synced_at=now(), tally_error=NULL WHERE id = ANY($1)', [invoices.map(Number)]);
    await q('UPDATE payments SET tally_synced_at=now(), tally_error=NULL WHERE id = ANY($1)', [payments.map(Number)]);
  } else {
    await q('UPDATE invoices SET tally_error=$2 WHERE id = ANY($1)', [invoices.map(Number), String(error || 'Tally rejected').slice(0, 500)]);
    await q('UPDATE payments SET tally_error=$2 WHERE id = ANY($1)', [payments.map(Number), String(error || 'Tally rejected').slice(0, 500)]);
  }
  res.json({ ok: true });
}));
bridge.post('/import', raw, h(async (req, res) => res.json(await T.importData(req.body, { update_stock: req.query.update_stock === '1' }))));

module.exports = { owner, bridge };
