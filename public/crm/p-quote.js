import { html, useState, useEffect, api, put, patch, useApi, Load, Ic, Badge, Kpi, inr, dt, go, qparam, toast, run, Btn, Modal, F, useForm, Search, Tabs, ProductPicker, Empty, openFile, auth, waLink, openExternal, sharePdf, downloadBlob, canWaDirect, native, CustomerPicker, LineInput, STATES_IN } from './ui.js';
export const DOC_TYPES = { tax_invoice: 'Tax invoice (GST)', bill_of_supply: 'Bill of supply (non-GST)' };
export const SUPPLY = { goods: 'Goods', service: 'Services' };

export function calc(items, discount, incl) {
  if (incl) { // rates typed INCLUDING GST
    const gross = items.reduce((a, i) => a + (+i.qty || 0) * (+i.rate || 0), 0);
    const disc = Math.min(+discount || 0, gross); const f = gross ? (gross - disc) / gross : 1;
    const taxable = items.reduce((a, i) => a + (+i.qty || 0) * (+i.rate || 0) * f / (1 + (i.gst_rate == null ? 18 : +i.gst_rate) / 100), 0);
    const total = Math.round(gross - disc);
    return { sub: items.reduce((a, i) => a + (+i.qty || 0) * (+i.rate || 0) / (1 + (i.gst_rate == null ? 18 : +i.gst_rate) / 100), 0), disc: disc ? (items.reduce((a, i) => a + (+i.qty || 0) * (+i.rate || 0) / (1 + (i.gst_rate == null ? 18 : +i.gst_rate) / 100), 0) - taxable) : 0, gst: total - taxable, total, incl: true };
  }
  const sub = items.reduce((a, i) => a + (+i.qty || 0) * (+i.rate || 0), 0);
  const disc = Math.min(+discount || 0, sub); const f = sub ? (sub - disc) / sub : 1;
  const gst = items.reduce((a, i) => a + (+i.qty || 0) * (+i.rate || 0) * f * ((i.gst_rate == null ? 18 : +i.gst_rate) / 100), 0);
  return { sub, disc, gst, total: Math.round(sub - disc + gst) };
}

// ================= Quotations list =================
export function Quotations({ user }) {
  const q = useApi('quotations'); const [s, setS] = useState(''); const [st, setSt] = useState('');
  return html`<div><div class="ph"><h1>Quotations</h1><div class="row gap"><${Search} value=${s} onInput=${setS} ph="Number / customer"/><a class="btn b-pri" href="#/quotations/new"><${Ic} n="plus" s=${16}/> New quotation</a></div></div>
  <${Tabs} tabs=${[['', 'All'], ['pending_approval', 'Needs approval'], ['draft', 'Draft'], ['sent', 'Sent'], ['accepted', 'Accepted'], ['converted', 'Converted']]} cur=${st} onChange=${setSt}/>
  <${Load} q=${q}>${(rows) => html`<div class="card mt"><table class="tbl"><thead><tr><th>Quotation</th><th>Customer</th><th>Date</th>${user.role === 'owner' && html`<th>By</th><th>Margin</th>`}<th>Total</th><th>Opened</th><th>Status</th></tr></thead><tbody>
    ${rows.filter(r => (!st || r.status === st) && (!s || (r.number + r.cname + (r.company || '')).toLowerCase().includes(s.toLowerCase()))).map(r => html`<tr class="click" onClick=${() => go('/quotations/' + r.id)}>
      <td><b>${r.number}</b>${r.version > 1 && html`<small>v${r.version}</small>`}</td><td>${r.cname}<small>${r.company || ''}</small></td><td>${dt(r.created_at)}</td>${user.role === 'owner' && html`<td>${r.uname}</td><td>${r.total ? Math.round(r.margin / (r.subtotal - r.discount || 1) * 100) + '%' : ''}</td>`}
      <td><b>${inr(r.total)}</b></td><td>${r.opened_count ? r.opened_count + '×' : '—'}</td><td><${Badge} s=${r.status}/></td></tr>`)}</tbody></table></div>`}<//></div>`;
}

