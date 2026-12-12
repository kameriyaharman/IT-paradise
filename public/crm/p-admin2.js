// Website admin — round 2: categories (landing page + video + SKU codes), menu & page positions, reviews, dealers, catalogue, website guide
import { html, useState, useEffect, api, put, del, useApi, Load, Ic, Badge, inr, dt, go, toast, run, Btn, Modal, F, useForm, Empty, openFile, auth, ago } from './ui.js';
import { ProductMapPanel } from './p-admin.js';

async function upload(files) { const fd = new FormData(); [...files].forEach(f => fd.append('files', f)); return (await api('/api/cms/media', { body: fd })).ids; }
const typeCode = (t) => { const w = String(t || '').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean); return (w.length > 1 ? w.map(x => x[0]).join('') : (w[0] || '').slice(0, 3)).toUpperCase().slice(0, 4); };

// ================= Categories =================
export function Categories() {
  const q = useApi('/api/cms/categories'); const p = useApi('/api/cms/products');
  const move = async (rows, i, d) => { const j = i + d; if (j < 0 || j >= rows.length) return; const r = [...rows]; [r[i], r[j]] = [r[j], r[i]]; await Promise.all(r.map((c, k) => put('/api/cms/categories/' + c.id, { sort: k + 1 }))); q.reload(); };
  return html`<div><div class="ph"><h1>Categories</h1><div class="row gap"><a class="btn b-ghost" href="/categories" target="_blank"><${Ic} n="ext" s=${15}/> View all categories page</a><a class="btn b-pri" href="#/categories/new"><${Ic} n="plus" s=${16}/> Add category</a></div></div>
    <p class="muted">Each category has its own landing page (banner / video, introduction, types) and its own PDF catalogue. Order here = order in menu, category strip and home page.</p>
    <${Load} q=${q}>${(rows) => html`<div class="card mt"><table class="tbl"><thead><tr><th>Order</th><th>Category</th><th>SKU code</th><th>Types</th><th>Banner / video</th><th>Products</th><th></th></tr></thead><tbody>
      ${rows.map((c, i) => html`<tr><td class="nowrap"><button class="icbtn" disabled=${i === 0} onClick=${() => move(rows, i, -1)}>↑</button><button class="icbtn" disabled=${i === rows.length - 1} onClick=${() => move(rows, i, 1)}>↓</button></td>
        <td class="click" onClick=${() => go('/categories/' + c.id)}><b>${c.name}</b><small>/products/${c.slug}</small></td><td><code>${c.code || '—'}</code></td><td class="clip">${(c.subtypes || '').split(',').filter(Boolean).length} types</td>
        <td>${c.video_id || c.video_url ? '🎬 Video' : c.banner_id ? '🖼 Banner' : html`<span class="muted">Illustration</span>`}</td><td>${(p.data || []).filter(x => x.category_id === c.id).length}</td>
        <td class="nowrap"><a class="icbtn" href=${'#/categories/' + c.id}><${Ic} n="edit" s=${15}/></a><a class="icbtn" target="_blank" href=${'/products/' + c.slug}><${Ic} n="ext" s=${15}/></a><button class="icbtn" title="Download catalogue" onClick=${() => openFile('/api/cms/catalogue?category=' + c.slug)}><${Ic} n="download" s=${15}/></button></td></tr>`)}</tbody></table></div>`}<//></div>`;
}
export function CategoryEdit({ id }) {
  const isNew = id === 'new';
  const [v, bind, setV] = useForm({ name: '', slug: '', blurb: '', intro: '', subtypes: '', code: '', subtype_codes: {}, sort: 10 }); const meta = useApi('/api/cms/sku-meta'); const SC = meta.data ? meta.data.categories : [];
  const codeSel = (val, on) => html`<select value=${val || ''} onChange=${(e) => on(e.target.value)}><option value="">—</option>${SC.map(([n, c]) => html`<option value=${c}>${c} — ${n}</option>`)}${val && !SC.find(x => x[1] === val) ? html`<option value=${val}>${val}</option>` : ''}</select>`;
  useEffect(() => { if (!isNew) api('/api/cms/categories').then(rows => { const c = rows.find(x => x.id === +id); if (c) setV({ ...c, subtype_codes: c.subtype_codes || {} }); }); }, [id]);
  const types = String(v.subtypes || '').split(',').map(x => x.trim()).filter(Boolean);
  const setTypes = (arr) => setV(x => ({ ...x, subtypes: arr.join(',') }));
  const setCode = (t, c) => setV(x => ({ ...x, subtype_codes: { ...(x.subtype_codes || {}), [t]: c.toUpperCase().replace(/[^A-Z0-9]/g, '') } }));
  const up = async (k, files, maxMb) => { const f = files[0]; if (f && maxMb && f.size > maxMb * 1048576) return toast(`File is larger than ${maxMb} MB`, 'err'); if (/video/.test(f && f.type)) toast('Uploading video…', 'warn'); const [mid] = await run(() => upload(files)); setV(x => ({ ...x, [k]: mid })); };
  const save = async () => {
    if (!v.name) return toast('Name required', 'err');
    const codes = {}; types.forEach(t => { codes[t] = (v.subtype_codes || {})[t] || v.code || ''; });
    const body = { ...v, subtype_codes: codes };
    const r = await run(() => isNew ? api('/api/cms/categories', { body }) : put('/api/cms/categories/' + id, body), 'Category saved — live on website');
    if (isNew) go('/categories/' + r.id); else setV(x => ({ ...x, ...r }));
  };
  const [nt, setNt] = useState('');
  return html`<div><div class="ph"><h1><a href="#/categories" class="back"><${Ic} n="back"/></a> ${isNew ? 'New category' : v.name}</h1>${!isNew && html`<a class="btn b-ghost" target="_blank" href=${'/products/' + v.slug}><${Ic} n="ext" s=${15}/> View landing page</a>`}</div>
  <div class="g2c wide-l"><div class="col-stack">
    <div class="card pad"><h3>Category details</h3><div class="form2">
      <${F} l="Name"><input ...${bind('name')}/></${F}><${F} l="URL slug"><input ...${bind('slug')} placeholder="auto from name"/></${F}>
      <${F} l="Short line (menu, cards, banner)" full><input ...${bind('blurb')}/></${F}>
      <${F} l="Landing page introduction (blank line = new paragraph)" full><textarea rows="6" ...${bind('intro')}></textarea></${F}></div></div>
    ${!isNew && html`<div class="card pad"><${ProductMapPanel} kind="category" ref=${+id} title="Products in this category"/></div>`}
    <div class="card pad"><h3>Types & SKU codes</h3>
      <p class="muted small">SKU = <b>ITP</b>-<b>category code of the product's type</b>-<b>brand code</b>-<b>0001</b> — e.g. <code>ITP-${(types[0] && (v.subtype_codes || {})[types[0]]) || v.code || 'CAM'}-HIK-0001</code>. Codes are from your SKU standard sheet.</p>
      <div class="form2"><${F} l="Default SKU category code">${codeSel(v.code, (c) => setV(x => ({ ...x, code: c })))}</${F}></div>
      <table class="tbl sm"><thead><tr><th>Type (shown on website)</th><th>SKU category code</th><th></th></tr></thead><tbody>
        ${types.map((t, i) => html`<tr><td><input value=${t} onChange=${(e) => { const a = [...types]; const old = a[i]; a[i] = e.target.value.trim(); setTypes(a); setV(x => { const c = { ...(x.subtype_codes || {}) }; c[a[i]] = c[old]; delete c[old]; return { ...x, subtype_codes: c }; }); }}/></td>
          <td>${codeSel((v.subtype_codes || {})[t] || v.code, (c) => setCode(t, c))}</td>
          <td class="nowrap"><button class="icbtn" disabled=${i === 0} onClick=${() => { const a = [...types]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setTypes(a); }}>↑</button><button class="icbtn" onClick=${() => setTypes(types.filter((_, j) => j !== i))}><${Ic} n="x" s=${14}/></button></td></tr>`)}</tbody></table>
      <div class="row gap mt"><input placeholder="New type e.g. Bullet camera" value=${nt} onInput=${(e) => setNt(e.target.value)}/><${Btn} sm kind="ghost" icon="plus" onClick=${() => { if (nt.trim()) { setTypes([...types, nt.trim()]); setNt(''); } }}>Add type</${Btn}></div>
      <p class="muted small mt">Brand codes are set in Admin → Brands. Unlisted / no brand = OTH, own brand = ITP.</p></div>
  </div><div class="col-stack">
    <div class="card pad"><h3>Landing page banner & video</h3>
      <p class="muted small">Shown at the top of the category page. Video plays muted on loop (MP4 up to 50 MB, or a YouTube link). The image is used as poster / fallback.</p>
      <${F} l="Banner video (MP4)">${v.video_id ? html`<div class="row gap"><video class="thumbvid" src=${'/media/' + v.video_id} muted controls></video><button class="btn b-ghost sm" onClick=${() => setV(x => ({ ...x, video_id: null }))}>Remove</button></div>` : ''}<input type="file" accept="video/mp4,video/webm,video/*" onChange=${(e) => up('video_id', e.target.files, 50)}/></${F}>
      <${F} l="Or video link (YouTube / MP4 URL)"><input ...${bind('video_url')} placeholder="https://youtu.be/…"/></${F}>
      <${F} l="Banner image (wide, 1920×640)"><div class="row gap">${v.banner_id && html`<img class="thumbimg big" src=${'/media/' + v.banner_id}/>`}<input type="file" accept="image/*" onChange=${(e) => up('banner_id', e.target.files, 10)}/>${v.banner_id && html`<button class="btn b-ghost sm" onClick=${() => setV(x => ({ ...x, banner_id: null }))}>Remove</button>`}</div></${F}>
      <${F} l="Category tile image (home & all-categories page)"><div class="row gap">${v.image_id && html`<img class="thumbimg big" src=${'/media/' + v.image_id}/>`}<input type="file" accept="image/*" onChange=${(e) => up('image_id', e.target.files, 10)}/>${v.image_id && html`<button class="btn b-ghost sm" onClick=${() => setV(x => ({ ...x, image_id: null }))}>Remove</button>`}</div></${F}></div>
    <div class="card pad"><h3>Position</h3><${F} l="Order (lower = first)"><input type="number" ...${bind('sort')}/></${F}><p class="muted small">Tip: use ↑ ↓ on the categories list.</p></div>
    <div class="row gap"><${Btn} onClick=${save}>Save category</${Btn}>${!isNew && html`<${Btn} kind="ghost" icon="download" onClick=${() => openFile('/api/cms/catalogue?category=' + v.slug)}>PDF catalogue</${Btn}><${Btn} kind="ghost" icon="trash" onClick=${async () => { if (confirm('Delete this category? Products must be moved first.')) { await run(() => del('/api/cms/categories/' + id), 'Deleted'); go('/categories'); } }}>Delete</${Btn}>`}</div>
  </div></div></div>`;
}

