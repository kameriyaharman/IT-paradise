// Marketing — tracked links for social media (lead source shows the platform), email campaigns, results
import { html, useState, useEffect, api, useApi, Load, Ic, Badge, inr, dt, toast, run, Btn, Modal, F, Tabs, Empty, SOURCES, CATS, STAGES } from './ui.js';

const copy = (t) => { try { navigator.clipboard.writeText(t); toast('Copied'); } catch (e) { prompt('Copy this link', t); } };
const SHARE = {
  facebook: (u) => 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(u),
  linkedin: (u) => 'https://www.linkedin.com/sharing/share-offsite/?url=' + encodeURIComponent(u),
  twitter: (u, t) => 'https://twitter.com/intent/tweet?url=' + encodeURIComponent(u) + '&text=' + encodeURIComponent(t || ''),
  whatsapp: (u, t) => 'https://wa.me/?text=' + encodeURIComponent((t ? t + '\n' : '') + u),
};
const PCOL = { facebook: '#1877F2', instagram: '#E1306C', whatsapp: '#25D366', linkedin: '#0A66C2', youtube: '#FF0000', twitter: '#111', google: '#4285F4', email: '#7A5AF8', indiamart: '#2E3192', sms: '#667085' };

export function Marketing({ user }) {
  const [tab, setTab] = useState((location.hash.match(/tab=(\w+)/) || [])[1] || 'links');
  return html`<div><div class="ph"><h1>Marketing</h1><${Tabs} tabs=${[['links', 'Social media links'], ['email', 'Email campaigns'], ['results', 'Results by source']]} cur=${tab} onChange=${setTab}/></div>
    ${tab === 'links' ? html`<${Links} user=${user}/>` : tab === 'email' ? html`<${Emails} user=${user}/>` : html`<${Results}/>`}</div>`;
}

function Links({ user }) {
  const plats = useApi('/api/marketing/platforms'); const list = useApi('/api/marketing/links');
  const [qs, setQs] = useState(''); const [opts, setOpts] = useState([]); const [target, setTarget] = useState(null); const [url, setUrl] = useState('');
  const [sel, setSel] = useState(['facebook', 'instagram', 'whatsapp']); const [camp, setCamp] = useState(''); const [made, setMade] = useState(null);
  useEffect(() => { const t = setTimeout(() => api('/api/marketing/targets?q=' + encodeURIComponent(qs)).then(setOpts).catch(() => {}), 250); return () => clearTimeout(t); }, [qs]);
  const make = async () => {
    const tgt = target ? target.url : url; if (!tgt) return toast('Choose a product / page or paste a link', 'err');
    const r = await run(() => api('/api/marketing/links', { body: { target: tgt, title: target ? target.name : '', platforms: sel, campaign: camp } }));
    setMade(r); list.reload();
  };
  return html`<div class="g2c wide-l"><div class="col-stack"><div class="card pad"><h3>Create a tracked link</h3>
    <p class="muted small">Share these links on social media. When someone opens it and sends an enquiry, the lead’s <b>Source</b> shows that platform (e.g. Facebook) automatically.</p>
    <${F} l="1. What do you want to share?"><div class="mk-pick">${target ? html`<div class="mk-chosen"><span class="badge t-blue">${target.t}</span><b>${target.name}</b><button class="icbtn" onClick=${() => setTarget(null)}><${Ic} n="x" s=${14}/></button></div>`
      : html`<input placeholder="Search product, category, solution, page…" value=${qs} onInput=${(e) => setQs(e.target.value)}/>
      <div class="mk-opts">${opts.slice(0, 12).map(o => html`<button onClick=${() => setTarget(o)}><span class="badge">${o.t}</span> ${o.name}</button>`)}</div>
      <input class="mt" placeholder="…or paste any link (https://itparadise.in/…)" value=${url} onInput=${(e) => setUrl(e.target.value)}/>`}</div></${F}>
    <${F} l="2. Platforms"><div class="mk-plats">${(plats.data || []).map(p => html`<button type="button" class=${'mk-plat' + (sel.includes(p.key) ? ' on' : '')} style=${{ '--c': PCOL[p.key] }} onClick=${() => setSel(s => s.includes(p.key) ? s.filter(x => x !== p.key) : [...s, p.key])}>${sel.includes(p.key) ? '✓ ' : ''}${p.label}</button>`)}</div></${F}>
    <${F} l="3. Campaign name (optional)"><input value=${camp} onInput=${(e) => setCamp(e.target.value)} placeholder="e.g. Diwali CCTV offer"/></${F}>
    <div class="mt"><${Btn} icon="plus" onClick=${make}>Create links</${Btn}></div></div>
    ${made && html`<div class="card pad mk-made"><h3>Your links</h3>${made.map(l => html`<div class="mk-link"><span class="mk-dot" style=${{ background: PCOL[l.platform] }}></span><div class="grow"><b>${(plats.data || []).find(p => p.key === l.platform)?.label || l.platform}</b>
      <code>${l.short}</code><small class="muted">full: ${l.full}</small></div><div class="row gap"><button class="btn b-ghost sm" onClick=${() => copy(l.short)}>Copy</button>${SHARE[l.platform] && html`<a class="btn sm" target="_blank" href=${SHARE[l.platform](l.short, l.title)}>Share</a>`}</div></div>`)}
      <p class="small muted">Instagram / YouTube: copy the link into your bio, story link sticker or video description.</p></div>`}</div>
  <div class="card pad"><h3>All tracked links</h3><${Load} q=${list}>${(rows) => rows.length ? html`<table class="tbl"><thead><tr><th>Link</th><th>Platform</th><th>Clicks</th><th>Leads</th><th></th></tr></thead><tbody>
    ${rows.map(l => html`<tr><td><b>${l.title || l.target.replace(/^https?:\/\/[^/]+/, '') || '/'}</b><small>${l.campaign || ''} · ${dt(l.created_at)}${user.role === 'owner' && l.uname ? ' · ' + l.uname : ''}</small></td><td><span class="mk-dot" style=${{ background: PCOL[l.platform] }}></span> ${l.platform}</td><td>${l.clicks}</td><td><b>${l.leads}</b></td>
      <td class="nowrap"><button class="btn b-ghost sm" onClick=${() => copy(l.short)}>Copy</button><button class="icbtn" onClick=${async () => { if (confirm('Delete this link? It will stop working.')) { await api('/api/marketing/links/' + l.id, { method: 'DELETE' }); list.reload(); } }}><${Ic} n="trash" s=${14}/></button></td></tr>`)}</tbody></table>` : html`<${Empty}>No links yet<//>`}<//></div></div>`;
}