// ================= Quotation editor / viewer =================
export function QuoteEditor({ id, user, mobile }) {
  const isNew = id === 'new'; const mode = isNew ? (qparam('mode') || 'quote') : 'quote';
  const [qt, setQt] = useState(null); const [items, setItems] = useState([]); const [party, setParty] = useState({ customer: null, site: null });
  const cust = party.customer;
  const [meta, bindMeta, setMeta] = useForm({ template: '', validity_days: 7, payment_terms: mode === 'quote' ? '50% advance' : '100% advance', warranty: '1 year', discount: 0, notes: '', terms: '', delivery_terms: '', reference: '', contact_person: '', contact_phone: '', party_address: '', subject: '', doc_type: 'tax_invoice', supply_type: 'goods', price_mode: 'exclusive' });
  const [adhoc, setAdhoc] = useState({ company: '', contact_person: '', phone: '', email: '', gstin: '', address: '', city: '', state: 'Rajasthan', save_master: true });
  const [manual, setManual] = useState(null); const [att, setAtt] = useState([]);
  const [lead, setLead] = useState(null); const [pubUrl, setPub] = useState('');
  const tpl = useApi('quote-templates');
  const load = async () => {
    if (isNew) {
      api('quote-defaults').then(dd => setMeta(m => ({ ...m, terms: m.terms || dd.terms, delivery_terms: m.delivery_terms || dd.delivery_terms }))).catch(() => { });
      const lid = qparam('lead'), cid = qparam('customer');
      if (lid) { const d = await api('leads/' + lid); setLead(d.lead); setMeta(m => ({ ...m, contact_person: d.lead.name, contact_phone: d.lead.phone || '' }));
        if (d.lead.customer_id) { const c = await api('customers/' + d.lead.customer_id).catch(() => null); if (c) setParty({ customer: c.customer, site: null }); }
        if (d.product) setItems([{ product_id: d.product.id, description: d.product.name, qty: parseInt(d.lead.quantity) || 1, rate: +d.product.price, gst_rate: 18 }]); }
      if (cid) { const d = await api('customers/' + cid); setParty({ customer: d.customer, site: null }); }
      return;
    }
    const d = await api('quotations/' + id);
    setQt(d.quotation); setPub(d.public_url); setAtt(d.quotation.attachments || []);
    setParty({ customer: d.customer, site: d.customer && d.quotation.site_id ? (d.customer.sites || []).find(x => x.id === d.quotation.site_id) || null : null });
    const Q = d.quotation; const inc = Q.price_mode === 'inclusive';
    setItems(d.items.map(i => ({ ...i, qty: +i.qty, rate: inc ? Math.round(+i.rate * (1 + +i.gst_rate / 100) * 100) / 100 : +i.rate, gst_rate: +i.gst_rate })));
    setMeta({ template: Q.template || '', validity_days: Q.validity_days, payment_terms: Q.payment_terms, warranty: Q.warranty, discount: +Q.discount, notes: Q.notes || '', terms: Q.terms || '', delivery_terms: Q.delivery_terms || '',
      reference: Q.reference || '', contact_person: Q.contact_person || '', contact_phone: Q.contact_phone || '', party_address: Q.party_address || '', subject: Q.subject || '', doc_type: Q.doc_type || 'tax_invoice', supply_type: Q.supply_type || 'goods', price_mode: Q.price_mode || 'exclusive' });
    if (inc && +Q.discount) setMeta(m => ({ ...m, discount: Math.round(+Q.discount * (1 + (+Q.gst / Math.max(1, +Q.subtotal - +Q.discount))) ) }));
  };
  useEffect(() => { load().catch(e => toast(e.message, 'err')); }, [id]);
  const nonGst = meta.doc_type === 'bill_of_supply';
  useEffect(() => { if (nonGst) setItems(a => a.map(i => ({ ...i, gst_rate: 0 }))); }, [nonGst]);
  useEffect(() => { // contact person of the chosen company / location
    if (!cust) return; const st = party.site;
    setMeta(m => ({ ...m, contact_person: m.contact_person && m.contact_person !== '' && qt ? m.contact_person : ((st && st.contact) || cust.contact_person || (cust.company && cust.name !== cust.company ? cust.name : '') || m.contact_person), contact_phone: m.contact_phone && qt ? m.contact_phone : ((st && st.phone) || cust.phone || m.contact_phone) }));
  }, [cust && cust.id, party.site && party.site.id]);
  const locked = qt && ['converted'].includes(qt.status);
  const incl = meta.price_mode === 'inclusive';
  const t = calc(items, meta.discount, incl);
  const upd = (i, k, v) => setItems(items.map((x, j) => j === i ? { ...x, [k]: v } : x));
  const setLine = (i, patch) => setItems(items.map((x, j) => j === i ? { ...x, ...patch } : x));
  const moveItem = (i, d) => { const j = i + d; if (j < 0 || j >= items.length) return; const a = [...items]; [a[i], a[j]] = [a[j], a[i]]; setItems(a); };
  const pRate = (price, g) => incl ? Math.round(+price * (1 + (+g || 0) / 100) * 100) / 100 : +price; // catalogue prices are ex-GST
  // Templates never overwrite your manual quotation: it is kept aside and you can switch back or merge
  const applyTpl = async (tid) => {
    const tp = (tpl.data || []).find(x => x.id === +tid); if (!tp) return;
    const prods = await api('products');
    const tItems = tp.items.map(i => { const p = (i.product_id && prods.find(x => x.id === i.product_id)) || (i.sku && prods.find(x => x.sku === i.sku)); return p ? { product_id: p.id, description: p.name, qty: i.qty, rate: i.rate != null ? pRate(i.rate, p.gst_rate) : pRate(p.price, p.gst_rate), gst_rate: +p.gst_rate, stock: p.stock, reserved: p.reserved } : { description: i.description, qty: i.qty, rate: pRate(i.rate || 0, i.gst_rate == null ? 18 : i.gst_rate), gst_rate: i.gst_rate == null ? 18 : i.gst_rate }; });
    if (!manual && (items.length || meta.terms)) setManual({ items, terms: meta.terms, template: meta.template });
    setItems(tItems);
    setMeta(m => ({ ...m, template: tp.name, terms: tp.terms || (manual ? manual.terms : m.terms) }));
  };
  const backToManual = () => { setItems(manual.items); setMeta(m => ({ ...m, template: manual.template || '', terms: manual.terms })); setManual(null); toast('Back to your manual quotation'); };
  const mergeTpl = () => { setItems([...manual.items, ...items]); setMeta(m => ({ ...m, terms: manual.terms || m.terms })); setManual(null); toast('Template items added to your quotation'); };
  const saveAsTpl = async () => { const name = prompt('Template name (e.g. 8-camera CCTV package)', meta.subject || ''); if (!name) return; await run(() => api('quote-templates', { body: { name, items: items.map(i => ({ ...i, rate: i.product_id ? null : (incl ? Math.round(i.rate / (1 + i.gst_rate / 100) * 100) / 100 : i.rate) })), terms: meta.terms } }), 'Saved as template — find it under Quotation templates'); tpl.reload(); };
  const body = () => {
    const ex = (r, g) => incl ? Math.round(+r / (1 + (+g || 0) / 100) * 10000) / 10000 : +r;
    const gAvg = t.sub ? (t.gst / Math.max(1, t.sub - t.disc)) : 0.18;
    const b = { ...meta, discount: incl ? Math.round((+meta.discount || 0) / (1 + gAvg) * 100) / 100 : meta.discount,
      items: items.map(i => ({ product_id: i.product_id, description: i.description, unit: i.unit || null, qty: i.qty, rate: ex(i.rate, nonGst ? 0 : i.gst_rate), gst_rate: nonGst ? 0 : i.gst_rate })), lead_id: lead ? lead.id : (qt && qt.lead_id), customer_id: cust && cust.id, site_id: party.site ? party.site.id : null, attachments: att };
    if (!cust && (adhoc.company || '').trim()) b.customer = { ...adhoc, one_time: !adhoc.save_master };
    return b;
  };
  const save = async () => {
    if (!items.length) return toast('Add at least one item', 'err');
    if ((!cust || !cust.id) && !(adhoc.company || '').trim()) return toast('Select a party master or fill the party details', 'err');
    if (isNew && mode !== 'quote') {
      const r = await run(() => api('orders', { body: body() }));
      if (r.pending) { toast('Discount/margin above limit — sent to owner for approval', 'warn'); return go('/quotations/' + r.quotation.id); }
      toast(mode === 'invoice' ? 'Invoice created' : 'Order created'); return go('/orders/' + r.id);
    }
    const r = isNew ? await run(() => api('quotations', { body: body() })) : await run(() => put('quotations/' + id, body()));
    toast(r.status === 'pending_approval' ? 'Saved — sent to owner for approval (discount/margin limit)' : 'Quotation saved', r.status === 'pending_approval' ? 'warn' : 'ok');
    if (isNew) go((mobile ? '/quote/' : '/quotations/') + r.id); else load();
    return r;
  };
  const [waPick, setWaPick] = useState(null);
  const waFile = async (r) => { setWaPick(null); const fn = r.filename || ('Quotation ' + qt.number + '.pdf'); const shared = await sharePdf(`/api/quotations/${id}/pdf`, fn, r.text, r.attachments || []);
    if (!shared) { const x = await fetch(`/api/quotations/${id}/pdf`, { headers: { Authorization: 'Bearer ' + auth.token } }); if (x.ok) downloadBlob(await x.blob(), fn); toast('PDF downloaded — attach it in the WhatsApp chat that opens', 'warn'); openExternal(r.waLink); } };
  // Email opens the user's own mail app (Outlook / Gmail / Mail) with the customer, subject and message filled in.
  // A mailto: link can't carry files, so the PDF is downloaded alongside on a computer for attaching (and linked in the message).
  const [mailPick, setMailPick] = useState(null);
  const mailApp = async () => {
    const r = await run(() => api(`quotations/${id}/compose-email`, { body: {} }));
    const href = 'mailto:' + encodeURIComponent(r.to || '').replace(/%40/g, '@') + '?subject=' + encodeURIComponent(r.subject) + '&body=' + encodeURIComponent(r.body);
    setMailPick({ ...r, href }); load();
  };
  const send = async (channel) => { const r = await run(() => api(`quotations/${id}/send`, { body: { channel } }));
    if (r.ok) toast('Sent on ' + channel + ' ✓');
    else if (channel === 'whatsapp' && r.waLink) {
      // No WhatsApp API connected. Android app: opens the customer's own chat with the PDF + attachments.
      // Elsewhere: let the user choose — customer's chat (number filled, PDF as link) or share the PDF file.
      if (canWaDirect() && r.phone) { await sharePdf(`/api/quotations/${id}/pdf`, r.filename || ('Quotation ' + qt.number + '.pdf'), r.text, r.attachments || [], { phone: r.phone }); }
      else setWaPick(r);
    } else toast('Not sent: ' + (r.error || r.status), 'err'); load(); };
  const convert = async () => { if (!confirm('Convert to sales order? Stock will be reserved and GST invoice created.')) return; const o = await run(() => api(`quotations/${id}/convert`, { body: {} }), 'Order created'); go('/orders/' + o.id); };
  if (!isNew && !qt) return html`<div class="spin"><span></span></div>`;
  return html`<div>
    <div class="ph"><h1>${!mobile && html`<a href=${mode === 'quote' ? '#/quotations' : '#/orders'} class="back"><${Ic} n="back"/></a>`} ${isNew ? { quote: 'New quotation', order: 'New sales order', invoice: 'New invoice' }[mode] : 'Quotation ' + qt.number}${qt && html` <${Badge} s=${qt.status}/>`}</h1>
      ${qt && qt.status === 'pending_approval' && user.role === 'owner' && html`<${Btn} kind="green" icon="check" onClick=${async () => { await run(() => api(`quotations/${id}/approve`, { body: {} }), 'Approved'); load(); }}>Approve quotation</${Btn}>`}</div>
    <div class=${mobile ? '' : 'qgrid'}>
      <div class="card pad">
        <${CustomerPicker} value=${party} onChange=${setParty} disabled=${locked} label="Party master"/>
        ${!cust && !locked && html`<div class="party-blocks"><div class="pb-h"><b>Or enter party details</b><label class="chk"><input type="checkbox" checked=${adhoc.save_master} onChange=${(e) => setAdhoc({ ...adhoc, save_master: e.target.checked })}/> Save as party master</label><small class="muted">${adhoc.save_master ? 'Will be added to masters for future quotations' : 'One-time party — not saved in masters'}</small></div>
          <div class="form2">${[['company', 'Party / company name *', 'full'], ['contact_person', 'Contact person'], ['phone', 'Mobile'], ['email', 'Email'], ['gstin', 'GSTIN'], ['address', 'Address', 'full'], ['city', 'City']].map(([k, l, full]) => html`<${F} l=${l} full=${!!full}><input value=${adhoc[k]} onInput=${(e) => setAdhoc({ ...adhoc, [k]: k === 'gstin' ? e.target.value.toUpperCase() : e.target.value })}/></${F}>`)}
          <${F} l="State"><select value=${adhoc.state} onChange=${(e) => setAdhoc({ ...adhoc, state: e.target.value })}>${STATES_IN.map(x => html`<option>${x}</option>`)}</select></${F}></div></div>`}
        ${cust && html`<div class="form2 party-f"><${F} l="Contact person (Kind attn.)"><input disabled=${locked} ...${bindMeta('contact_person')}/></${F}><${F} l="Contact mobile"><input disabled=${locked} ...${bindMeta('contact_phone')}/></${F}>
          <${F} l="Against reference (PO / enquiry / tender no.)"><input disabled=${locked} ...${bindMeta('reference')} placeholder="e.g. PO-4521 dt 05/12 / Tender 12"/></${F}><${F} l="Subject"><input disabled=${locked} ...${bindMeta('subject')} placeholder="e.g. Supply & installation of CCTV"/></${F}>
          <${F} l="Party address on document (blank = from master / location)" full><input disabled=${locked} ...${bindMeta('party_address')} placeholder=${party.site ? [party.site.address, party.site.city].filter(Boolean).join(', ') : [cust.address, cust.city].filter(Boolean).join(', ')}/></${F}></div>`}
        <div class="qitems-wrap"><table class="tbl qitems"><thead><tr><th class="qn">#</th><th>Item</th><th>Qty</th><th>UOM</th><th>Rate</th>${!mobile && html`<th>GST</th><th>Stock</th>`}<th>Amount</th><th></th></tr></thead><tbody>
          ${items.map((i, ix) => html`<tr><td class="qn"><div class="qmove">${!locked && html`<button title="Move up" disabled=${ix === 0} onClick=${() => moveItem(ix, -1)}>▲</button>`}<b>${ix + 1}</b>${!locked && html`<button title="Move down" disabled=${ix === items.length - 1} onClick=${() => moveItem(ix, 1)}>▼</button>`}</div></td><td><${LineInput} value=${i.description} disabled=${locked} onInput=${(v) => upd(ix, 'description', v)} onPick=${(s2) => setLine(ix, s2.kind === 'product' ? { product_id: s2.product_id, unit: s2.unit || i.unit || 'Nos', description: s2.description, rate: pRate(s2.rate, s2.gst_rate), gst_rate: +s2.gst_rate, stock: s2.stock, reserved: s2.reserved } : { product_id: null, description: s2.description, rate: pRate(s2.rate, s2.gst_rate), gst_rate: +s2.gst_rate })}/></td>
            <td><input type="number" class="num" value=${i.qty} disabled=${locked} onInput=${(e) => upd(ix, 'qty', e.target.value)}/></td>
            <td><input class="uom" list="uom-list" value=${i.unit || ''} placeholder="Nos" disabled=${locked} onInput=${(e) => upd(ix, 'unit', e.target.value)}/></td>
            <td><input type="number" class="num w" value=${i.rate} disabled=${locked} onInput=${(e) => upd(ix, 'rate', e.target.value)}/></td>
            ${!mobile && html`<td><select value=${i.gst_rate} disabled=${locked || nonGst} onChange=${(e) => upd(ix, 'gst_rate', +e.target.value)}>${[0, 5, 12, 18, 28].map(g => html`<option value=${g}>${g}%</option>`)}</select></td>
            <td>${i.product_id ? html`<span class=${(i.stock - i.reserved) >= i.qty ? 't-green' : 't-red'}>${i.stock != null ? 'In stock ' + (i.stock - (i.reserved || 0)) : ''}</span>` : '—'}</td>`}
            <td><b>${inr(i.qty * i.rate)}</b></td><td>${!locked && html`<button class="icbtn" title="Remove line" onClick=${() => setItems(items.filter((_, j) => j !== ix))}><${Ic} n="x" s=${14}/></button>`}</td></tr>`)}
        </tbody></table></div>
        <datalist id="uom-list">${['Nos', 'Pcs', 'Set', 'Pair', 'Box', 'Mtr', 'Roll', 'Kg', 'Ltr', 'Hrs', 'Job', 'Lot', 'Sq.ft', 'Rft'].map(u => html`<option value=${u}/>`)}</datalist>
        ${!locked && html`<div class="row gap qadd"><span class="muted small">${items.length} line(s) — no limit</span><button class="btn b-ghost sm" onClick=${() => setItems([...items, { description: '', qty: 1, rate: 0, gst_rate: nonGst ? 0 : 18, unit: 'Nos' }])}><${Ic} n="plus" s=${14}/> Add blank line</button></div>`}
        ${!locked && html`<${ProductPicker} onPick=${(p) => setItems([...items, p.custom ? { description: p.name || 'Service', qty: 1, rate: 0, gst_rate: 18 } : p.saved ? { description: p.description, qty: 1, rate: pRate(p.rate, p.gst_rate), gst_rate: +p.gst_rate } : { product_id: p.id, unit: p.unit || 'Nos', description: p.name, qty: 1, rate: pRate(p.price, p.gst_rate), gst_rate: +p.gst_rate, stock: p.stock, reserved: p.reserved }])}/>`}
        ${manual && html`<div class="tpl-bar"><span>📦 Template <b>${meta.template}</b> loaded — your manual quotation (${manual.items.length} items) is kept safe.</span><button class="btn b-ghost sm" onClick=${backToManual}>↩ Back to my manual quotation</button><button class="btn b-ghost sm" onClick=${mergeTpl}>⊕ Add template items to my quotation</button></div>`}
      </div>
      <div class="card pad qsum">
        <h3>Summary</h3>
        <div class="sline"><span>Prices</span><select class="sel" disabled=${locked || nonGst} value=${meta.price_mode} onChange=${(e) => setMeta(m => ({ ...m, price_mode: e.target.value }))}><option value="exclusive">Excluding GST (GST extra)</option><option value="inclusive">Including GST</option></select></div>
        <div class="sline"><span>${incl ? 'Taxable value' : 'Sub total'}</span><b>${inr(t.sub)}</b></div>
        <div class="sline"><span>Discount ₹${incl ? ' (incl. GST)' : ''}</span><input type="number" class="num w" disabled=${locked} ...${bindMeta('discount')}/></div>
        <div class="sline"><span>GST${incl ? ' (included)' : ''}</span><b>${inr(t.gst)}</b></div>
        <div class="sline total"><span>${incl ? 'Total (incl. GST)' : 'Grand total'}</span><b>${inr(t.total)}</b></div>
        <p class="muted small">${incl ? 'Rates you type include GST — the PDF shows inclusive rates and the GST inside them.' : 'Rates you type exclude GST — GST is added on top.'}</p>
        ${qt && user.role === 'owner' && qt.margin != null && html`<div class="sline"><span>Margin</span><b class="t-green">${inr(qt.margin)} (${Math.round(qt.margin / ((qt.subtotal - qt.discount) || 1) * 100)}%)</b></div>`}
        <div class="form2">
          <${F} l="Invoice type"><select disabled=${locked} ...${bindMeta('doc_type')}>${Object.entries(DOC_TYPES).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></${F}>
          <${F} l="Supply of"><select disabled=${locked} ...${bindMeta('supply_type')}>${Object.entries(SUPPLY).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></${F}>
          <${F} l="Template (keeps your items safe)"><div class="row gap"><select class="grow" disabled=${locked} value="" onChange=${(e) => applyTpl(e.target.value)}><option value="">${meta.template || 'Choose template…'}</option>${(tpl.data || []).map(x => html`<option value=${x.id}>${x.name}</option>`)}</select>${!locked && items.length > 0 && html`<button class="btn b-ghost sm" title="Save these items as a template" onClick=${saveAsTpl}>Save as template</button>`}</div></${F}>
          <${F} l="Validity (days)"><input type="number" disabled=${locked} ...${bindMeta('validity_days')}/></${F}>
          <${F} l="Payment"><select disabled=${locked} ...${bindMeta('payment_terms')}>${['50% advance', '100% advance', '30% advance', 'On delivery', '15 days credit', '30 days credit'].map(x => html`<option>${x}</option>`)}</select></${F}>
          <${F} l="Warranty"><input disabled=${locked} ...${bindMeta('warranty')}/></${F}><${F} l="Delivery terms"><input disabled=${locked} ...${bindMeta('delivery_terms')}/></${F}><${F} l="Notes" full><input disabled=${locked} ...${bindMeta('notes')}/></${F}>
          <${F} l="Terms & conditions (printed on PDF — edit for this quotation)" full><textarea rows="7" class="tc" disabled=${locked} ...${bindMeta('terms')}></textarea></${F}>
        </div>
        ${mode === 'quote' && html`<${QuoteAttachments} att=${att} setAtt=${setAtt} items=${items} locked=${locked} dirty=${!isNew}/>`}
        ${!locked && html`<${Btn} kind="navy" onClick=${save}>${isNew ? { quote: 'Save quotation', order: 'Create sales order', invoice: 'Create invoice' }[mode] : 'Save changes'}</${Btn}>`}
        ${mailPick && html`<${Modal} title="Send quotation by email" onClose=${() => setMailPick(null)}>
          <p class="muted small">${mailPick.to ? 'To: ' + mailPick.to : 'No email saved for this party — type it in your mail app (and add it to the party master).'}</p>
          <div class="wa-pick"><a class="wa-opt mail-opt" href=${mailPick.href} onClick=${() => setTimeout(() => setMailPick(null), 400)}><b>Open in my email app</b><small>Outlook, Gmail app, Apple Mail, Thunderbird — opens with customer, subject and message ready. The message has the PDF link.</small></a>
            ${!native() && html`<button class="wa-opt mail-opt" onClick=${async () => { const x = await fetch(`/api/quotations/${id}/pdf`, { headers: { Authorization: 'Bearer ' + auth.token } }); if (x.ok) downloadBlob(await x.blob(), mailPick.filename); location.href = mailPick.href; setMailPick(null); toast('PDF downloaded — attach it in the email that opened', 'ok'); }}><b>Download PDF + open email app</b><small>To attach the PDF file itself (drag it from Downloads into the email)</small></button>`}
            <a class="wa-opt mail-opt" target="_blank" rel="noopener" href=${'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(mailPick.to || '') + '&su=' + encodeURIComponent(mailPick.subject) + '&body=' + encodeURIComponent(mailPick.body)}><b>Open in Gmail (browser)</b><small>If your computer has no mail app set up</small></a>
            <button class="wa-opt mail-opt" onClick=${async () => { setMailPick(null); await send('email'); }}><b>Send directly from CRM</b><small>Uses Settings › Email (Resend) — PDF and attachments attached automatically</small></button></div><//>`}
        ${waPick && html`<${Modal} title="Send on WhatsApp" onClose=${() => setWaPick(null)}>
          <p class="muted small">WhatsApp API is not connected, so WhatsApp opens on this device.${waPick.phone ? ' Customer: +' + waPick.phone : ' No mobile number on this party — choose the chat in WhatsApp.'}</p>
          <div class="wa-pick">${waPick.phone && !native() && html`<button class="wa-opt" onClick=${async () => { const x = await fetch(`/api/quotations/${id}/pdf`, { headers: { Authorization: 'Bearer ' + auth.token } }); if (x.ok) downloadBlob(await x.blob(), waPick.filename); setWaPick(null); openExternal(waPick.waLink); toast('PDF downloaded — drag it from Downloads into the WhatsApp chat', 'ok'); }}><b>Open +${waPick.phone}'s chat + download PDF</b><small>Recommended on computer — WhatsApp opens on the customer’s number; drag the downloaded PDF into the chat to attach it</small></button>`}
            ${waPick.phone && html`<button class="wa-opt" onClick=${() => { setWaPick(null); openExternal(waPick.waLink); }}><b>Open +${waPick.phone}'s chat</b><small>Number filled automatically · quotation PDF${(waPick.attachments || []).length ? ' & attachments' : ''} go as links the customer taps to open</small></button>`}
            <button class="wa-opt" onClick=${() => waFile(waPick)}><b>Send the PDF file${(waPick.attachments || []).length ? 's' : ''}</b><small>${native() ? 'Pick the customer’s chat in WhatsApp' : 'Phone: share sheet → WhatsApp → customer · Computer: PDF downloads and the chat opens — attach it there'}</small></button></div>
          <p class="muted small">In the Android staff app (latest version) the PDF goes straight into the customer’s chat — no choosing needed.</p><//>`}
        ${qt && html`<div class="qbtns"><${Btn} kind="ghost" icon="doc" onClick=${() => openFile(`/api/quotations/${id}/pdf`)}>PDF</${Btn}>
          <${Btn} kind="wa" icon="wa" disabled=${qt.status === 'pending_approval'} onClick=${() => send('whatsapp')}>WhatsApp</${Btn}>
          <${Btn} kind="ghost" icon="send" disabled=${qt.status === 'pending_approval'} onClick=${() => mailApp()}>Email</${Btn}>
          ${!locked && html`<${Btn} icon="cart" disabled=${qt.status === 'pending_approval'} onClick=${convert}>Convert to order</${Btn}>`}</div>
          <p class="muted small">Tracks when the customer opens the PDF · opened ${qt.opened_count}× ${qt.last_opened_at ? '· last ' + dt(qt.last_opened_at, 1) : ''}</p>
          ${pubUrl && html`<p class="small"><a href=${pubUrl} target="_blank">Customer link</a> · <a href="#" onClick=${(e) => { e.preventDefault(); navigator.clipboard && navigator.clipboard.writeText(pubUrl); toast('Link copied'); }}>copy</a></p>`}
          ${['sent', 'approved', 'draft'].includes(qt.status) && html`<div class="row gap"><${Btn} sm kind="green" onClick=${async () => { const r = await run(() => api(`quotations/${id}/status`, { body: { status: 'accepted' } }), 'Marked accepted'); if (r.order) go('/orders/' + r.order.id); else load(); }}>Customer accepted</${Btn}><${Btn} sm kind="ghost" onClick=${async () => { const reason = prompt('Why did the customer reject? (helps AI insights)\ne.g. Price high / Bought elsewhere / Budget postponed / Brand preference / No response', 'Price high'); if (reason === null) return; await run(() => api(`quotations/${id}/status`, { body: { status: 'rejected', reason } })); load(); }}>Rejected</${Btn}></div>`}
          ${qt.status === 'converted' && html`<${Btn} kind="ghost" onClick=${async () => { const o = await api('orders'); const x = o.rows.find(r => r.quotation_id === qt.id); if (x) go('/orders/' + x.id); }}>Open order →</${Btn}>`}`}
      </div>
    </div></div>`;
}

// ================= Orders =================
export function Orders({ user }) {
  const q = useApi('orders'); const [st, setSt] = useState('');
  return html`<div><div class="ph"><h1>Orders & invoices</h1><div class="row gap"><a class="btn b-ghost" href="#/quotations/new?mode=invoice"><${Ic} n="doc" s=${16}/> New invoice</a><a class="btn b-pri" href="#/quotations/new?mode=order"><${Ic} n="plus" s=${16}/> New order</a></div></div>
  <${Load} q=${q}>${(d) => html`<div class="kpis"><${Kpi} l=${'Orders (' + new Date().toLocaleString('en-IN', { month: 'short' }) + ')'} v=${d.k.n} sub=${inr(d.k.v, 1)}/><${Kpi} l="To deliver / install" v=${d.k.to_deliver}/><${Kpi} l="Invoices due" v=${d.k.inv_due} sub=${inr(d.k.inv_due_v, 1)} tone="red"/><${Kpi} l="Avg. order value" v=${inr(d.k.avg)}/></div>
    <${Tabs} tabs=${[['', 'All'], ['waiting_payment', 'Waiting payment'], ['scheduled', 'Scheduled'], ['partially_delivered', 'Partial'], ['completed', 'Completed']]} cur=${st} onChange=${setSt}/>
    <div class="card mt"><table class="tbl"><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Amount</th><th>Advance / paid</th><th>Delivery / install</th><th>Invoice</th><th>Status</th></tr></thead><tbody>
    ${d.rows.filter(r => !st || r.status === st).map(r => html`<tr class="click" onClick=${() => go('/orders/' + r.id)}><td><b>${r.number}</b><small>${dt(r.created_at)}</small></td><td>${r.cname}</td><td class="clip">${r.items_text}</td><td><b>${inr(r.total)}</b></td>
      <td>${+r.paid > 0 ? html`<span class="t-green">${inr(r.paid)} ✓</span>` : r.advance_required > 0 ? html`<span class="t-red">Pending ${inr(r.advance_required)}</span>` : '—'}</td>
      <td>${r.status === 'delivered' || r.status === 'completed' ? 'Delivered' : r.delivery_date ? dt(r.delivery_date) + (r.tech ? ' · ' + r.tech : '') : 'Pending'}</td><td>${r.inv || '—'}${r.doc_type === 'bill_of_supply' ? html`<small>Non-GST</small>` : ''}</td><td><${Badge} s=${r.status}/>${r.source === 'dealer' && html` <${Badge} s="sky">Dealer<//>`}</td></tr>`)}</tbody></table></div>`}<//></div>`;
}
export function OrderDetail({ id, user }) {
  const q = useApi('orders/' + id, [id]); const techs = useApi('users'); const [pay, setPay] = useState(false);
  return html`<${Load} q=${q}>${(d) => { const o = d.order; const paid = d.payments.reduce((a, p) => a + +p.amount, 0); const inv = d.invoices[0];
    return html`<div><div class="ph"><h1><a href="#/orders" class="back"><${Ic} n="back"/></a> Order ${o.number} <${Badge} s=${o.status}/></h1>
      <div class="row gap">${inv && html`<${Btn} kind="ghost" icon="doc" onClick=${() => openFile('/api/invoices/' + inv.id + '/pdf')}>GST invoice ${inv.number}</${Btn}>`}${inv && html`<${Btn} kind="ghost" icon="send" onClick=${async () => { const r = await run(() => api('invoices/' + inv.id + '/email', { body: {} })); toast(r.ok ? 'Invoice emailed ✓' : 'Not sent: ' + (r.error || r.status), r.ok ? 'ok' : 'err'); }}>Email invoice</${Btn}>`}<${Btn} kind="green" icon="rupee" onClick=${() => setPay(true)}>Record payment</${Btn}>
      ${user.role === 'owner' && o.status !== 'cancelled' && o.status !== 'completed' && html`<${Btn} kind="ghost" onClick=${async () => { if (confirm('Cancel order and release reserved stock?')) { await run(() => patch('orders/' + id, { status: 'cancelled' })); q.reload(); } }}>Cancel</${Btn}>`}</div></div>
    <div class="kpis sm"><${Kpi} l="Customer" v=${o.cname}/><${Kpi} l="Total" v=${inr(o.total)}/><${Kpi} l="Paid" v=${inr(paid)} tone="green"/><${Kpi} l="Balance" v=${inr(o.total - paid)} tone="red"/><${Kpi} l="Advance required" v=${inr(o.advance_required)}/>${user.role === 'owner' && html`<${Kpi} l="Margin" v=${inr(o.margin)}/>`}</div>
    ${(o.site_name || o.reference || o.dealer_firm || o.contact_person) && html`<p class="muted small">${[o.site_name && '📍 ' + o.site_name, o.contact_person && 'Kind attn: ' + o.contact_person, o.reference && 'Ref: ' + o.reference, o.dealer_firm && '🏪 Dealer order — ' + o.dealer_firm].filter(Boolean).join('  ·  ')}</p>`}
    ${inv && html`<div class="card pad inv-type"><b>Invoice ${inv.number}</b>
      <select value=${inv.doc_type || 'tax_invoice'} onChange=${async (e) => { await run(() => patch('invoices/' + inv.id, { doc_type: e.target.value }), 'Invoice type updated'); q.reload(); }}>${Object.entries(DOC_TYPES).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select>
      <select value=${inv.supply_type || 'goods'} onChange=${async (e) => { await run(() => patch('invoices/' + inv.id, { supply_type: e.target.value }), 'Saved'); q.reload(); }}>${Object.entries(SUPPLY).map(([k, l]) => html`<option value=${k}>Supply of ${l.toLowerCase()}</option>`)}</select>
      <span class="muted small">${inv.tally_synced_at ? '✓ In Tally ' + dt(inv.tally_synced_at) : inv.tally_error ? '⚠ Tally: ' + inv.tally_error : 'Tally: not synced yet'}</span></div>`}
    <div class="g2c wide-l"><div class="card pad"><h3>Items</h3><table class="tbl"><thead><tr><th>Item</th><th>Qty</th><th>Delivered</th><th>Rate</th><th>Amount</th></tr></thead><tbody>
      ${d.items.map(i => html`<tr><td>${i.description}</td><td>${+i.qty}</td><td>${+i.delivered_qty}</td><td>${inr(i.rate)}</td><td>${inr(i.amount)}</td></tr>`)}</tbody></table>
      ${!['delivered', 'completed', 'cancelled'].includes(o.status) && html`<${Btn} kind="ghost" icon="box" onClick=${async () => { if (confirm('Mark all items delivered (stock out)?')) { await run(() => api(`orders/${id}/deliver`, { body: {} }), 'Stock updated'); q.reload(); } }}>Mark delivered (stock out)</${Btn}>`}
      ${d.serials.length > 0 && html`<h4>Serial numbers</h4><div class="chips">${d.serials.map(s => html`<a class="chip" href=${'#/serial/' + encodeURIComponent(s.serial)}>${s.serial}</a>`)}</div>`}</div>
    <div class="col-stack"><div class="card pad"><h3>Delivery / installation</h3>
      <div class="form2"><${F} l="Date"><input type="date" value=${o.delivery_date ? o.delivery_date.slice(0, 10) : ''} onChange=${async (e) => { await run(() => patch('orders/' + id, { delivery_date: e.target.value }), 'Saved'); q.reload(); }}/></${F}>
      <${F} l="Technician"><select value=${o.technician_id || ''} onChange=${async (e) => { await run(() => patch('orders/' + id, { technician_id: e.target.value }), 'Technician assigned'); q.reload(); }}><option value="">—</option>${(techs.data || []).filter(u => u.role === 'tech').map(u => html`<option value=${u.id}>${u.name}</option>`)}</select></${F}></div>
      ${d.jobs.map(j => html`<a class="lrow" href=${'#/jobs/' + j.id}><div><b>${j.number}</b><small>${j.title} · ${j.tech || 'unassigned'}</small></div><${Badge} s=${j.status}/></a>`)}
      ${!d.jobs.length && o.status !== 'waiting_payment' && html`<${Btn} sm kind="ghost" onClick=${async () => { await run(() => api(`orders/${id}/install-job`, { body: {} }), 'Job created'); q.reload(); }}>Create installation job</${Btn}>`}
      ${o.status === 'waiting_payment' && html`<p class="muted small">Installation job is created automatically once advance is received.</p>`}</div>
    <div class="card pad"><h3>Payments</h3>${d.payments.map(p => html`<div class="lrow"><div><b>${inr(p.amount)}</b><small>${dt(p.date)} · ${p.mode}${p.reference ? ' · ' + p.reference : ''}</small></div><${Btn} sm kind="ghost" icon="doc" onClick=${() => openFile('/api/payments/' + p.id + '/receipt')}>Receipt</${Btn}></div>`)}
      ${o.total - paid > 1 && html`<p class="small">Payment link: <a href=${d.pay_link} target="_blank">${d.pay_link}</a></p><a class="btn b-wa sm" target="_blank" href=${waLink(o.cphone, `Namaste ${o.cname} ji, order ${o.number} ka balance ${inr(o.total - paid)} pay karein: ${d.pay_link}`)}><${Ic} n="wa" s=${14}/> Send payment link</a>`}</div></div></div>
    ${pay && html`<${PaymentModal} order=${o} due=${o.total - paid} invoice=${inv} onClose=${() => setPay(false)} onDone=${() => { setPay(false); q.reload(); }}/>`}</div>`; }}<//>`;
}
export function PaymentModal({ order, invoice, due, onClose, onDone, jobId }) {
  const [v, bind] = useForm({ amount: Math.round(due || 0), mode: 'UPI', reference: '' });
  return html`<${Modal} title=${'Record payment' + (invoice ? ' · ' + invoice.number : '')} onClose=${onClose} foot=${html`<${Btn} kind="green" onClick=${async () => { await run(() => api('payments', { body: { ...v, order_id: order && order.id, invoice_id: invoice && invoice.id, customer_id: invoice ? invoice.customer_id : order && order.customer_id, job_id: jobId } }), 'Payment saved — receipt sent'); onDone(); }}>Save & send receipt</${Btn}>`}>
    <div class="form2"><${F} l="Amount ₹"><input type="number" ...${bind('amount')}/></${F}><${F} l="Mode"><select ...${bind('mode')}>${['UPI', 'Cash', 'Card', 'NEFT / RTGS', 'Cheque'].map(m => html`<option>${m}</option>`)}</select></${F}><${F} l="Reference / UTR" full><input ...${bind('reference')}/></${F}></div>
    <p class="muted small">Balance due: ${inr(due)}</p><//>`;
}

// ================= Payments & dues =================
export function Payments({ user }) {
  const q = useApi('payments/dues'); const hist = useApi('payments'); const [sel, setSel] = useState(null); const [tab, setTab] = useState('dues');
  return html`<div><div class="ph"><h1>Payments & dues</h1><${Tabs} tabs=${[['dues', 'Outstanding'], ['history', 'Received']]} cur=${tab} onChange=${setTab}/></div>
  ${tab === 'dues' ? html`<${Load} q=${q}>${(d) => html`<div class="kpis sm"><${Kpi} l="Total outstanding" v=${inr(d.k.total, 1)}/><${Kpi} l="Overdue" v=${inr(d.k.overdue, 1)} tone="red"/></div>
    <div class="card mt"><table class="tbl"><thead><tr><th>Customer</th><th>Invoice</th><th>Amount</th><th>Paid</th><th>Due</th><th>Due date</th><th>Status</th><th>Collect payment</th></tr></thead><tbody>
    ${d.rows.map(r => { const od = r.od; return html`<tr><td><b>${r.cname}</b></td><td>${r.number}<small>${r.order_no || ''}</small></td><td>${inr(r.total)}</td><td>${inr(r.paid)}</td><td><b>${inr(r.total - r.paid)}</b></td><td>${dt(r.due_date)}</td>
      <td>${od > 0 ? html`<${Badge} s="overdue">Overdue ${od} d<//>` : od === 0 ? html`<${Badge} s="due">Due today<//>` : html`<${Badge} s="notdue">Not due<//>`}</td>
      <td class="nowrap"><${Btn} sm kind="wa" icon="wa" onClick=${async () => { const x = await run(() => api('payments/remind/' + r.id, { body: {} })); x.ok ? toast('Reminder sent') : openExternal(x.waLink); }}>Remind</${Btn}> <${Btn} sm kind="green" onClick=${() => setSel(r)}>Record</${Btn}> <${Btn} sm kind="ghost" icon="doc" onClick=${() => openFile('/api/invoices/' + r.id + '/pdf')}/></td></tr>`; })}</tbody></table></div>`}<//>`
    : html`<${Load} q=${hist}>${(rows) => html`<div class="card"><table class="tbl"><thead><tr><th>Date</th><th>Receipt</th><th>Customer</th><th>Invoice</th><th>Amount</th><th>Mode</th><th>By</th><th></th></tr></thead><tbody>
      ${rows.map(p => html`<tr><td>${dt(p.date)}</td><td>${p.number}</td><td>${p.cname}</td><td>${p.inv || '—'}</td><td><b>${inr(p.amount)}</b></td><td>${p.mode}${p.reference ? ' · ' + p.reference : ''}</td><td>${p.uname || ''}</td><td><${Btn} sm kind="ghost" icon="doc" onClick=${() => openFile('/api/payments/' + p.id + '/receipt')}/></td></tr>`)}</tbody></table></div>`}<//>`}
  ${sel && html`<${PaymentModal} invoice=${sel} due=${sel.total - sel.paid} onClose=${() => setSel(null)} onDone=${() => { setSel(null); q.reload(); hist.reload(); }}/>`}</div>`;
}

// ================= Quotation templates (create your own packages) =================
export function QuoteTemplates({ user }) {
  const q = useApi('quote-templates'); const [ed, setEd] = useState(null);
  return html`<div><div class="ph"><h1>Quotation templates</h1><${Btn} icon="plus" onClick=${() => setEd({ name: '', items: [], terms: '' })}>New template</${Btn}></div>
    <p class="muted">Ready packages (e.g. “8 camera CCTV”, “Office network 24 port”). In a quotation choose Template → its items load, and your manual items are kept aside so nothing is overwritten. Product rates left blank use the current catalogue price.</p>
    <${Load} q=${q}>${(rows) => html`<div class="card mt">${rows.length ? html`<table class="tbl"><thead><tr><th>Template</th><th>Items</th><th>Created by</th><th></th></tr></thead><tbody>
      ${rows.map(t => html`<tr><td class="click" onClick=${() => setEd(t)}><b>${t.name}</b><small>${t.description || ''}</small></td><td class="clip">${(t.items || []).map(i => (+i.qty || 1) + '× ' + i.description).join(', ')}</td><td>${t.created_by_name || 'System'}</td>
        <td class="nowrap"><button class="icbtn" onClick=${() => setEd(t)}><${Ic} n="edit" s=${15}/></button><button class="icbtn" onClick=${() => setEd({ ...t, id: null, name: t.name + ' (copy)' })} title="Duplicate"><${Ic} n="plus" s=${15}/></button>${(user.role === 'owner' || t.created_by === user.id) && html`<button class="icbtn" onClick=${async () => { if (confirm('Delete template “' + t.name + '”?')) { await run(() => api('quote-templates/' + t.id, { method: 'DELETE' })); q.reload(); } }}><${Ic} n="trash" s=${15}/></button>`}</td></tr>`)}</tbody></table>` : html`<${Empty}>No templates yet — create your first package.<//>`}</div>`}<//>
    ${ed && html`<${TemplateEdit} t=${ed} onClose=${() => setEd(null)} onDone=${() => { setEd(null); q.reload(); }}/>`}</div>`;
}
function TemplateEdit({ t, onClose, onDone }) {
  const [v, setV] = useState({ name: t.name || '', description: t.description || '', terms: t.terms || '' });
  const [items, setItems] = useState((t.items || []).map(i => ({ ...i })));
  const upd = (i, patch) => setItems(items.map((x, j) => j === i ? { ...x, ...patch } : x));
  const save = async () => { if (!v.name) return toast('Template name required', 'err'); if (!items.length) return toast('Add at least one item', 'err');
    await run(() => t.id ? put('quote-templates/' + t.id, { ...v, items }) : api('quote-templates', { body: { ...v, items } }), 'Template saved'); onDone(); };
  return html`<${Modal} wide title=${t.id ? 'Edit template' : 'New template'} onClose=${onClose} foot=${html`<${Btn} kind="ghost" onClick=${onClose}>Cancel</${Btn}><${Btn} onClick=${save}>Save template</${Btn}>`}>
    <div class="form2"><${F} l="Template name *"><input value=${v.name} onInput=${(e) => setV({ ...v, name: e.target.value })} placeholder="8 camera CCTV package"/></${F}><${F} l="Short description"><input value=${v.description} onInput=${(e) => setV({ ...v, description: e.target.value })}/></${F}></div>
    <table class="tbl qitems mt"><thead><tr><th>Item</th><th>Qty</th><th>Rate (blank = catalogue price)</th><th>GST</th><th></th></tr></thead><tbody>
      ${items.map((i, ix) => html`<tr><td><${LineInput} value=${i.description} onInput=${(x) => upd(ix, { description: x })} onPick=${(s2) => upd(ix, s2.kind === 'product' ? { product_id: s2.product_id, sku: s2.sku, description: s2.description, rate: null, gst_rate: +s2.gst_rate } : { product_id: null, sku: null, description: s2.description, rate: +s2.rate, gst_rate: +s2.gst_rate })}/>${i.product_id ? html`<small class="muted">Catalogue product</small>` : ''}</td>
        <td><input type="number" class="num" value=${i.qty} onInput=${(e) => upd(ix, { qty: e.target.value })}/></td>
        <td><input type="number" class="num w" value=${i.rate == null ? '' : i.rate} placeholder=${i.product_id ? 'current price' : '0'} onInput=${(e) => upd(ix, { rate: e.target.value === '' ? null : e.target.value })}/></td>
        <td><select value=${i.gst_rate == null ? 18 : i.gst_rate} onChange=${(e) => upd(ix, { gst_rate: +e.target.value })}>${[0, 5, 12, 18, 28].map(g => html`<option value=${g}>${g}%</option>`)}</select></td>
        <td><button class="icbtn" onClick=${() => setItems(items.filter((_, j) => j !== ix))}><${Ic} n="x" s=${14}/></button></td></tr>`)}</tbody></table>
    <${ProductPicker} ph="Add product or custom line…" onPick=${(p) => setItems([...items, p.custom ? { description: p.name || 'Service', qty: 1, rate: 0, gst_rate: 18 } : p.saved ? { description: p.description, qty: 1, rate: +p.rate, gst_rate: +p.gst_rate } : { product_id: p.id, sku: p.sku, description: p.name, qty: 1, rate: null, gst_rate: +p.gst_rate }])}/>
    <${F} l="Terms & conditions for this template (optional — replaces default T&C when used)" full><textarea rows="5" value=${v.terms} onInput=${(e) => setV({ ...v, terms: e.target.value })}></textarea></${F}><//>`;
}

// Datasheets, product photos, brochures that go along with the quotation (WhatsApp / email / share)
function QuoteAttachments({ att, setAtt, items, locked, dirty }) {
  const [busy, setBusy] = useState(false);
  const addList = (list) => setAtt(a => { const have = new Set(a.map(x => x.media_id)); return [...a, ...list.filter(x => !have.has(x.media_id))]; });
  const fromProducts = async () => {
    const ids = [...new Set(items.filter(i => i.product_id).map(i => i.product_id))];
    if (!ids.length) return toast('Add catalogue products to the quotation first', 'warn');
    const list = await api('quote-attach-suggest', { body: { product_ids: ids } });
    if (!list.length) return toast('These products have no datasheet / photo uploaded yet (Website admin › Products)', 'warn');
    addList(list); toast(list.length + ' file(s) added — save to keep');
  };
  const upload = async (files) => {
    if (!files || !files.length) return; setBusy(true);
    try { const fd = new FormData(); [...files].forEach(f => fd.append('files', f)); const r = await fetch('/api/files', { method: 'POST', headers: { Authorization: 'Bearer ' + auth.token }, body: fd }); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Upload failed'); addList(j); toast('Added — save to keep'); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return html`<div class="q-att"><div class="row between"><b>Attachments <small class="muted">sent with the quotation on WhatsApp / email</small></b>
    ${!locked && html`<div class="row gap"><button class="btn b-ghost sm" onClick=${fromProducts}><${Ic} n="box" s=${14}/> Add product datasheets & photos</button><label class="btn b-ghost sm filebtn"><${Ic} n="plus" s=${14}/> ${busy ? 'Uploading…' : 'Upload file'}<input type="file" multiple accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx" hidden onChange=${(e) => upload(e.target.files)}/></label></div>`}</div>
    ${att.length ? html`<div class="att-list">${att.map((a, i) => html`<span class="att-chip"><${Ic} n=${a.kind === 'image' ? 'camera' : 'doc'} s=${14}/><a href=${'/media/' + a.media_id} target="_blank">${a.name}</a>${!locked && html`<button title="Remove" onClick=${() => setAtt(x => x.filter((_, j) => j !== i))}>×</button>`}</span>`)}</div>` : html`<p class="muted small">No attachments. Add datasheets / product photos / brochure — they go out together with the quotation PDF.</p>`}
  </div>`;
}