// ================= Menu & page positions =================
const KINDS = { link: 'Simple link / custom dropdown', products: 'Products (mega menu with categories)', solutions: 'Solutions dropdown', brands: 'Brands dropdown', support: 'Support dropdown', about: 'About dropdown' };
export function MenuEditor() {
  const s = useApi('/api/cms/settings'); const pages = useApi('/api/cms/pages'); const defs = useApi('/api/cms/menu-defaults');
  const [items, setItems] = useState(null); const [open, setOpen] = useState(null);
  useEffect(() => { if (s.data) { try { setItems(JSON.parse(s.data.nav_menu || '[]')); } catch (e) { setItems([]); } } }, [s.data]);
  if (!items || !defs.data) return html`<div class="spin"><span></span></div>`;
  const D = defs.data.drops, ICONS = defs.data.icons;
  const upd = (i, k, val) => setItems(a => a.map((x, j) => j === i ? { ...x, [k]: val } : x));
  const mv = (arr, i, d) => { const r = [...arr]; const j = i + d; if (j < 0 || j >= r.length) return r; [r[i], r[j]] = [r[j], r[i]]; return r; };
  const kidsOf = (m) => Array.isArray(m.children) ? m.children : (D[m.kind] || []).map(x => ({ ...x }));
  const setKids = (i, fn) => setItems(a => a.map((x, j) => j === i ? { ...x, children: fn(kidsOf(x)) } : x));
  const save = () => run(() => put('/api/cms/settings', { nav_menu: JSON.stringify(items) }), 'Menu saved — live on website');
  const pageOpts = html`<option value="">Link to…</option><option value="#service">Request a service (popup)</option><option value="#enquiry">Enquiry form (popup)</option>${[['/about', 'About us'], ['/contact', 'Contact'], ['/support', 'Support'], ['/track', 'Track ticket'], ['/gallery', 'Gallery'], ['/testimonials', 'Testimonials'], ['/brands', 'Brands'], ['/products', 'All products'], ['/categories', 'All categories'], ['/dealer/login', 'Dealer login']].map(([u, l]) => html`<option value=${u}>${l}</option>`)}${(pages.data || []).map(p => html`<option value=${'/page/' + p.slug}>Page: ${p.title}</option>`)}`;
  return html`<div><div class="ph"><h1>Menu & page positions</h1><a class="btn b-ghost" href="/" target="_blank"><${Ic} n="ext" s=${15}/> View website</a></div>
    <div class="g2c wide-l"><div class="card pad"><h3>Main menu (header)</h3><p class="muted small">Order with ↑ ↓, rename, hide, or add links. Click <b>Dropdown items</b> to choose exactly what shows under About Us, Support, Solutions, etc.</p>
      ${items.map((m, i) => { const kids = kidsOf(m); const isOpen = open === i; return html`<div class=${'menu-block' + (isOpen ? ' open' : '')}><div class="menu-row"><label class="switch"><input type="checkbox" checked=${m.on !== false} onChange=${(e) => upd(i, 'on', e.target.checked)}/><span></span></label>
        <input class="w" value=${m.label} onInput=${(e) => upd(i, 'label', e.target.value)} placeholder="Label"/><input class="grow" value=${m.url} onInput=${(e) => upd(i, 'url', e.target.value)} placeholder="/page/…"/>
        <select value=${m.kind || 'link'} onChange=${(e) => upd(i, 'kind', e.target.value)}>${Object.entries(KINDS).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select>
        ${m.kind !== 'products' ? html`<button class=${'btn sm ' + (isOpen ? '' : 'b-ghost')} onClick=${() => setOpen(isOpen ? null : i)}>Dropdown items (${kids.filter(k => k.on !== false).length})</button>` : html`<small class="muted nowrap">auto: categories</small>`}
        <button class="icbtn" onClick=${() => setItems(a => mv(a, i, -1))}>↑</button><button class="icbtn" onClick=${() => setItems(a => mv(a, i, 1))}>↓</button><button class="icbtn" onClick=${() => { if (confirm('Remove “' + m.label + '” from menu?')) setItems(a => a.filter((_, j) => j !== i)); }}><${Ic} n="x" s=${14}/></button></div>
        ${isOpen && html`<div class="drop-ed">
          ${(m.kind === 'solutions' || m.kind === 'brands') && html`<label class="chk"><input type="checkbox" checked=${m.auto !== false} onChange=${(e) => upd(i, 'auto', e.target.checked)}/> Show all ${m.kind === 'solutions' ? 'solution sectors' : 'brands'} automatically (managed in ${m.kind === 'solutions' ? 'Solutions by sector' : 'Brands'}) — items below are added after them</label>`}
          ${!kids.length && html`<p class="muted small">No dropdown — this is a simple link. Add items to turn it into a dropdown.</p>`}
          ${kids.map((k, ci) => html`<div class="drop-row"><label class="switch sm"><input type="checkbox" checked=${k.on !== false} onChange=${(e) => setKids(i, a => a.map((x, j) => j === ci ? { ...x, on: e.target.checked } : x))}/><span></span></label>
            <select class="ic-sel" value=${k.icon || ''} disabled=${k.all} onChange=${(e) => setKids(i, a => a.map((x, j) => j === ci ? { ...x, icon: e.target.value } : x))}><option value="">no icon</option>${ICONS.map(n => html`<option value=${n}>${n}</option>`)}</select>
            <input value=${k.label} placeholder="Title" onInput=${(e) => setKids(i, a => a.map((x, j) => j === ci ? { ...x, label: e.target.value } : x))}/>
            <input value=${k.sub || ''} placeholder="Small line (optional)" disabled=${k.all} onInput=${(e) => setKids(i, a => a.map((x, j) => j === ci ? { ...x, sub: e.target.value } : x))}/>
            <input class="grow" value=${k.url} placeholder="/page/… or https://…" onInput=${(e) => setKids(i, a => a.map((x, j) => j === ci ? { ...x, url: e.target.value } : x))}/>
            <select class="ln-sel" value="" onChange=${(e) => { const v = e.target.value; if (v) setKids(i, a => a.map((x, j) => j === ci ? { ...x, url: v } : x)); }}>${pageOpts}</select>
            <label class="chk nowrap" title="Shown as the bottom ‘… →’ link"><input type="checkbox" checked=${!!k.all} onChange=${(e) => setKids(i, a => a.map((x, j) => j === ci ? { ...x, all: e.target.checked } : x))}/> bottom link</label>
            <button class="icbtn" onClick=${() => setKids(i, a => mv(a, ci, -1))}>↑</button><button class="icbtn" onClick=${() => setKids(i, a => mv(a, ci, 1))}>↓</button><button class="icbtn" onClick=${() => setKids(i, a => a.filter((_, j) => j !== ci))}><${Ic} n="x" s=${14}/></button></div>`)}
          <div class="row gap mt"><button class="btn b-ghost sm" onClick=${() => setKids(i, a => [...a, { label: 'New item', url: '/', icon: '', on: true }])}><${Ic} n="plus" s=${14}/> Add item</button>
            <select class="sel" value="" onChange=${(e) => { const p = (pages.data || []).find(x => x.slug === e.target.value); if (p) setKids(i, a => [...a, { label: p.title, sub: '', url: '/page/' + p.slug, icon: 'doc', on: true }]); }}><option value="">+ Add a page…</option>${(pages.data || []).map(p => html`<option value=${p.slug}>${p.title}</option>`)}</select>
            ${D[m.kind] && html`<button class="btn b-ghost sm" onClick=${() => { if (confirm('Reset this dropdown to the original items?')) upd(i, 'children', undefined); }}>Reset to default</button>`}</div>
          <p class="muted small">“Dealer login” items hide automatically when dealer login is off or the dealer is already logged in.</p></div>`}</div>`; })}
      <div class="row gap mt"><${Btn} sm kind="ghost" icon="plus" onClick=${() => setItems(a => [...a, { label: 'New link', url: '/', kind: 'link', on: true }])}>Add menu item</${Btn}>
        <select class="sel" value="" onChange=${(e) => { const p = (pages.data || []).find(x => x.slug === e.target.value); if (p) setItems(a => [...a, { label: p.title, url: '/page/' + p.slug, kind: 'link', on: true }]); }}><option value="">+ Add a page…</option>${(pages.data || []).map(p => html`<option value=${p.slug}>${p.title}</option>`)}</select></div>
      <div class="savebar"><${Btn} onClick=${save}>Save menu</${Btn}></div></div>
    <div class="col-stack"><div class="card pad"><h3>Other positions</h3><div class="lrow"><div><b>Home page sections</b><small>Order & on/off of banner slider, categories, solutions, best sellers, reviews…</small></div><a class="btn b-ghost sm" href="#/appearance">Edit</a></div>
      <div class="lrow"><div><b>Categories order</b><small>Menu, category strip, home, catalogue</small></div><a class="btn b-ghost sm" href="#/categories">Edit</a></div>
      <div class="lrow"><div><b>Home banner order</b><small>Slider order</small></div><a class="btn b-ghost sm" href="#/banners">Edit</a></div>
      <div class="lrow"><div><b>Industries order</b><small>Solutions dropdown & home</small></div><a class="btn b-ghost sm" href="#/sectors">Edit</a></div>
      <div class="lrow"><div><b>Brands order</b><small>Brands dropdown & page</small></div><a class="btn b-ghost sm" href="#/brands">Edit</a></div>
      <div class="lrow"><div><b>Any text on the website</b><small>Headings, buttons, footer lines — word to word</small></div><a class="btn b-ghost sm" href="#/texts">Edit</a></div>
      <div class="lrow"><div><b>Header & page layout</b><small>Header style, width, products per row</small></div><a class="btn b-ghost sm" href="#/appearance">Edit</a></div></div></div></div></div>`;
}

// ================= Google reviews =================
export function Reviews() {
  const q = useApi('/api/cms/reviews'); const s = useApi('/api/cms/settings'); const [ed, setEd] = useState(null); const [cfg, setCfg] = useState(null);
  useEffect(() => { if (s.data) setCfg({ google_places_key: s.data.google_places_key || '', google_place_id: s.data.google_place_id || '', review_link: s.data.review_link || '', google_rating: s.data.google_rating || '', google_rating_count: s.data.google_rating_count || '' }); }, [s.data]);
  const toggle = async (r) => { await put('/api/cms/reviews/' + r.id, { show: !r.show }); q.reload(); };
  return html`<div><div class="ph"><h1>Google reviews</h1><div class="row gap"><a class="btn b-ghost" href="/#" target="_blank"><${Ic} n="ext" s=${15}/> View on home page</a><${Btn} icon="plus" onClick=${() => setEd({ rating: 5, show: true, source: 'google' })}>Add review</${Btn}></div></div>
    <p class="muted">Only reviews with <b>Show</b> ticked appear on the website (home page → “What our customers say”). Choose your best ones.</p>
    <div class="g2c wide-l"><${Load} q=${q}>${(all) => { const rows = all.filter(r => r.source !== 'testimonial'); return html`<div class="card">${rows.length ? html`<table class="tbl"><thead><tr><th>Show</th><th>Customer</th><th>Rating</th><th>Review</th><th></th></tr></thead><tbody>
      ${rows.map(r => html`<tr><td><label class="switch"><input type="checkbox" checked=${r.show} onChange=${() => toggle(r)}/><span></span></label></td><td><b>${r.author}</b><small>${r.review_date || ''} · ${r.source}</small></td><td class="nowrap">${'★'.repeat(r.rating)}<span class="muted">${'★'.repeat(5 - r.rating)}</span></td><td class="clip">${r.text}</td>
        <td class="nowrap"><button class="icbtn" onClick=${() => setEd(r)}><${Ic} n="edit" s=${15}/></button><button class="icbtn" onClick=${async () => { if (confirm('Delete review?')) { await del('/api/cms/reviews/' + r.id); q.reload(); } }}><${Ic} n="trash" s=${15}/></button></td></tr>`)}</tbody></table>` : html`<${Empty}>No reviews yet — fetch from Google or add your best reviews manually (copy from your Google Business profile).<//>`}</div>`; }}<//>
    ${cfg && html`<div class="col-stack"><div class="card pad"><h3>Fetch from Google</h3><p class="muted small">Needs a Google Cloud <b>Places API (New)</b> key and your Place ID (find it at developers.google.com/maps/documentation/places/web-service/place-id). Google returns your 5 most relevant reviews; new ones come in hidden — tick Show to publish.</p>
      <${F} l="Places API key"><input type="password" value=${cfg.google_places_key} onInput=${(e) => setCfg({ ...cfg, google_places_key: e.target.value })}/></${F}><${F} l="Place ID"><input value=${cfg.google_place_id} onInput=${(e) => setCfg({ ...cfg, google_place_id: e.target.value })} placeholder="ChIJ…"/></${F}>
      <${F} l="“Write a review” link"><input value=${cfg.review_link} onInput=${(e) => setCfg({ ...cfg, review_link: e.target.value })} placeholder="https://g.page/r/…/review"/></${F}>
      <div class="form2"><${F} l="Overall rating (shown)"><input value=${cfg.google_rating} onInput=${(e) => setCfg({ ...cfg, google_rating: e.target.value })} placeholder="4.8"/></${F}><${F} l="Total reviews"><input value=${cfg.google_rating_count} onInput=${(e) => setCfg({ ...cfg, google_rating_count: e.target.value })} placeholder="250"/></${F}></div>
      <div class="row gap"><${Btn} kind="ghost" onClick=${() => run(() => put('/api/cms/settings', cfg), 'Saved')}>Save</${Btn}><${Btn} icon="download" onClick=${async () => { await put('/api/cms/settings', cfg); const r = await run(() => api('/api/cms/reviews/fetch-google', { body: {} })); toast(`${r.added} new review(s) fetched · rating ${r.rating || '-'}`); q.reload(); }}>Fetch now</${Btn}></div></div></div>`}</div>
    ${ed && html`<${ReviewEdit} r=${ed} onClose=${() => setEd(null)} onDone=${() => { setEd(null); q.reload(); }}/>`}</div>`;
}
function ReviewEdit({ r, onClose, onDone }) {
  const [v, bind, setV] = useForm(r);
  return html`<${Modal} title=${r.id ? 'Edit review' : 'Add review'} onClose=${onClose} foot=${html`<${Btn} onClick=${async () => { if (!v.author) return toast('Name required', 'err'); await run(() => r.id ? put('/api/cms/reviews/' + r.id, v) : api('/api/cms/reviews', { body: v }), 'Saved'); onDone(); }}>Save</${Btn}>`}>
    <div class="form2"><${F} l="Customer name"><input ...${bind('author')}/></${F}><${F} l="Rating"><select value=${v.rating} onChange=${(e) => setV(x => ({ ...x, rating: +e.target.value }))}>${[5, 4, 3, 2, 1].map(n => html`<option value=${n}>${'★'.repeat(n)}</option>`)}</select></${F}>
    <${F} l="Review text" full><textarea rows="5" ...${bind('text')}></textarea></${F}><${F} l="When (e.g. 2 months ago)"><input ...${bind('review_date')}/></${F}><${F} l="Photo URL (optional)"><input ...${bind('photo_url')}/></${F}>
    <label class="chk"><input type="checkbox" ...${bind('show', 'check')}/> Show on website</label></div><//>`;
}

// ================= Testimonials (client references) =================
export function Testimonials() {
  const q = useApi('/api/cms/reviews'); const [ed, setEd] = useState(null);
  const save = async (r, body) => { await put('/api/cms/reviews/' + r.id, body); q.reload(); };
  return html`<div><div class="ph"><h1>Testimonials</h1><div class="row gap"><a class="btn b-ghost" href="/testimonials" target="_blank"><${Ic} n="ext" s=${15}/> View on website</a><${Btn} icon="plus" onClick=${() => setEd({ source: 'testimonial', rating: 5, show: true })}>Add testimonial</${Btn}></div></div>
    <p class="muted">Client references shown on the home page (“Trusted by businesses & institutions”) and on the Testimonials page. Add the client's words, name, designation, company, photo / company logo and the project you did. Only ticked ones are shown; order with ↑ ↓.</p>
    <${Load} q=${q}>${(all) => { const rows = all.filter(r => r.source === 'testimonial').sort((a, b) => (a.sort || 0) - (b.sort || 0) || b.id - a.id);
      const mv = async (i, d) => { const j = i + d; if (j < 0 || j >= rows.length) return; const r = [...rows]; [r[i], r[j]] = [r[j], r[i]]; await Promise.all(r.map((x, k) => put('/api/cms/reviews/' + x.id, { sort: k + 1 }))); q.reload(); };
      return html`<div class="card mt">${rows.length ? html`<table class="tbl"><thead><tr><th>Show</th><th>Client</th><th>Project</th><th>Testimonial</th><th></th></tr></thead><tbody>
      ${rows.map((r, i) => html`<tr><td><label class="switch"><input type="checkbox" checked=${r.show} onChange=${() => save(r, { show: !r.show })}/><span></span></label></td>
        <td><div class="row gap">${r.photo_id ? html`<img class="thumbimg" style="border-radius:50%" src=${'/media/' + r.photo_id}/>` : ''}<div><b>${r.author}</b><small>${[r.designation, r.company].filter(Boolean).join(', ')}</small></div></div></td>
        <td>${r.project || '—'}</td><td class="clip">${r.text}</td>
        <td class="nowrap"><button class="icbtn" disabled=${i === 0} onClick=${() => mv(i, -1)}>↑</button><button class="icbtn" disabled=${i === rows.length - 1} onClick=${() => mv(i, 1)}>↓</button><button class="icbtn" onClick=${() => setEd(r)}><${Ic} n="edit" s=${15}/></button><button class="icbtn" onClick=${async () => { if (confirm('Delete this testimonial?')) { await del('/api/cms/reviews/' + r.id); q.reload(); } }}><${Ic} n="trash" s=${15}/></button></td></tr>`)}</tbody></table>`
        : html`<${Empty}>No testimonials yet — click “Add testimonial” and add your first client reference.<//>`}</div>`; }}<//>
    ${ed && html`<${TestimonialEdit} r=${ed} onClose=${() => setEd(null)} onDone=${() => { setEd(null); q.reload(); }}/>`}</div>`;
}
function TestimonialEdit({ r, onClose, onDone }) {
  const [v, bind, setV] = useForm({ ...r, source: 'testimonial' });
  const up = async (k, files) => { const [id] = await run(() => upload(files)); setV(x => ({ ...x, [k]: id })); };
  const save = async () => { if (!v.author || !v.text) return toast('Client name and testimonial text are required', 'err'); await run(() => r.id ? put('/api/cms/reviews/' + r.id, v) : api('/api/cms/reviews', { body: { ...v, sort: v.sort || 0 } }), 'Saved — live on website'); onDone(); };
  const img = (k, l, round) => html`<${F} l=${l}><div class="row gap">${v[k] && html`<img class="thumbimg big" style=${round ? 'border-radius:50%' : ''} src=${'/media/' + v[k]}/>`}<label class="btn b-ghost sm filebtn"><${Ic} n="plus" s=${14}/> ${v[k] ? 'Change' : 'Upload'}<input type="file" accept="image/*" hidden onChange=${(e) => e.target.files[0] && up(k, e.target.files)}/></label>${v[k] && html`<button class="btn b-ghost sm" onClick=${() => setV(x => ({ ...x, [k]: null }))}>Remove</button>`}</div></${F}>`;
  return html`<${Modal} wide title=${r.id ? 'Edit testimonial' : 'Add testimonial'} onClose=${onClose} foot=${html`<${Btn} kind="ghost" onClick=${onClose}>Cancel</${Btn}><${Btn} onClick=${save}>Save testimonial</${Btn}>`}>
    <div class="form2"><${F} l="Client name *"><input ...${bind('author')} placeholder="Mr. Rajesh Agarwal"/></${F}><${F} l="Designation"><input ...${bind('designation')} placeholder="Director / Principal / IT Head"/></${F}>
    <${F} l="Company / institution"><input ...${bind('company')} placeholder="Sangam Textiles Ltd"/></${F}><${F} l="Project done (optional)"><input ...${bind('project')} placeholder="64-camera CCTV + networking"/></${F}>
    <${F} l="Testimonial *" full><textarea rows="5" ...${bind('text')} placeholder="What the client said about IT Paradise…"></textarea></${F}>
    ${img('photo_id', 'Client photo (optional)', true)}${img('logo_id', 'Company logo (optional)')}
    <${F} l="Rating"><select value=${v.rating || 0} onChange=${(e) => setV(x => ({ ...x, rating: +e.target.value }))}><option value="5">★★★★★</option><option value="4">★★★★</option><option value="3">★★★</option><option value="0">Don't show stars</option></select></${F}>
    <${F} l="Video testimonial link (optional)"><input ...${bind('video_url')} placeholder="https://youtu.be/…"/></${F}>
    <label class="chk"><input type="checkbox" ...${bind('show', 'check')}/> Show on website</label></div><//>`;
}

// ================= Dealers =================
export function Dealers() {
  const q = useApi('/api/cms/dealers'); const [ed, setEd] = useState(null); const s = useApi('/api/cms/settings'); const [tab, setTab] = useState('pending');
  useEffect(() => { const t = setInterval(() => q.reload(), 30000); return () => clearInterval(t); }, []);
  return html`<div><div class="ph"><h1>Dealers</h1><div class="row gap"><a class="btn b-ghost" href="/dealer/login?tab=register" target="_blank"><${Ic} n="ext" s=${15}/> Dealer registration page</a><${Btn} icon="plus" onClick=${() => setEd({ status: 'approved' })}>Add dealer</${Btn}></div></div>
    <p class="muted">Dealers register on the website (Dealer Login → Register). After you <b>approve</b>, they see the <b>Dealer price</b> of each product (set in Products), add to cart and place orders — orders come straight into CRM → Orders.</p>
    ${s.data && html`<div class="card pad mt row gap"><label class="chk"><input type="checkbox" checked=${s.data.dealer_enabled !== '0'} onChange=${async (e) => { await run(() => put('/api/cms/settings', { dealer_enabled: e.target.checked ? '1' : '0' }), 'Saved'); s.reload(); }}/> Dealer login on website</label>
      <span class="muted small">Default payment terms</span><select class="sel" value=${s.data.dealer_payment_terms || '100% advance'} onChange=${async (e) => { await run(() => put('/api/cms/settings', { dealer_payment_terms: e.target.value }), 'Saved'); s.reload(); }}>${['100% advance', '50% advance', 'On delivery', '15 days credit', '30 days credit'].map(x => html`<option>${x}</option>`)}</select></div>`}
    <${Load} q=${q}>${(all) => { const cnt = (k) => all.filter(d => k === 'all' || d.status === k).length; const rows = all.filter(d => tab === 'all' || d.status === tab);
      const empty = { pending: 'No pending approvals — koi naya dealer registration pending nahi hai.', approved: 'No approved dealers yet.', blocked: 'No blocked dealers.', rejected: 'No rejected registrations.', all: 'No dealers yet. Share your registration link: ' + location.origin + '/dealer/login?tab=register' }[tab];
      return html`<div class="pills mt dl-tabs">${[['pending', 'Pending approval'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['blocked', 'Blocked'], ['all', 'All']].map(([k, l]) => html`<button class=${tab === k ? 'on' : ''} onClick=${() => setTab(k)}>${l} <b class=${'cnt' + (k === 'pending' && cnt(k) ? ' red' : '')}>${cnt(k)}</b></button>`)}<button class="ghostlink" onClick=${() => q.reload()}>↻ Refresh</button></div>
      <div class="card mt">${rows.length ? html`<table class="tbl"><thead><tr><th>Firm</th><th>Contact</th><th>City / GSTIN</th><th>Orders</th><th>Business</th><th>Terms</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map(d => html`<tr><td><b>${d.firm}</b><small>since ${dt(d.created_at)}</small></td><td>${d.name}<small>${d.phone ? '+' + d.phone : ''} · ${d.email}</small></td><td>${d.city || '—'}<small>${d.gstin || ''}</small></td><td>${d.orders}</td><td>${inr(d.business)}</td><td>${d.payment_terms}</td>
        <td><${Badge} s=${d.status === 'approved' ? 'active' : d.status === 'pending' ? 'pending_approval' : 'cancelled'}>${d.status}<//></td>
        <td class="nowrap">${d.status !== 'approved' && html`<${Btn} sm kind="green" onClick=${async () => { await run(() => put('/api/cms/dealers/' + d.id, { status: 'approved' }), 'Approved — moved to Approved list'); setTab('approved'); q.reload(); }}>Approve</${Btn}>`}
          ${d.status === 'pending' && html`<button class="btn b-ghost sm t-red" onClick=${async () => { const why = prompt('Reject ' + d.firm + '? Reason (optional):', ''); if (why === null) return; await run(() => put('/api/cms/dealers/' + d.id, { status: 'rejected', notes: why ? 'Rejected: ' + why : d.notes }), 'Rejected'); setTab('rejected'); q.reload(); }}>Reject</button>`}
          <button class="icbtn" title="Delete dealer" onClick=${async () => { if (!confirm('Delete dealer ' + d.firm + ' permanently?' + (d.orders ? ' Their ' + d.orders + ' order(s) stay in CRM.' : '') + ' This cannot be undone.')) return; await run(() => del('/api/cms/dealers/' + d.id), 'Dealer deleted'); q.reload(); }}><${Ic} n="trash" s=${15}/></button><button class="icbtn" onClick=${() => setEd(d)}><${Ic} n="edit" s=${15}/></button>${d.customer_id && html`<a class="icbtn" href=${'/crm#/customers/' + d.customer_id} title="Open in CRM"><${Ic} n="ext" s=${15}/></a>`}</td></tr>`)}</tbody></table>` : html`<${Empty}>${empty}<//>`}</div>`; }}<//>
    ${ed && html`<${DealerEdit} d=${ed} onClose=${() => setEd(null)} onDone=${() => { setEd(null); q.reload(); }}/>`}</div>`;
}
function DealerEdit({ d, onClose, onDone }) {
  const [v, bind] = useForm({ ...d, password: '' });
  const save = async () => {
    if (d.id) await run(() => put('/api/cms/dealers/' + d.id, v), 'Saved');
    else { const r = await run(() => api('/api/cms/dealers', { body: v })); await put('/api/cms/dealers/' + r.id, { status: v.status || 'approved', payment_terms: v.payment_terms }); toast('Dealer created'); }
    onDone();
  };
  return html`<${Modal} title=${d.id ? d.firm : 'Add dealer'} onClose=${onClose} foot=${html`<${Btn} onClick=${save}>Save</${Btn}>`}><div class="form2">
    <${F} l="Firm"><input ...${bind('firm')}/></${F}><${F} l="GSTIN"><input ...${bind('gstin')}/></${F}>
    ${!d.id && html`<${F} l="Contact name"><input ...${bind('name')}/></${F}><${F} l="Mobile"><input ...${bind('phone')}/></${F}><${F} l="Email (login)"><input ...${bind('email')}/></${F}><${F} l="City"><input ...${bind('city')}/></${F}>`}
    <${F} l="Status"><select ...${bind('status')}><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="blocked">Blocked</option></select></${F}>
    <${F} l="Payment terms"><select ...${bind('payment_terms')}>${['100% advance', '50% advance', 'On delivery', '15 days credit', '30 days credit'].map(x => html`<option>${x}</option>`)}</select></${F}>
    <${F} l=${d.id ? 'Reset password (leave blank to keep)' : 'Password'}><input type="text" ...${bind('password')}/></${F}><${F} l="Notes" full><input ...${bind('notes')}/></${F}></div><//>`;
}

// ================= PDF catalogue =================
export function Catalogue() {
  const c = useApi('/api/cms/categories'); const s = useApi('/api/cms/settings');
  const [cat, setCat] = useState('all'); const [price, setPrice] = useState('retail');
  return html`<div><div class="ph"><h1>PDF catalogue</h1></div>
    <div class="g2c wide-l"><div class="card pad"><h3>Export a catalogue</h3><p class="muted small">Same look as the website: cover page with logo, category introduction, product pages (photo, name, SKU, highlights, price) and a back page with address, phone, brands and a QR code to your website.</p>
      <div class="form2"><${F} l="Category"><select value=${cat} onChange=${(e) => setCat(e.target.value)}><option value="all">Complete range (all categories)</option>${(c.data || []).map(x => html`<option value=${x.slug}>${x.name}</option>`)}</select></${F}>
      <${F} l="Prices"><select value=${price} onChange=${(e) => setPrice(e.target.value)}><option value="retail">Retail price</option><option value="dealer">Dealer price</option><option value="none">No prices</option></select></${F}></div>
      <div class="row gap"><${Btn} icon="download" onClick=${() => openFile(`/api/cms/catalogue?category=${cat}&price=${price}`)}>Download PDF</${Btn}><a class="btn b-ghost" target="_blank" href=${'/catalogue/' + cat + '.pdf'}>Public link</a></div>
      <p class="muted small mt">Public link: <code>${location.origin}/catalogue/${cat}.pdf</code> — share on WhatsApp. Logged-in dealers automatically get dealer prices on this link.</p></div>
    ${s.data && html`<div class="card pad"><h3>Public catalogue prices</h3><p class="muted small">What visitors see on the “Download catalogue” buttons of the website.</p><select value=${s.data.catalogue_price_public || 'retail'} onChange=${async (e) => { await run(() => put('/api/cms/settings', { catalogue_price_public: e.target.value }), 'Saved'); s.reload(); }}><option value="retail">Show retail prices</option><option value="none">Hide prices (“Ask for best price”)</option></select>
      <p class="muted small mt">Better photos = better catalogue. Use ✨ BG on product photos for clean white backgrounds.</p></div>`}</div></div>`;
}

// ================= Website guide: what is edited where =================
const GUIDE = [
  ['Header', [['Logo, logo size, company name & tagline', 'Appearance → Logo', '#/appearance'], ['Menu items, their order & dropdowns', 'Menu & page positions', '#/menu'], ['Header style, page width, products per row', 'Appearance → Website layout', '#/appearance'], ['Phone, WhatsApp, address in top bar & footer', 'Contact, about & SEO', '#/settings'], ['Category strip under the menu', 'Categories (order = strip order)', '#/categories']]],
  ['Home page', [['Hero heading, sub text, laptop animation / image', 'Appearance → Hero section', '#/appearance'], ['Section order / show-hide', 'Appearance → Home page layout', '#/appearance'], ['Banner slider with category videos', 'Home banners', '#/banners'], ['“Shop by category” tiles', 'Categories → tile image', '#/categories'], ['Solutions by industry', 'Solutions by sector', '#/sectors'], ['Solutions by project', 'Appearance → Solutions by project', '#/appearance'], ['Best sellers', 'Products → ★ Best seller tick', '#/products'], ['Testimonials / client references', 'Testimonials', '#/testimonials']]],
  ['Products & categories', [['Category landing page (video, banner, intro, types)', 'Categories → open a category', '#/categories'], ['SKU codes (category / type)', 'Categories → Types & SKU codes', '#/categories'], ['Product name, price, dealer price, photos, specs', 'Products', '#/products'], ['Datasheet PDF download', 'Products → Datasheet', '#/products'], ['Frequently bought together', 'Products → Frequently bought together', '#/products'], ['Brand pages (/brands/…)', 'Brands', '#/brands'], ['PDF catalogue', 'PDF catalogue', '#/catalogue']]],
  ['Other pages', [['About us text & numbers', 'Contact, about & SEO', '#/settings'], ['Privacy, Terms, Warranty, AMC plans', 'Pages', '#/pages'], ['Photo gallery', 'Photo gallery', '#/gallery'], ['Dealer login & prices', 'Dealers', '#/dealers'], ['Colours & fonts', 'Appearance → Theme', '#/appearance'], ['Anything else (advanced)', 'Appearance → Custom CSS', '#/appearance']]],
];
export function Guide() {
  return html`<div><div class="ph"><h1>Website guide — what is edited where</h1><a class="btn b-pri" href="/" target="_blank">✏️ Open website in edit mode</a></div>
    <div class="card pad guide-tip"><b>Fastest way:</b> open the website while logged in here and tap <b>✏️ Edit mode</b> (bottom-left corner, visible only to you). Every section gets an orange “Edit” button that opens the exact admin page for it. Changes go live as soon as you click Save.</div>
    <div class="g2c">${GUIDE.map(([g, rows]) => html`<div class="card pad"><h3>${g}</h3>${rows.map(([what, where, link]) => html`<a class="lrow guide-row" href=${link}><div><b>${what}</b><small>${where}</small></div><${Ic} n="right" s=${16}/></a>`)}</div>`)}</div></div>`;
}

// ================= Connected websites (multiple sites → one CRM) =================
export function ConnectedSites() {
  const q = useApi('/api/sites'); const [nw, setNw] = useState(null); const [open, setOpen] = useState(null);
  const base = location.origin;
  const copy = (t) => { navigator.clipboard && navigator.clipboard.writeText(t); toast('Copied'); };
  const code = (t) => html`<div class="codeline"><code>${t}</code><button class="icbtn" onClick=${() => copy(t)}><${Ic} n="doc" s=${14}/></button></div>`;
  return html`<div><div class="row gap between"><p class="muted">Connect any other website (your second shop, a landing page, a WordPress / Wix / Shopify site) — enquiries from it land in this CRM as leads with the website name as source.</p><${Btn} icon="plus" onClick=${() => setNw({ name: '', domain: '' })}>Connect a website</${Btn}></div>
  <${Load} q=${q}>${(rows) => html`<div class="card mt">${rows.length ? html`<table class="tbl"><thead><tr><th>Website</th><th>Leads (30 days / all)</th><th>Last lead</th><th>Active</th><th></th></tr></thead><tbody>
    ${rows.map(s => html`<tr><td class="click" onClick=${() => setOpen(open === s.id ? null : s.id)}><b class="t-blue">${s.name}</b><small>${s.domain || ''}</small></td><td>${s.leads_30d} / ${s.leads}</td><td>${s.last_lead_at ? ago(s.last_lead_at) + ' ago' : '—'}</td>
      <td><label class="switch"><input type="checkbox" checked=${s.active} onChange=${async () => { await put('/api/sites/' + s.id, { active: !s.active }); q.reload(); }}/><span></span></label></td>
      <td class="nowrap"><button class="btn b-ghost sm" onClick=${() => setOpen(open === s.id ? null : s.id)}>${open === s.id ? 'Hide' : 'Setup code'}</button><button class="icbtn" onClick=${async () => { if (confirm('Disconnect ' + s.name + '? Its leads stay in CRM.')) { await del('/api/sites/' + s.id); q.reload(); } }}><${Ic} n="trash" s=${15}/></button></td></tr>
      ${open === s.id && html`<tr><td colspan="5"><div class="setup-code">
        <p><b>Option 1 — ready enquiry form</b> (paste where the form should appear):</p>${code(`<div data-itp-form data-form="Contact page"></div>\n<script src="${base}/connect/embed.js" data-key="${s.api_key}" async></script>`)}
        <p><b>Option 2 — keep your own form</b>: add <code>data-itp-capture</code> to your ${'<form>'} tag and include the script above. Field names name / phone / email / message are picked up automatically.</p>
        <p><b>Option 3 — plain HTML form</b> (no JavaScript):</p>${code(`<form action="${base}/api/connect/lead" method="post">\n  <input type="hidden" name="key" value="${s.api_key}">\n  <input name="name" placeholder="Name" required> <input name="phone" placeholder="Mobile" required>\n  <textarea name="message"></textarea> <button>Send</button>\n</form>`)}
        <p><b>Option 4 — WordPress (Contact Form 7 / WPForms / Elementor webhook), Zapier, Make</b>: POST JSON to</p>${code(`${base}/api/connect/lead`)}<p class="small muted">Header <code>X-Site-Key: ${s.api_key}</code> (or a field named <code>key</code>). Fields: name, phone, email, company, city, message.</p>
        <div class="row gap"><button class="btn b-ghost sm" onClick=${async () => { if (confirm('Create a new key? The old code stops working until you update it on the website.')) { await api('/api/sites/' + s.id + '/new-key', { body: {} }); q.reload(); } }}>New key</button><button class="btn b-ghost sm" onClick=${async () => { const r = await fetch('/api/connect/lead', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Site-Key': s.api_key }, body: JSON.stringify({ name: 'Test from ' + s.name, phone: '9000000000', message: 'Connection test', form: 'Test' }) }).then(x => x.json()); toast(r.ok ? 'Test lead created in CRM ✓' : (r.error || 'Failed'), r.ok ? 'ok' : 'err'); q.reload(); }}>Send test lead</button></div></div></td></tr>`}`)}</tbody></table>` : html`<${Empty}>No other website connected yet.<//>`}</div>`}<//>
  ${nw && html`<${Modal} title="Connect a website" onClose=${() => setNw(null)} foot=${html`<${Btn} onClick=${async () => { if (!nw.name) return toast('Website name required', 'err'); const r = await run(() => api('/api/sites', { body: nw }), 'Website connected'); setNw(null); setOpen(r.id); q.reload(); }}>Connect</${Btn}>`}>
    <div class="form2"><${F} l="Website name (shown as lead source)"><input value=${nw.name} onInput=${(e) => setNw({ ...nw, name: e.target.value })} placeholder="IT Paradise CCTV landing page"/></${F}><${F} l="Domain"><input value=${nw.domain} onInput=${(e) => setNw({ ...nw, domain: e.target.value })} placeholder="cctv.itparadise.in"/></${F}>
    <${F} l="Thank-you page after form (optional)" full><input value=${nw.thank_you_url || ''} onInput=${(e) => setNw({ ...nw, thank_you_url: e.target.value })} placeholder="https://…/thank-you"/></${F}></div><//>`}</div>`;
}

// ================= Website text — every fixed word on the website =================
export function WebsiteTexts() {
  const q = useApi('/api/cms/texts'); const [ov, setOv] = useState(null); const [qs, setQs] = useState(''); const [pg, setPg] = useState(''); const [only, setOnly] = useState(false); const [dirty, setDirty] = useState(false);
  useEffect(() => { if (q.data) setOv({ ...q.data.overrides }); }, [q.data]);
  if (!q.data || !ov) return html`<div class="spin"><span></span></div>`;
  const set = (k, v) => { setOv(o => ({ ...o, [k]: v })); setDirty(true); };
  const save = async () => { const r = await run(() => put('/api/cms/texts', { overrides: ov }), 'Saved — live on website'); setDirty(false); q.reload(); };
  const needle = qs.trim().toLowerCase(); const edited = Object.keys(ov).filter(k => ov[k] && ov[k] !== k).length;
  const groups = q.data.groups.filter(g => !pg || g.page === pg).map(g => ({ ...g, items: g.items.filter(t => (!needle || t.toLowerCase().includes(needle) || (ov[t] || '').toLowerCase().includes(needle)) && (!only || (ov[t] && ov[t] !== t))) })).filter(g => g.items.length);
  return html`<div><div class="ph"><h1>Website text</h1><div class="row gap"><a class="btn b-ghost" href="/" target="_blank"><${Ic} n="ext" s=${15}/> View website</a><${Btn} onClick=${save} disabled=${!dirty}>Save changes</${Btn}></div></div>
    <p class="muted">Every fixed heading, button, label and line on the website. Type the new wording on the right — leave it empty to keep the original. Products, categories, banners, pages and company details are edited in their own sections.</p>
    <div class="card pad txt-tools"><div class="srch grow"><${Ic} n="search" s=${16}/><input placeholder="Search the text you see on the website…" value=${qs} onInput=${(e) => setQs(e.target.value)}/></div>
      <select class="sel" value=${pg} onChange=${(e) => setPg(e.target.value)}><option value="">All pages</option>${q.data.groups.map(g => html`<option value=${g.page}>${g.page} (${g.items.length})</option>`)}</select>
      <label class="chk"><input type="checkbox" checked=${only} onChange=${(e) => setOnly(e.target.checked)}/> Only changed (${edited})</label></div>
    ${groups.map(g => html`<div class="card pad mt"><h3>${g.page}</h3><div class="txt-list">${g.items.map(t => html`<div class=${'txt-row' + (ov[t] && ov[t] !== t ? ' ch' : '')}><div class="txt-orig">${t}</div>
      ${t.length > 70 ? html`<textarea rows="2" placeholder="New text (empty = keep)" value=${ov[t] || ''} onInput=${(e) => set(t, e.target.value)}></textarea>` : html`<input placeholder="New text (empty = keep)" value=${ov[t] || ''} onInput=${(e) => set(t, e.target.value)}/>`}
      ${ov[t] ? html`<button class="icbtn" title="Back to original" onClick=${() => set(t, '')}>↺</button>` : html`<span class="icsp"></span>`}</div>`)}</div></div>`)}
    ${!groups.length && html`<div class="card pad mt"><p class="muted">No text matches “${qs}”. Product names, categories, banners and page content are edited in their own sections.</p></div>`}
    ${dirty && html`<div class="savebar sticky"><span>Unsaved changes</span><${Btn} onClick=${save}>Save changes</${Btn}></div>`}</div>`;
}
