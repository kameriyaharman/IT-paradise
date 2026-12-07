#!/usr/bin/env node
// IT Paradise ↔ Tally bridge — run this on the computer where Tally Prime / ERP 9 is open.
// It needs no extra packages (Node.js 18+). Settings are read from config.json next to this file.
//
//  1. In Tally: F1 (Help) → Settings → Connectivity → Client/Server: "Both", Port 9000  (ERP 9: F12 → Advanced Configuration)
//  2. Copy the Tally key from CRM → Settings → Tally into config.json
//  3. Double-click start-bridge.bat (Windows) or run:  node bridge.js
//
// Every few minutes it:  pulls new invoices + receipts from the CRM → posts them into Tally,
// and (optionally) sends Tally's customer ledgers + stock items back to the CRM.
const fs = require('fs');
const path = require('path');

const cfgFile = path.join(__dirname, 'config.json');
if (!fs.existsSync(cfgFile)) { console.error('config.json not found — copy config.example.json to config.json and fill it in.'); process.exit(1); }
const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
const SERVER = String(cfg.server || '').replace(/\/$/, '');
const TALLY = cfg.tally || 'http://localhost:9000';
const log = (...a) => console.log(new Date().toLocaleString('en-IN'), '·', ...a);

async function api(p, opts = {}) {
  const r = await fetch(SERVER + '/api/tally-bridge' + p, { ...opts, headers: { 'x-tally-key': cfg.key, ...(opts.headers || {}) } });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = { raw: t }; }
  if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
  return j;
}
async function tally(xml) {
  const r = await fetch(TALLY, { method: 'POST', headers: { 'Content-Type': 'text/xml;charset=utf-8' }, body: xml });
  return r.text();
}
const reply = (xml) => {
  const n = (t) => +((String(xml).match(new RegExp(`<${t}>(\\d+)</${t}>`)) || [])[1] || 0);
  return { created: n('CREATED'), altered: n('ALTERED'), errors: n('ERRORS'), lineErrors: [...String(xml).matchAll(/<LINEERROR>([^<]*)<\/LINEERROR>/g)].map(m => m[1]) };
};
const exportReq = (company, type) => `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>ITP${type}</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>${company ? `<SVCURRENTCOMPANY>${company}</SVCURRENTCOMPANY>` : ''}</STATICVARIABLES>
<TDL><TDLMESSAGE><COLLECTION NAME="ITP${type}" ISMODIFY="No"><TYPE>${type}</TYPE><FETCH>*</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;

let lastMasters = 0;
async function cycle() {
  const conf = await api('/config');
  // 1) CRM → Tally : vouchers
  if (conf.auto) {
    const p = await api('/pending');
    if (p.count) {
      log(`Sending ${p.count} voucher(s) to Tally…`);
      const out = reply(await tally(p.xml));
      // Masters in the same file may report "already exists" errors — treat the batch as OK if vouchers were created
      const ok = out.created > 0 && out.lineErrors.every(e => /already exists|duplicate/i.test(e) || !/voucher/i.test(e));
      await api('/ack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invoices: p.invoices, payments: p.payments, ok, error: out.lineErrors.join(' | ') }) });
      log(ok ? `✓ Tally created ${out.created}, altered ${out.altered}` : `✗ Tally errors: ${out.lineErrors.join(' | ') || 'unknown'}`);
    }
  }
  // 2) Tally → CRM : customers + stock items (every 60 min)
  if (conf.pull_masters && Date.now() - lastMasters > 60 * 60000) {
    for (const type of ['Ledger', 'StockItem']) {
      const xml = await tally(exportReq(conf.company, type));
      const r = await api('/import', { method: 'POST', headers: { 'Content-Type': 'text/xml' }, body: xml });
      log(`${type}s → CRM:`, JSON.stringify(r));
    }
    lastMasters = Date.now();
  }
  return (conf.interval_min || 5) * 60000;
}
(async function loop() {
  log(`Tally bridge started · CRM ${SERVER} · Tally ${TALLY}`);
  for (;;) {
    let wait = 5 * 60000;
    try { wait = await cycle(); } catch (e) { log('Error:', e.message, /ECONNREFUSED/.test(e.message + (e.cause && e.cause.code)) ? '(Is Tally open with port 9000 enabled?)' : ''); }
    await new Promise(r => setTimeout(r, wait));
  }
})();
