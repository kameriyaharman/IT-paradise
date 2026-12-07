// Tally Prime / ERP 9 integration (optional)
//  • Export: Sales vouchers (GST invoice / bill of supply) + Receipt vouchers as Tally XML (Gateway → Import → Vouchers)
//  • Import: Customer masters (Sundry Debtors ledgers) + Stock items from Tally XML export, or CSV
//  • Auto-sync: the small "Tally bridge" (tools/tally-bridge) on the Tally PC pulls pending vouchers and pushes masters
const { XMLParser } = require('fast-xml-parser');
const { q, one, getSettings } = require('./db');

const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const amt = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
const tdate = (d) => { const x = new Date(d || Date.now()); const ist = new Date(x.getTime() + 330 * 60000); return ist.toISOString().slice(0, 10).replace(/-/g, ''); };
const STATES = { '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '27': 'Maharashtra', '29': 'Karnataka', '32': 'Kerala', '33': 'Tamil Nadu', '36': 'Telangana', '37': 'Andhra Pradesh' };
const stateOf = (gstin, fallback) => (gstin && STATES[String(gstin).slice(0, 2)]) || fallback || 'Rajasthan';
const partyName = (c) => (c.tally_name || c.company || c.name || 'Cash').trim();

function envelope(company, body, report = 'All Masters') {
  return `<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>${report}</REPORTNAME>${company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${esc(company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : ''}</REQUESTDESC><REQUESTDATA>${body}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}
function ledgerXml(c, s) {
  const st = stateOf(c.gstin, c.state);
  const addr = [c.address, c.city, c.pincode].filter(Boolean).join(', ');
  return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="${esc(partyName(c))}" ACTION="Create"><NAME.LIST><NAME>${esc(partyName(c))}</NAME></NAME.LIST><PARENT>${esc(s.tally_debtors_group || 'Sundry Debtors')}</PARENT>
<ISBILLWISEON>Yes</ISBILLWISEON>${addr ? `<ADDRESS.LIST TYPE="String"><ADDRESS>${esc(addr)}</ADDRESS></ADDRESS.LIST>` : ''}<LEDSTATENAME>${esc(st)}</LEDSTATENAME><COUNTRYNAME>India</COUNTRYNAME>
${c.gstin ? `<GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE><PARTYGSTIN>${esc(c.gstin)}</PARTYGSTIN>` : '<GSTREGISTRATIONTYPE>Unregistered/Consumer</GSTREGISTRATIONTYPE>'}
${c.phone ? `<LEDGERMOBILE>${esc(c.phone)}</LEDGERMOBILE>` : ''}${c.email ? `<EMAIL>${esc(c.email)}</EMAIL>` : ''}${c.contact_person ? `<LEDGERCONTACT>${esc(c.contact_person)}</LEDGERCONTACT>` : ''}${c.pincode ? `<PINCODE>${esc(c.pincode)}</PINCODE>` : ''}</LEDGER></TALLYMESSAGE>`;
}
function stockItemXml(p) {
  return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><STOCKITEM NAME="${esc(p.name)}" ACTION="Create"><NAME.LIST><NAME>${esc(p.name)}</NAME>${p.sku ? `<NAME>${esc(p.sku)}</NAME>` : ''}</NAME.LIST><BASEUNITS>${esc(p.unit || 'Nos')}</BASEUNITS>
${p.hsn ? `<GSTDETAILS.LIST><APPLICABLEFROM>20170701</APPLICABLEFROM><HSNCODE>${esc(p.hsn)}</HSNCODE><TAXABILITY>Taxable</TAXABILITY><STATEWISEDETAILS.LIST><STATENAME>&#4; Any</STATENAME><RATEDETAILS.LIST><GSTRATEDUTYHEAD>Integrated Tax</GSTRATEDUTYHEAD><GSTRATE>${+p.gst_rate || 0}</GSTRATE></RATEDETAILS.LIST></STATEWISEDETAILS.LIST></GSTDETAILS.LIST>` : ''}</STOCKITEM></TALLYMESSAGE>`;
}

async function salesVoucherXml(inv, s) {
  const c = (await one('SELECT * FROM customers WHERE id=$1', [inv.customer_id])) || { name: 'Cash' };
  const o = inv.order_id ? await one('SELECT * FROM orders WHERE id=$1', [inv.order_id]) : null;
  const items = inv.order_id ? await q('SELECT oi.*, p.name pname, p.unit FROM order_items oi LEFT JOIN products p ON p.id=oi.product_id WHERE order_id=$1 ORDER BY oi.id', [inv.order_id]) : [];
  const sub = items.reduce((a, i) => a + +i.amount, 0) || +inv.subtotal;
  const disc = o ? +o.discount : 0; const f = sub ? (sub - disc) / sub : 1;
  const bos = inv.doc_type === 'bill_of_supply';
  const interstate = c.gstin && s.gstin && c.gstin.slice(0, 2) !== s.gstin.slice(0, 2);
  const salesLedger = inv.supply_type === 'service' ? (s.tally_service_ledger || 'Service Income') : (s.tally_sales_ledger || 'Sales');
  const vtype = bos ? (s.tally_bos_vchtype || 'Sales') : (s.tally_sales_vchtype || 'Sales');
  const party = partyName(c);
  let lines = '', taxable = 0, gst = 0;
  for (const i of items) {
    const val = +i.amount * f; taxable += val; if (!bos) gst += val * (+i.gst_rate || 0) / 100;
    const unit = i.unit || 'Nos';
    if (i.product_id && inv.supply_type !== 'service') {
      lines += `<ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>${esc(i.pname || i.description)}</STOCKITEMNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><RATE>${amt(+i.rate * f)}/${esc(unit)}</RATE><AMOUNT>${amt(val)}</AMOUNT><ACTUALQTY> ${+i.qty} ${esc(unit)}</ACTUALQTY><BILLEDQTY> ${+i.qty} ${esc(unit)}</BILLEDQTY>
<ACCOUNTINGALLOCATIONS.LIST><LEDGERNAME>${esc(salesLedger)}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt(val)}</AMOUNT></ACCOUNTINGALLOCATIONS.LIST></ALLINVENTORYENTRIES.LIST>`;
    } else {
      lines += `<LEDGERENTRIES.LIST><LEDGERNAME>${esc(salesLedger)}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt(val)}</AMOUNT><NARRATION>${esc(i.description)}</NARRATION></LEDGERENTRIES.LIST>`;
    }
  }
  if (!items.length) { taxable = +inv.subtotal; gst = +inv.gst; lines += `<LEDGERENTRIES.LIST><LEDGERNAME>${esc(salesLedger)}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt(taxable)}</AMOUNT></LEDGERENTRIES.LIST>`; }
  gst = bos ? 0 : +inv.gst; // use the invoice's own GST so totals tie exactly
  let tax = '';
  if (gst > 0) {
    if (interstate) tax += `<LEDGERENTRIES.LIST><LEDGERNAME>${esc(s.tally_igst_ledger || 'IGST')}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt(gst)}</AMOUNT></LEDGERENTRIES.LIST>`;
    else { const half = Math.round(gst * 50) / 100; tax += `<LEDGERENTRIES.LIST><LEDGERNAME>${esc(s.tally_cgst_ledger || 'CGST')}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt(half)}</AMOUNT></LEDGERENTRIES.LIST><LEDGERENTRIES.LIST><LEDGERNAME>${esc(s.tally_sgst_ledger || 'SGST')}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt(gst - half)}</AMOUNT></LEDGERENTRIES.LIST>`; }
  }
  const total = +inv.total;
  const round = Math.round((total - taxable - gst) * 100) / 100;
  if (Math.abs(round) >= 0.01) tax += `<LEDGERENTRIES.LIST><LEDGERNAME>${esc(s.tally_round_ledger || 'Round Off')}</LEDGERNAME><ISDEEMEDPOSITIVE>${round < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${amt(round)}</AMOUNT></LEDGERENTRIES.LIST>`;
  return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${esc(vtype)}" ACTION="Create" OBJVIEW="Invoice Voucher View"><DATE>${tdate(inv.date)}</DATE><VOUCHERTYPENAME>${esc(vtype)}</VOUCHERTYPENAME><VOUCHERNUMBER>${esc(inv.number)}</VOUCHERNUMBER>
<REFERENCE>${esc(inv.reference || (o && o.number) || '')}</REFERENCE><PARTYLEDGERNAME>${esc(party)}</PARTYLEDGERNAME><PARTYNAME>${esc(party)}</PARTYNAME><BASICBUYERNAME>${esc(party)}</BASICBUYERNAME>${c.gstin ? `<PARTYGSTIN>${esc(c.gstin)}</PARTYGSTIN>` : ''}<STATENAME>${esc(stateOf(c.gstin, c.state))}</STATENAME><PLACEOFSUPPLY>${esc(stateOf(c.gstin, c.state))}</PLACEOFSUPPLY>
<PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW><ISINVOICE>Yes</ISINVOICE><NARRATION>${esc(`${bos ? 'Bill of supply' : 'GST invoice'} ${inv.number}${o ? ' · order ' + o.number : ''} · from IT Paradise CRM`)}</NARRATION>
<LEDGERENTRIES.LIST><LEDGERNAME>${esc(party)}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><ISPARTYLEDGER>Yes</ISPARTYLEDGER><AMOUNT>-${amt(total)}</AMOUNT><BILLALLOCATIONS.LIST><NAME>${esc(inv.number)}</NAME><BILLTYPE>New Ref</BILLTYPE><AMOUNT>-${amt(total)}</AMOUNT></BILLALLOCATIONS.LIST></LEDGERENTRIES.LIST>
${lines}${tax}</VOUCHER></TALLYMESSAGE>`;
}
async function receiptVoucherXml(p, s) {
  const c = (await one('SELECT * FROM customers WHERE id=$1', [p.customer_id])) || { name: 'Cash' };
  const inv = p.invoice_id ? await one('SELECT number FROM invoices WHERE id=$1', [p.invoice_id]) : null;
  const party = partyName(c);
  const cashLedger = /cash/i.test(p.mode || '') ? (s.tally_cash_ledger || 'Cash') : (s.tally_receipt_ledger || 'Bank');
  return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Receipt" ACTION="Create"><DATE>${tdate(p.date)}</DATE><VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME><VOUCHERNUMBER>${esc(p.number || 'RCPT-' + p.id)}</VOUCHERNUMBER><PARTYLEDGERNAME>${esc(party)}</PARTYLEDGERNAME>
<NARRATION>${esc(`${p.mode || ''}${p.reference ? ' ref ' + p.reference : ''}${inv ? ' against ' + inv.number : ''} · IT Paradise CRM`)}</NARRATION>
<LEDGERENTRIES.LIST><LEDGERNAME>${esc(party)}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><ISPARTYLEDGER>Yes</ISPARTYLEDGER><AMOUNT>${amt(p.amount)}</AMOUNT><BILLALLOCATIONS.LIST><NAME>${esc(inv ? inv.number : (p.number || 'ADV-' + p.id))}</NAME><BILLTYPE>${inv ? 'Agst Ref' : 'Advance'}</BILLTYPE><AMOUNT>${amt(p.amount)}</AMOUNT></BILLALLOCATIONS.LIST></LEDGERENTRIES.LIST>
<LEDGERENTRIES.LIST><LEDGERNAME>${esc(cashLedger)}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-${amt(p.amount)}</AMOUNT></LEDGERENTRIES.LIST></VOUCHER></TALLYMESSAGE>`;
}

// Build one import file. opts: {from,to,types:['sales','receipt'], pending:true, masters:true, limit}
async function buildExport(opts = {}) {
  const s = await getSettings(true);
  const types = opts.types || ['sales', 'receipt'];
  const P = [opts.from || '2000-01-01', opts.to || '2999-12-31'];
  const since = s.tally_from_date || '2000-01-01';
  const pend = opts.pending ? ` AND tally_synced_at IS NULL AND date >= '${since.replace(/[^0-9-]/g, '')}'::date` : '';
  const lim = opts.limit ? ` LIMIT ${+opts.limit}` : '';
  const invs = types.includes('sales') ? await q(`SELECT * FROM invoices WHERE date BETWEEN $1 AND $2${pend} ORDER BY date, id${lim}`, P) : [];
  const pays = types.includes('receipt') ? await q(`SELECT * FROM payments WHERE date BETWEEN $1 AND $2${pend} ORDER BY date, id${lim}`, P) : [];
  let body = '';
  if (opts.masters !== false && (invs.length || pays.length)) {
    const custIds = [...new Set([...invs, ...pays].map(x => x.customer_id).filter(Boolean))];
    for (const c of await q('SELECT * FROM customers WHERE id = ANY($1)', [custIds])) body += ledgerXml(c, s);
    if (invs.length) for (const p of await q(`SELECT DISTINCT p.* FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id = ANY($1)`, [invs.map(i => i.order_id).filter(Boolean)])) body += stockItemXml(p);
  }
  for (const i of invs) body += await salesVoucherXml(i, s);
  for (const p of pays) body += await receiptVoucherXml(p, s);
  return { xml: envelope(s.tally_company, body, 'All Masters'), invoices: invs.map(i => i.id), payments: pays.map(p => p.id), count: invs.length + pays.length };
}

// ---------- Import (Tally XML masters or CSV) ----------
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#', isArray: (n) => ['TALLYMESSAGE', 'ADDRESS', 'NAME', 'ADDRESS.LIST', 'GSTDETAILS.LIST', 'LEDGSTREGDETAILS.LIST', 'LEDMAILINGDETAILS.LIST', 'STATEWISEDETAILS.LIST', 'RATEDETAILS.LIST'].includes(n) });
const txt = (v) => v == null ? '' : typeof v === 'object' ? (v['#'] != null ? String(v['#']) : '') : String(v);
const first = (v) => Array.isArray(v) ? v[0] : v;
function walk(node, out) {
  if (!node || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    if (k === 'LEDGER') (Array.isArray(v) ? v : [v]).forEach(x => out.ledgers.push(x));
    else if (k === 'STOCKITEM') (Array.isArray(v) ? v : [v]).forEach(x => out.items.push(x));
    else if (typeof v === 'object') (Array.isArray(v) ? v : [v]).forEach(x => walk(x, out));
  }
}
function parseTallyXml(xml) {
  const clean = String(xml).replace(/&#4;/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const out = { ledgers: [], items: [] };
  walk(parser.parse(clean), out);
  return out;
}
const nm = (x) => txt(x['@NAME']) || txt(first(((x['NAME.LIST'] && first(x['NAME.LIST'])) || {}).NAME)) || txt(x.NAME);
function csvRows(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  const sp = (l) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).map(c => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim());
  const head = sp(lines.shift() || '').map(h => h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  return lines.map(l => { const c = sp(l); return Object.fromEntries(head.map((h, i) => [h, c[i] || ''])); });
}

const ph = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? '91' + d : d; };
async function upsertCustomer(c, stats) {
  if (!c.company && !c.name) return;
  const key = (c.tally_name || c.company || c.name).trim();
  let ex = await one('SELECT id FROM customers WHERE lower(tally_name)=lower($1) OR lower(coalesce(company,name))=lower($1) OR ($2::text IS NOT NULL AND gstin=$2) LIMIT 1', [key, c.gstin || null]);
  if (ex) {
    await q(`UPDATE customers SET tally_name=$2, gstin=coalesce(nullif($3,''),gstin), address=coalesce(nullif($4,''),address), state=coalesce(nullif($5,''),state), phone=coalesce(nullif($6,''),phone), email=coalesce(nullif($7,''),email),
      contact_person=coalesce(nullif($8,''),contact_person), pincode=coalesce(nullif($9,''),pincode), city=coalesce(nullif($10,''),city), ledger_group=coalesce(nullif($11,''),ledger_group) WHERE id=$1`,
      [ex.id, key, c.gstin, c.address, c.state, ph(c.phone), c.email, c.contact_person, c.pincode, c.city, c.group]);
    stats.customers_updated++;
  } else {
    await q(`INSERT INTO customers(name,company,tally_name,gstin,address,state,phone,email,contact_person,pincode,city,ledger_group,type) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'business')`,
      [c.contact_person || key, key, key, c.gstin || null, c.address || null, c.state || null, ph(c.phone) || null, c.email || null, c.contact_person || null, c.pincode || null, c.city || null, c.group || null]);
    stats.customers_added++;
  }
}
async function upsertItem(p, stats, opts) {
  if (!p.name) return;
  const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'item-' + Date.now();
  const ex = await one('SELECT id FROM products WHERE lower(name)=lower($1) OR ($2::text IS NOT NULL AND sku=$2) LIMIT 1', [p.name, p.sku || null]);
  if (ex) {
    await q(`UPDATE products SET hsn=coalesce(nullif($2,''),hsn), gst_rate=coalesce($3,gst_rate), unit=coalesce(nullif($4,''),unit), buy_price=CASE WHEN $5::numeric>0 THEN $5 ELSE buy_price END ${opts.update_stock && p.qty != null ? ', stock=' + (+p.qty || 0) : ''} WHERE id=$1`,
      [ex.id, p.hsn, p.gst_rate == null || p.gst_rate === '' ? null : +p.gst_rate, p.unit, +p.rate || 0]);
    stats.items_updated++;
  } else {
    await q(`INSERT INTO products(slug,name,sku,hsn,gst_rate,unit,buy_price,price,stock,published,art) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,false,'dome') ON CONFLICT(slug) DO NOTHING`,
      [slug + (await one('SELECT 1 FROM products WHERE slug=$1', [slug]) ? '-' + Date.now().toString(36) : ''), p.name, p.sku || null, p.hsn || null, p.gst_rate === '' || p.gst_rate == null ? 18 : +p.gst_rate, p.unit || 'Nos', +p.rate || 0, +p.mrp || 0, +p.qty || 0]);
    stats.items_added++;
  }
}

async function importData(body, opts = {}) {
  const s = await getSettings();
  const stats = { customers_added: 0, customers_updated: 0, items_added: 0, items_updated: 0, skipped: 0 };
  const text = Buffer.isBuffer(body) ? body.toString('utf8').replace(/\u0000/g, '') : String(body || '');
  if (/^\s*</.test(text)) {
    const { ledgers, items } = parseTallyXml(text);
    const grp = (s.tally_debtors_group || 'Sundry Debtors').toLowerCase();
    for (const l of ledgers) {
      const parent = txt(l.PARENT).toLowerCase();
      if (!(parent === grp || /debtor/.test(parent) || opts.all_ledgers)) { stats.skipped++; continue; }
      const addrList = first(l['ADDRESS.LIST']) || first((first(l['LEDMAILINGDETAILS.LIST']) || {})['ADDRESS.LIST']) || {};
      const addr = (addrList.ADDRESS || []).map(txt).filter(Boolean).join(', ');
      const gstReg = first(l['LEDGSTREGDETAILS.LIST']) || {};
      const mail = first(l['LEDMAILINGDETAILS.LIST']) || {};
      await upsertCustomer({ tally_name: nm(l), company: nm(l), gstin: txt(l.PARTYGSTIN) || txt(gstReg.GSTIN), address: addr, state: txt(l.LEDSTATENAME) || txt(mail.STATE) || txt(l.STATENAME),
        phone: (txt(l.LEDGERMOBILE) || txt(l.LEDGERPHONE)).replace(/\D/g, '').slice(-12), email: txt(l.EMAIL), contact_person: txt(l.LEDGERCONTACT), pincode: txt(l.PINCODE) || txt(mail.PINCODE), group: txt(l.PARENT) }, stats);
    }
    for (const it of items) {
      const g = first(it['GSTDETAILS.LIST']) || {};
      let rate = null; try { const sw = first(g['STATEWISEDETAILS.LIST']) || {}; const rd = (sw['RATEDETAILS.LIST'] || []).find(r => /integrated/i.test(txt(r.GSTRATEDUTYHEAD))); if (rd) rate = +txt(rd.GSTRATE); } catch (e) { }
      const ob = txt(it.OPENINGBALANCE) || txt(it.CLOSINGBALANCE); const or = txt(it.OPENINGRATE) || txt(it.CLOSINGRATE);
      await upsertItem({ name: nm(it), hsn: txt(g.HSNCODE) || txt((first(it['HSNDETAILS.LIST']) || {}).HSNCODE), gst_rate: rate, unit: txt(it.BASEUNITS), qty: ob ? parseFloat(ob) : null, rate: or ? parseFloat(or) : 0, mrp: parseFloat(txt(it.MRPRATE)) || 0, group: txt(it.PARENT) }, stats, opts);
    }
  } else {
    for (const r of csvRows(text)) {
      const kind = opts.kind || (r.item_name || r.stock_item || r.hsn || r.hsn_sac ? 'items' : 'customers');
      if (kind === 'items') await upsertItem({ name: r.item_name || r.stock_item || r.name, sku: r.sku || r.part_no, hsn: r.hsn || r.hsn_sac, gst_rate: r.gst_rate || r.gst, unit: r.unit || r.uom, qty: r.qty || r.closing_qty || r.quantity, rate: r.rate || r.cost, mrp: r.mrp || r.price }, stats, opts);
      else await upsertCustomer({ tally_name: r.ledger_name || r.name || r.company, company: r.company || r.ledger_name || r.name, gstin: r.gstin || r.gst_no, address: r.address, state: r.state, phone: (r.mobile || r.phone || '').replace(/\D/g, '').slice(-12), email: r.email, contact_person: r.contact_person || r.contact, pincode: r.pincode || r.pin, city: r.city, group: r.group || r.under }, stats);
    }
  }
  return stats;
}

// Parse Tally's reply to an import: <CREATED>, <ALTERED>, <ERRORS>, <LINEERROR>
function parseReply(xml) {
  const n = (t) => +((String(xml).match(new RegExp(`<${t}>(\\d+)</${t}>`)) || [])[1] || 0);
  const errs = [...String(xml).matchAll(/<LINEERROR>([^<]*)<\/LINEERROR>/g)].map(m => m[1]);
  return { created: n('CREATED'), altered: n('ALTERED'), errors: n('ERRORS'), exceptions: n('EXCEPTIONS'), messages: errs };
}

module.exports = { buildExport, importData, parseReply, parseTallyXml };
