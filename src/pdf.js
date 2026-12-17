// Branded PDF generation: quotations, GST invoices, payment receipts, purchase orders
const PDFDocument = require('pdfkit');
const path = require('path');
const { q, one, getSettings } = require('./db');

const F = (n) => path.join(__dirname, 'fonts', `Poppins-${n}.ttf`);
const NAVY = '#0B1F44', BLUE = '#1E9BE0', GREY = '#5B6B82', LINE = '#E3E9F2';
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 });

function words(num) { // Indian numbering amount in words
  num = Math.round(Number(num) || 0);
  if (num === 0) return 'Zero';
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (n) => n < 20 ? a[n] : b[Math.floor(n / 10)] + (n % 10 ? ' ' + a[n % 10] : '');
  const three = (n) => (n >= 100 ? a[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : '') + (n % 100 ? two(n % 100) : '');
  let out = '';
  const cr = Math.floor(num / 1e7); num %= 1e7;
  const lk = Math.floor(num / 1e5); num %= 1e5;
  const th = Math.floor(num / 1000); num %= 1000;
  if (cr) out += three(cr) + ' Crore ';
  if (lk) out += two(lk) + ' Lakh ';
  if (th) out += two(th) + ' Thousand ';
  if (num) out += three(num);
  return out.trim();
}

async function brandSettings() {
  const s = { ...(await getSettings()) };
  if (s.logo_id) { const m = await one('SELECT mime, data FROM media WHERE id=$1', [+s.logo_id]).catch(() => null); if (m && /png|jpe?g/.test(m.mime || '')) s._logo = m.data; }
  return s;
}
// Header: logo position (Settings → Documents): left (default) · right · center ; logo size adjustable
function header(doc, s, title, meta) {
  const pos = s.pdf_logo_pos || 'left'; const L = Math.max(36, Math.min(80, +s.pdf_logo_size || 52));
  const W = doc.page.width; const H = pos === 'center' ? 112 + L : Math.max(104, L + 44);
  doc.rect(0, 0, W, H).fill(NAVY);
  const logoAt = (x, y) => {
    if (s.pdf_logo_pos === 'none') return;
    if (s._logo) { doc.roundedRect(x, y, L, L, L * .19).fill('#fff'); try { doc.image(s._logo, x + 3, y + 3, { fit: [L - 6, L - 6], align: 'center', valign: 'center' }); } catch (e) { } }
    else { doc.roundedRect(x, y, L, L, L * .18).fill(BLUE); doc.fillColor('#fff').font(F('Bold')).fontSize(L * .4).text('IT', x, y + L * .24, { width: L, align: 'center' }); }
  };
  const addr = [s.address, s.city].filter((v, i, a) => v && a.indexOf(v) === i).join(', ') || 'Bhilwara, Rajasthan';
  const contact = [s.phone_sales && ('Ph: ' + s.phone_sales), s.phone_whatsapp && s.phone_whatsapp !== s.phone_sales && ('WA: ' + s.phone_whatsapp), s.email].filter(Boolean).join('  ·  ');
  const company = (x, y, w, align) => {
    doc.fillColor('#fff').font(F('Bold')).fontSize(17).text(s.company_name || 'IT PARADISE', x, y, { width: w, align, lineBreak: false });
    doc.fillColor('#7CC8F2').font(F('Medium')).fontSize(7).text(s.logo_tagline || 'TECHNOLOGY. INTEGRATED.', x, y + 22, { width: w, align, characterSpacing: 1.5 });
    doc.fillColor('#E3ECF8').font(F('Regular')).fontSize(7.8).text(addr, x, y + 34, { width: w, align });
    if (contact) doc.text(contact, x, doc.y + 1, { width: w, align });
    if (s.gstin) doc.text('GSTIN: ' + s.gstin, x, doc.y + 1, { width: w, align }); // (website address intentionally not printed)
  };
  const titleBlock = (x, y, w, align) => {
    doc.fillColor('#fff').font(F('Bold')).fontSize(16).text(title, x, y, { width: w, align });
    doc.font(F('Regular')).fontSize(8.5).fillColor('#C8D6EA');
    const mm = meta.filter(Boolean); mm.forEach((m, i) => doc.text(m, x, y + 24 + i * (mm.length > 4 ? 10.8 : 12), { width: w, align }));
  };
  if (pos === 'center') {
    logoAt((W - L) / 2, 16);
    company(40, L + 24, W - 80, 'center');
    doc.rect(0, H - 1, W, 1).fill('#1C3566');
    const mm = meta.filter(Boolean);
    doc.fillColor('#fff').font(F('Bold')).fontSize(13);
    doc.y = H; doc._hy = H + 26;
    doc.rect(0, H, W, 22).fill('#EEF5FC');
    doc.fillColor(NAVY).font(F('Bold')).fontSize(10).text(title, 40, H + 6, { width: 150 });
    doc.font(F('Regular')).fontSize(8.5).fillColor(GREY).text(mm.join('   ·   '), 190, H + 7, { width: W - 230, align: 'right' });
  } else if (pos === 'right') {
    titleBlock(40, 24, 200, 'left');
    logoAt(W - 40 - L, 22);
    company(W - 40 - L - 12 - 250, 22, 250, 'right');
    doc._hy = H;
  } else {
    logoAt(40, 22);
    company(40 + L + 10, 22, 250, 'left');
    titleBlock(360, 24, 195, 'right');
    doc._hy = H;
  }
  doc.fillColor(NAVY);
}

// Documents are addressed to the COMPANY (party master); the person is "Kind attn."
async function partyOf(customerId, siteId, o = {}) {
  const c = (customerId && await one('SELECT * FROM customers WHERE id=$1', [customerId])) || {};
  const site = siteId ? await one('SELECT * FROM customer_sites WHERE id=$1', [siteId]) : null;
  const company = c.company || c.name || '-';
  const person = o.contact_person || (site && site.contact) || c.contact_person || (c.company && c.name !== c.company ? c.name : '');
  return {
    title: company, location: site ? site.name : '',
    attn: person, phone: o.contact_phone || (site && site.phone) || c.phone, email: (site && site.email) || c.email,
    address: o.party_address || (site ? [site.address, site.city, site.state].filter(Boolean).join(', ') : [c.address, c.city, c.state, c.pincode].filter(Boolean).join(', ')),
    gstin: (site && site.gstin) || c.gstin, state: (site && site.state) || c.state, raw: c,
  };
}
function party(doc, y, label, c) {
  const P = c.title ? c : { title: c.company || c.name || '-', attn: c.company && c.name !== c.company ? c.name : c.contact_person, address: [c.address, c.city].filter(Boolean).join(', '), phone: c.phone, email: c.email, gstin: c.gstin };
  doc.font(F('Medium')).fontSize(7.5).fillColor(BLUE).text(label, 40, y, { characterSpacing: 1 });
  doc.font(F('Bold')).fontSize(11.5).fillColor(NAVY).text(P.title + (P.location ? ' — ' + P.location : ''), 40, y + 12, { width: 300 });
  doc.font(F('Regular')).fontSize(8.5).fillColor(GREY)
    .text([P.attn && ('Kind attn: ' + P.attn), P.address, [P.phone && ('Ph: ' + P.phone), P.email].filter(Boolean).join('  ·  '), P.gstin && ('GSTIN: ' + P.gstin)].filter(Boolean).join('\n'), 40, doc.y + 2, { width: 300 });
  return doc.y;
}

function itemsTable(doc, y, items, hsnLabel, incl) {
  const hasUnit = items.some(it => it.unit);
  const cols = [{ k: '#', w: 22 }, { k: 'Item', w: hasUnit ? 199 : 227 }, { k: hsnLabel || 'HSN', w: 48 }, { k: 'Qty', w: 34, r: 1 }];
  if (hasUnit) cols.push({ k: 'UOM', w: 30 });
  cols.push({ k: incl ? 'Rate (incl.)' : 'Rate', w: 70, r: 1 }, { k: 'GST', w: 36, r: 1 }, { k: incl ? 'Amount (incl.)' : 'Amount', w: 76, r: 1 });
  const descW = cols[1].w - 8;
  const head = () => {
    let x = 40; doc.rect(40, y, 515, 22).fill('#EEF5FC');
    doc.font(F('Medium')).fontSize(8).fillColor(NAVY);
    cols.forEach(c => { doc.text(c.k, x + 4, y + 7, { width: c.w - 8, align: c.r ? 'right' : 'left', lineBreak: false }); x += c.w; });
    y += 26; doc.font(F('Regular')).fontSize(8.5);
  };
  head();
  items.forEach((it, i) => {
    const h = Math.max(18, doc.heightOfString(it.description || '', { width: descW }) + 8);
    if (y + h > 760) { doc.addPage(); y = 50; head(); }
    let x = 40;
    const g = 1 + (+it.gst_rate || 0) / 100;
    const vals = [i + 1, it.description, it.hsn || '', +it.qty];
    if (hasUnit) vals.push(it.unit || '');
    vals.push(inr(incl ? Math.round(it.rate * g * 100) / 100 : it.rate), (+it.gst_rate || 0) + '%', inr(incl ? Math.round(it.amount * g * 100) / 100 : it.amount));
    cols.forEach((c, j) => { doc.fillColor(j === 1 ? NAVY : GREY).text(String(vals[j]), x + 4, y + 3, { width: c.w - 8, align: c.r ? 'right' : 'left' }); x += c.w; });
    y += h;
    doc.moveTo(40, y).lineTo(555, y).strokeColor(LINE).lineWidth(0.5).stroke();
  });
  if (y > 640) { doc.addPage(); y = 50; } // keep totals + amount in words together on one page
  return y + 8;
}

function totals(doc, y, t, interstate, nonGst, incl) {
  const row = (label, val, bold) => {
    doc.font(F(bold ? 'Bold' : 'Regular')).fontSize(bold ? 11 : 9).fillColor(bold ? NAVY : GREY).text(label, 360, y, { width: 110 });
    doc.text(val, 470, y, { width: 85, align: 'right' }); y += bold ? 20 : 15;
  };
  row(incl ? 'Taxable value' : 'Sub total', inr(t.subtotal));
  if (+t.discount) row('Discount', '- ' + inr(t.discount));
  if (nonGst) { } else if (interstate) row('IGST', inr(t.gst));
  else { row('CGST', inr(t.gst / 2)); row('SGST', inr(t.gst / 2)); }
  doc.rect(360, y - 2, 195, 26).fill(NAVY);
  doc.font(F('Bold')).fontSize(11).fillColor('#fff').text(incl ? 'Total (incl. GST)' : 'Grand total', 368, y + 5); doc.text(inr(t.total), 470, y + 5, { width: 78, align: 'right' });
  y += 34;
  doc.font(F('Regular')).fontSize(8).fillColor(GREY).text(`Amount in words: Rupees ${words(t.total)} Only`, 40, y, { width: 515 });
  return y + 18;
}

function footer(doc, s, lines, tc) {
  let y = doc.y + 14;
  const need = 90 + (tc ? tc.length * 11 : 0);
  if (y + need > 790) { doc.addPage(); y = 60; }
  doc.font(F('Medium')).fontSize(8).fillColor(BLUE).text('TERMS', 40, y, { characterSpacing: 1 });
  doc.font(F('Regular')).fontSize(8).fillColor(GREY).text(lines.filter(Boolean).join('\n'), 40, y + 12, { width: 300 });
  if (tc && tc.length) { doc.moveDown(0.6); doc.font(F('Medium')).fontSize(8).fillColor(BLUE).text('TERMS & CONDITIONS', 40, doc.y, { characterSpacing: 1 }); doc.font(F('Regular')).fontSize(7.6).fillColor(GREY).text(tc.join('\n'), 40, doc.y + 2, { width: 330 }); }
  if (s.bank_details) doc.text('Bank: ' + s.bank_details, 40, doc.y + 4, { width: 300 });
  doc.font(F('Medium')).fontSize(8.5).fillColor(NAVY).text(`For ${s.company_name || 'IT PARADISE'}`, 380, y + 12, { width: 175, align: 'right' });
  doc.font(F('Regular')).fontSize(7.5).fillColor(GREY).text('Authorised signatory', 380, y + 50, { width: 175, align: 'right' });
}

function stream(res, filename, build, title) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, displayTitle: true, info: { Title: title || filename.replace(/\.pdf$/i, ''), Author: 'IT Paradise' } });
  res.setHeader('Content-Type', 'application/pdf');
  const ascii = filename.replace(/[^\x20-\x7E]/g, '').replace(/"/g, '') || 'document.pdf';
  res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  doc.pipe(res);
  build(doc);
  doc.end();
}