function Emails({ user }) {
  const list = useApi('/api/marketing/campaigns');
  const [v, setV] = useState({ subject: '', body: 'Dear {name},\n\n', button_label: 'View offer', button_url: '/products', audience: { customers: true, leads: false, dealers: false } });
  const [cnt, setCnt] = useState(null); const set = (k, x) => setV(o => ({ ...o, [k]: x })); const setA = (k, x) => setV(o => ({ ...o, audience: { ...o.audience, [k]: x } }));
  useEffect(() => { const t = setTimeout(() => api('/api/marketing/audience/count', { body: v.audience }).then(setCnt).catch(() => setCnt(null)), 300); return () => clearTimeout(t); }, [JSON.stringify(v.audience)]);
  useEffect(() => { const t = setInterval(() => { if ((list.data || []).some(c => c.status === 'sending')) list.reload(); }, 4000); return () => clearInterval(t); }, [list.data]);
  const send = async () => {
    if (!v.subject || v.body.trim().length < 10) return toast('Write a subject and message', 'err');
    if (!confirm(`Send “${v.subject}” to ${cnt ? cnt.count : '?'} email addresses now?`)) return;
    await run(() => api('/api/marketing/campaigns', { body: v }), 'Sending started'); list.reload();
  };
  return html`<div class="g2c wide-l"><div class="card pad"><h3>New email campaign</h3>
    <div class="form2"><${F} l="Subject" full><input value=${v.subject} onInput=${(e) => set('subject', e.target.value)} placeholder="e.g. 20% off on CCTV installation this month"/></${F}>
    <${F} l="Message ( {name} = customer's name )" full><textarea rows="9" value=${v.body} onInput=${(e) => set('body', e.target.value)}></textarea></${F}>
    <${F} l="Button text"><input value=${v.button_label} onInput=${(e) => set('button_label', e.target.value)}/></${F}><${F} l="Button link (page or full URL)"><input value=${v.button_url} onInput=${(e) => set('button_url', e.target.value)} placeholder="/products/video-surveillance"/></${F}></div>
    <h4>Send to</h4><div class="chips">
      <label class="chk"><input type="checkbox" checked=${v.audience.customers} onChange=${(e) => setA('customers', e.target.checked)}/> Customers</label>
      <label class="chk"><input type="checkbox" checked=${v.audience.leads} onChange=${(e) => setA('leads', e.target.checked)}/> Leads</label>
      <label class="chk"><input type="checkbox" checked=${v.audience.dealers} onChange=${(e) => setA('dealers', e.target.checked)}/> Approved dealers</label></div>
    ${v.audience.leads && html`<div class="form2"><${F} l="Lead stage"><select value=${v.audience.lead_stage || ''} onChange=${(e) => setA('lead_stage', e.target.value)}><option value="">Any</option>${STAGES.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></${F}>
      <${F} l="Lead source"><select value=${v.audience.lead_source || ''} onChange=${(e) => setA('lead_source', e.target.value)}><option value="">Any</option>${Object.entries(SOURCES).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></${F}>
      <${F} l="Interest"><select value=${v.audience.lead_category || ''} onChange=${(e) => setA('lead_category', e.target.value)}><option value="">Any</option>${Object.entries(CATS).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></${F}></div>`}
    <${F} l="Extra email addresses (optional)"><textarea rows="2" value=${v.audience.extra || ''} onInput=${(e) => setA('extra', e.target.value)} placeholder="a@x.com, b@y.com"></textarea></${F}>
    <p class="mk-count">${cnt ? html`<b>${cnt.count}</b> email address${cnt.count === 1 ? '' : 'es'} (unsubscribed people are skipped automatically)` : '…'}</p>
    <div class="row gap"><button class="btn b-ghost" onClick=${async () => { const t = prompt('Send a test to', user.email || ''); if (!t) return; const r = await run(() => api('/api/marketing/campaigns/test', { body: { ...v, test_to: t } })); toast(r.ok ? 'Test sent ✓' : 'Not sent: ' + (r.error || r.status), r.ok ? 'ok' : 'err'); }}>Send test</button>
      ${user.role === 'owner' ? html`<${Btn} icon="send" onClick=${send}>Send campaign</${Btn}>` : html`<span class="muted small">Only the owner can send campaigns</span>`}</div>
    <p class="small muted">Emails go through the service set in Settings › Email (Resend). Every email has an unsubscribe link. The button link carries utm_source=email, so enquiries from it show source “Email”.</p></div>
  <div class="card pad"><h3>Sent campaigns</h3><${Load} q=${list}>${(rows) => rows.length ? rows.map(c => html`<div class="lrow"><div><b>${c.subject}</b><small>${dt(c.created_at)} · ${c.uname || ''}</small></div><div class="r"><b>${c.sent}/${c.total}</b>${c.failed ? html`<small class="t-red">${c.failed} failed</small>` : ''}<${Badge} s=${c.status === 'sent' ? 'won' : 'pending'}>${c.status}<//></div></div>`) : html`<${Empty}>No campaigns yet<//>`}<//></div></div>`;
}

function Results() {
  const [days, setDays] = useState(30); const q = useApi('/api/marketing/results?days=' + days, [days]);
  return html`<div><div class="row gap"><select class="sel" value=${days} onChange=${(e) => setDays(+e.target.value)}>${[7, 30, 90, 365].map(d => html`<option value=${d}>Last ${d} days</option>`)}</select></div>
  <${Load} q=${q}>${(d) => { const max = Math.max(1, ...d.bySource.map(x => x.leads)); return html`<div class="g2c mt"><div class="card pad"><h3>Leads by source</h3>${d.bySource.map(x => html`<div class="mk-bar"><span>${SOURCES[x.source] || x.source}</span><div><i style=${{ width: (x.leads / max * 100) + '%', background: PCOL[x.source] || '#1373C9' }}></i></div><b>${x.leads}</b><small>${x.won} won${+x.value ? ' · ' + inr(x.value) : ''}</small></div>`)}${!d.bySource.length && html`<${Empty}>No leads in this period<//>`}</div>
    <div class="card pad"><h3>Campaigns & links</h3><table class="tbl"><thead><tr><th>Source</th><th>Campaign</th><th>Leads</th><th>Won</th></tr></thead><tbody>${d.byCampaign.map(x => html`<tr><td>${x.src}</td><td>${x.campaign || '—'}</td><td>${x.leads}</td><td>${x.won}</td></tr>`)}</tbody></table>
      <h4 class="mt">Link clicks</h4><div class="chips">${d.clicks.map(x => html`<span class="chip">${x.platform}: <b>${x.clicks}</b></span>`)}</div></div></div>`; }}<//></div>`;
}