// File name / PDF title for a quotation: its subject (or party), then the number — e.g. "CCTV for Sharma School - QT-1712-0005"
function quoteTitle(qt, P) {
  const main = (qt.subject || (P && P.title && P.title !== '-' ? 'Quotation for ' + P.title : '') || 'Quotation').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${main} - ${qt.number}`;
}
async function quotationPdf(res, id) {
  const s = await brandSettings();
  const qt = await one('SELECT * FROM quotations WHERE id=$1', [id]);
  if (!qt) return res.status(404).send('Not found');
  const items = await q('SELECT qi.*, p.hsn FROM quotation_items qi LEFT JOIN products p ON p.id=qi.product_id WHERE quotation_id=$1 ORDER BY qi.id', [id]);
  const P = await partyOf(qt.customer_id, qt.site_id, qt);
  const u = qt.user_id ? await one('SELECT name,phone FROM users WHERE id=$1', [qt.user_id]) : null;
  const d = new Date(qt.created_at); const valid = new Date(d.getTime() + qt.validity_days * 864e5);
  const interstate = P.gstin && s.gstin && P.gstin.slice(0, 2) !== s.gstin.slice(0, 2);
  const qTitle = quoteTitle(qt, P);
  stream(res, qTitle + '.pdf', (doc) => {
    header(doc, s, 'QUOTATION', [qt.number + (qt.version > 1 ? ` (v${qt.version})` : ''), 'Date: ' + d.toLocaleDateString('en-IN'), 'Valid till: ' + valid.toLocaleDateString('en-IN'), qt.reference && ('Ref: ' + qt.reference)]);
    const hy = doc._hy; let py = party(doc, hy + 16, 'QUOTATION FOR', P);
    doc.font(F('Medium')).fontSize(7.5).fillColor(BLUE).text('YOUR CONTACT', 380, hy + 16, { width: 175, align: 'right', characterSpacing: 1 });
    doc.font(F('Bold')).fontSize(10).fillColor(NAVY).text(u ? u.name : (s.company_name || 'IT PARADISE'), 380, hy + 28, { width: 175, align: 'right' });
    doc.font(F('Regular')).fontSize(8.5).fillColor(GREY).text([u && u.phone, s.phone_sales, s.email].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('\n'), 380, hy + 43, { width: 175, align: 'right' });
    py = Math.max(py, doc.y) + 8;
    if (qt.subject) { doc.font(F('Medium')).fontSize(9).fillColor(NAVY).text('Subject: ' + qt.subject, 40, py, { width: 515 }); py = doc.y + 6; }
    const incl = qt.price_mode === 'inclusive';
    let y = itemsTable(doc, Math.max(py, hy + 101), items, qt.supply_type === 'service' ? 'SAC' : 'HSN', incl);
    y = totals(doc, y, qt, interstate, qt.doc_type === 'bill_of_supply', incl);
    doc.y = y;
    const terms = [qt.doc_type === 'bill_of_supply' ? '' : (incl ? 'All prices are INCLUSIVE of GST.' : 'Prices are EXCLUSIVE of GST; GST is charged extra as shown.'), ...(qt.terms || s.quote_terms || '').split(/\n+/).map(x => x.trim())].filter(Boolean);
    footer(doc, s, [`Payment: ${qt.payment_terms}`, `Warranty: ${qt.warranty}`, `Validity: ${qt.validity_days} days`, (qt.delivery_terms || s.delivery_terms) && `Delivery: ${qt.delivery_terms || s.delivery_terms}`, qt.notes && `Note: ${qt.notes}`, (qt.attachments || []).length && `Attachments: ${(qt.attachments || []).map(a => a.name).join(', ')}`].filter(Boolean), terms);
  });
}

async function invoicePdf(res, id) {
  const s = await brandSettings();
  const inv = await one('SELECT * FROM invoices WHERE id=$1', [id]);
  if (!inv) return res.status(404).send('Not found');
  const order = await one('SELECT * FROM orders WHERE id=$1', [inv.order_id]);
  const items = await q('SELECT oi.*, p.hsn FROM order_items oi LEFT JOIN products p ON p.id=oi.product_id WHERE order_id=$1 ORDER BY oi.id', [inv.order_id]);
  const P = await partyOf(inv.customer_id, inv.site_id || (order && order.site_id), { contact_person: order && order.contact_person });
  const serials = await q('SELECT s.serial, p.name FROM serials s JOIN products p ON p.id=s.product_id WHERE s.order_id=$1', [inv.order_id]);
  const interstate = P.gstin && s.gstin && P.gstin.slice(0, 2) !== s.gstin.slice(0, 2);
  const bos = inv.doc_type === 'bill_of_supply';
  const title = bos ? 'BILL OF SUPPLY' : 'TAX INVOICE';
  stream(res, `${inv.number}.pdf`, (doc) => {
    header(doc, s, title, [inv.number, 'Date: ' + new Date(inv.date).toLocaleDateString('en-IN'), 'Order: ' + (order ? order.number : '-'), (inv.supply_type === 'service' ? 'Supply of services' : 'Supply of goods'), inv.reference && ('Ref: ' + inv.reference)]);
    let py = party(doc, doc._hy + 16, 'BILL TO', P);
    let y = itemsTable(doc, Math.max(py + 10, doc._hy + 101), items, inv.supply_type === 'service' ? 'SAC' : 'HSN');
    y = totals(doc, y, { subtotal: order ? order.subtotal : inv.subtotal, discount: order ? order.discount : 0, gst: inv.gst, total: inv.total }, interstate, bos);
    if (bos) { doc.font(F('Regular')).fontSize(7.5).fillColor(GREY).text('Non-GST bill of supply — tax not charged.', 40, y - 6); y += 8; }
    doc.font(F('Medium')).fontSize(9).fillColor(NAVY).text(`Paid: ${inr(inv.paid)}    Balance: ${inr(inv.total - inv.paid)}`, 40, y);
    if (serials.length) {
      doc.font(F('Regular')).fontSize(7.5).fillColor(GREY).text('Serial nos: ' + serials.map(x => `${x.serial}`).join(', '), 40, y + 16, { width: 515 });
    }
    doc.y = y + 40;
    footer(doc, s, ['Goods once sold will not be taken back.', 'Warranty as per manufacturer terms.', s.upi_id && `UPI: ${s.upi_id}`, 'Subject to Bhilwara jurisdiction.']);
  });
}

async function receiptPdf(res, id) {
  const s = await brandSettings();
  const p = await one('SELECT * FROM payments WHERE id=$1', [id]);
  if (!p) return res.status(404).send('Not found');
  const c = (await one('SELECT * FROM customers WHERE id=$1', [p.customer_id])) || {};
  const inv = p.invoice_id ? await one('SELECT number,total,paid FROM invoices WHERE id=$1', [p.invoice_id]) : null;
  stream(res, `receipt-${p.id}.pdf`, (doc) => {
    header(doc, s, 'PAYMENT RECEIPT', [p.number || ('RCPT-' + p.id), 'Date: ' + new Date(p.date).toLocaleDateString('en-IN')]);
    party(doc, doc._hy + 16, 'RECEIVED FROM', c);
    doc.font(F('Bold')).fontSize(26).fillColor(NAVY).text(inr(p.amount), 40, 220);
    doc.font(F('Regular')).fontSize(9).fillColor(GREY).text(`Rupees ${words(p.amount)} Only`, 40, 256);
    doc.text(`Mode: ${p.mode}${p.reference ? ' · Ref: ' + p.reference : ''}`, 40, 272);
    if (inv) doc.text(`Against invoice ${inv.number} · Balance due: ${inr(inv.total - inv.paid)}`, 40, 286);
    doc.y = 330; footer(doc, s, ['Thank you for your business.']);
  });
}

async function poPdf(res, id) {
  const s = await brandSettings();
  const po = await one('SELECT * FROM purchase_orders WHERE id=$1', [id]);
  if (!po) return res.status(404).send('Not found');
  const sup = (await one('SELECT * FROM suppliers WHERE id=$1', [po.supplier_id])) || {};
  const items = await q('SELECT i.*, p.name AS description, p.hsn FROM purchase_order_items i JOIN products p ON p.id=i.product_id WHERE po_id=$1', [id]);
  stream(res, `${po.number}.pdf`, (doc) => {
    header(doc, s, 'PURCHASE ORDER', [po.number, 'Date: ' + new Date(po.created_at).toLocaleDateString('en-IN')]);
    party(doc, doc._hy + 16, 'SUPPLIER', sup);
    const y = itemsTable(doc, 210, items.map(i => ({ ...i, gst_rate: 18, amount: i.qty * i.rate })));
    doc.font(F('Bold')).fontSize(11).fillColor(NAVY).text('Total (excl. GST): ' + inr(po.total), 300, y + 6, { width: 255, align: 'right' });
    doc.y = y + 40; footer(doc, s, [po.notes || 'Please deliver at the earliest.']);
  });
}

async function jobPdf(res, id) {
  const s = await brandSettings();
  const j = await one('SELECT j.*, u.name tech FROM jobs j LEFT JOIN users u ON u.id=j.technician_id WHERE j.id=$1', [id]);
  if (!j) return res.status(404).send('Not found');
  const P = await partyOf(j.customer_id, j.site_id, {}); if (!j.customer_id) { P.title = '-'; P.phone = j.phone; }
  const parts = await q('SELECT * FROM job_parts WHERE job_id=$1 ORDER BY id', [id]);
  const serials = await q('SELECT s.serial, p.name FROM serials s LEFT JOIN products p ON p.id=s.product_id WHERE s.job_id=$1', [id]);
  const media = async (mid) => mid ? one('SELECT mime, data FROM media WHERE id=$1', [mid]) : null;
  const carry = j.kind === 'carry_in'; const done = ['completed', 'closed', 'delivered', 'ready'].includes(j.status);
  const title = carry ? (done ? 'REPAIR REPORT' : 'JOB SHEET') : (j.kind === 'installation' ? 'INSTALLATION REPORT' : 'SERVICE REPORT');
  const dev = j.device || {};
  const sig = await media(j.signature_id); const photos = []; for (const pid of (j.photos_after || []).slice(0, 3)) { const m = await media(pid); if (m && /jpe?g|png/.test(m.mime || '')) photos.push(m); }
  const label = { open: 'Open', assigned: 'Assigned', on_the_way: 'On the way', in_progress: 'In progress', completed: 'Completed', closed: 'Closed', received: 'Received', diagnosing: 'Diagnosing', awaiting_approval: 'Awaiting approval', repairing: 'Repairing', ready: 'Ready for pickup', delivered: 'Delivered', cancelled: 'Cancelled' };
  stream(res, `${j.number}.pdf`, (doc) => {
    header(doc, s, title, [j.number, 'Date: ' + new Date(j.created_at).toLocaleDateString('en-IN'), 'Status: ' + (label[j.status] || j.status)]);
    const hy = doc._hy; const pyEnd = party(doc, hy + 16, 'CUSTOMER', { ...P, address: j.address || P.address, phone: P.phone || j.phone });
    const kv = (k, v, x, y) => { doc.font(F('Medium')).fontSize(7.5).fillColor(BLUE).text(k.toUpperCase(), x, y, { characterSpacing: .6 }); doc.font(F('Regular')).fontSize(9).fillColor(NAVY).text(v || '—', x, y + 10, { width: 170 }); };
    kv('Technician', j.tech, 380, hy + 12); kv('Priority / coverage', `${j.priority || 'normal'} · ${j.coverage || 'paid'}`, 380, hy + 42);
    const hm = (m) => m == null ? '' : (m >= 60 ? Math.floor(m / 60) + ' h ' : '') + (m % 60) + ' min';
    if (j.work_started_at) kv('Time on job', (j.work_minutes != null ? hm(j.work_minutes) : 'In progress') + ` · started ${new Date(j.work_started_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`, 380, hy + 72);
    let y = Math.max(hy + 110, pyEnd + 12);
    doc.roundedRect(40, y, 515, carry ? 92 : 50, 8).fill('#F4F7FB'); doc.fillColor(NAVY);
    if (carry) {
      kv('Device', [dev.type, dev.brand, dev.model].filter(Boolean).join(' · '), 52, y + 10); kv('Serial no.', dev.serial, 230, y + 10); kv('Estimate', +j.estimate ? inr(j.estimate) : '—', 410, y + 10);
      kv('Accessories received', (dev.accessories || []).join(', ') || 'None', 52, y + 48); kv('Condition', dev.condition, 230, y + 48); kv('Expected by', dev.expected ? new Date(dev.expected).toLocaleDateString('en-IN') : '—', 410, y + 48);
      y += 104;
    } else { kv('Job', j.title, 52, y + 10); kv('Category', j.category, 300, y + 10); y += 62; }
    doc.font(F('Medium')).fontSize(8).fillColor(BLUE).text('PROBLEM REPORTED', 40, y, { characterSpacing: 1 }); doc.font(F('Regular')).fontSize(9).fillColor(NAVY).text(j.issue || '—', 40, y + 12, { width: 515 }); y = doc.y + 10;
    if (j.notes) { doc.font(F('Medium')).fontSize(8).fillColor(BLUE).text('ENGINEER NOTES', 40, y, { characterSpacing: 1 }); doc.font(F('Regular')).fontSize(9).fillColor(NAVY).text(j.notes, 40, y + 12, { width: 515 }); y = doc.y + 10; }
    if ((j.checklist || []).length) { doc.font(F('Medium')).fontSize(8).fillColor(BLUE).text('CHECKLIST', 40, y, { characterSpacing: 1 }); doc.font(F('Regular')).fontSize(8.5).fillColor(NAVY).text(j.checklist.map(x => `${x.done ? '[x]' : '[  ]'}  ${x.t}`).join('\n'), 40, y + 12, { width: 515 }); y = doc.y + 10; }
    if (serials.length) { doc.font(F('Medium')).fontSize(8).fillColor(BLUE).text('SERIAL NUMBERS', 40, y, { characterSpacing: 1 }); doc.font(F('Regular')).fontSize(8.5).fillColor(NAVY).text(serials.map(x => `${x.serial} (${x.name || ''})`).join(', '), 40, y + 12, { width: 515 }); y = doc.y + 10; }
    if (parts.length) {
      doc.font(F('Medium')).fontSize(8).fillColor(BLUE).text('PARTS USED', 40, y, { characterSpacing: 1 });
      y = itemsTable(doc, y + 14, parts.map(p => ({ description: p.description + (p.serial ? ` (SN ${p.serial})` : '') + (p.chargeable ? '' : ' — free'), qty: p.qty, rate: p.rate, gst_rate: 18, amount: p.chargeable ? p.qty * p.rate : 0 })));
      const tot = parts.filter(p => p.chargeable).reduce((a, p) => a + p.qty * p.rate, 0);
      doc.font(F('Bold')).fontSize(10).fillColor(NAVY).text('Parts total: ' + inr(tot) + ' + GST', 300, y, { width: 255, align: 'right' }); y = doc.y + 10;
    }
    if (photos.length) { if (y > 640) { doc.addPage(); y = 60; } doc.font(F('Medium')).fontSize(8).fillColor(BLUE).text('PHOTOS (AFTER)', 40, y, { characterSpacing: 1 }); photos.forEach((m, i) => { try { doc.image(m.data, 40 + i * 175, y + 12, { fit: [165, 110] }); } catch (e) { } }); y += 130; }
    if (y > 650) { doc.addPage(); y = 60; }
    if (carry && s.carry_in_terms) { doc.font(F('Medium')).fontSize(8).fillColor(BLUE).text('TERMS', 40, y, { characterSpacing: 1 }); doc.font(F('Regular')).fontSize(7.6).fillColor(GREY).text(s.carry_in_terms, 40, y + 12, { width: 515 }); y = doc.y + 14; }
    y = Math.max(y, 690); if (y > 760) { doc.addPage(); y = 690; }
    if (sig) { try { doc.image(sig.data, 40, y - 40, { fit: [160, 50] }); } catch (e) { } }
    doc.moveTo(40, y + 14).lineTo(220, y + 14).strokeColor('#9AA8BC').stroke(); doc.moveTo(375, y + 14).lineTo(555, y + 14).stroke();
    doc.font(F('Regular')).fontSize(8).fillColor(GREY).text(j.otp_verified ? 'Customer (verified by OTP)' : 'Customer signature', 40, y + 18); doc.text(`For ${s.company_name || 'IT PARADISE'}`, 375, y + 18, { width: 180, align: 'right' });
    doc.text(`Track online: ${(s.public_url || '')}/track?ticket=${j.number}`, 40, y + 34);
  });
}

// Render any of the PDF builders above into a Buffer (for e-mail attachments)
function toBuffer(fn, ...args) {
  return new Promise((resolve, reject) => {
    const { PassThrough } = require('stream'); const out = new PassThrough(); const chunks = [];
    out.setHeader = () => {}; out.status = () => out; out.send = (x) => reject(new Error(String(x)));
    out.on('data', (c) => chunks.push(c)); out.on('end', () => resolve(Buffer.concat(chunks))); out.on('error', reject);
    Promise.resolve(fn(out, ...args)).catch(reject);
  });
}
module.exports = { quoteTitle, toBuffer, partyOf, jobPdf, quotationPdf, invoicePdf, receiptPdf, poPdf, inr, words };
