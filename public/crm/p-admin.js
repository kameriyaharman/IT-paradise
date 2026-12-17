import { html, useState, useEffect, useRef, api, put, del, useApi, Load, Ic, Badge, Kpi, inr, dt, ago, go, toast, run, Btn, Modal, F, useForm, Search, Tabs, Empty, openFile, auth, ProductPicker } from './ui.js';
import { ConnectedSites } from './p-admin2.js';

const ARTS = ['laptop', 'desktop', 'workstation', 'monitor', 'dome', 'bullet', 'ptz', 'nvr', 'solar', 'wificam', 'fisheye', 'hdd', 'switch', 'ap', 'rack', 'cable', 'attendance', 'rfid', 'doorphone', 'ups', 'upssmall', 'printer', 'mfp', 'projector', 'panel'];
async function upload(files) { const fd = new FormData(); [...files].forEach(f => fd.append('files', f)); return (await api('/api/cms/media', { body: fd })).ids; }

// ================= Website admin =================
export function Website({ tab = 'products', id }) {
  const T = [['products', 'Products'], ['categories', 'Categories'], ['brands', 'Brands'], ['sectors', 'Solutions by sector'], ['banners', 'Home banners'], ['pages', 'Pages'], ['gallery', 'Photo gallery']];
  return html`<div><div class="ph"><h1>Website admin</h1><a class="btn b-ghost" href="/" target="_blank"><${Ic} n="ext" s=${15}/> View website</a></div>
    <${Tabs} tabs=${T} cur=${tab} onChange=${(t) => go('/website/' + t)}/>
    <div class="mt">${tab === 'products' ? (id ? html`<${ProductEdit} id=${id}/>` : html`<${ProductList}/>`) : tab === 'pages' ? html`<${Pages}/>` : html`<${Simple} t=${tab}/>`}</div></div>`;
}
export function ProductList() {
  const q = useApi('/api/cms/products'); const [s, setS] = useState(''); const [imp, setImp] = useState(false);
  return html`<div><div class="row between"><${Search} value=${s} onInput=${setS} ph="Search products"/><div class="row gap"><${Btn} kind="ghost" title="Give an ITP SKU to products that have no SKU" onClick=${async () => { if (!confirm('Generate ITP SKUs for products that have NO SKU? Existing SKUs are not touched.')) return; const r = await run(() => api('/api/cms/products/sku-generate', { body: {} })); toast(r.updated + ' SKUs generated'); q.reload(); }}>⚙ Auto SKU (blank only)</${Btn}>
      <${Btn} kind="ghost" title="One-time: renumber every product to ITP-CAT-BRAND-0001" onClick=${async () => { const t = prompt('ONE-TIME go-live step: renumber ALL products to the ITP SKU standard (ITP-CAT-BRAND-0001, serial restarts at 0001). Do this only before printing labels / sharing SKUs.\n\nType RENUMBER to continue'); if (t !== 'RENUMBER') return; const r = await run(() => api('/api/cms/products/sku-standardize', { body: { confirm: 'RENUMBER' } })); toast(r.updated + ' products renumbered'); q.reload(); }}>Apply SKU standard to all</${Btn}><a class="btn b-ghost" href="#/catalogue">PDF catalogue</a><${Btn} kind="ghost" onClick=${() => setImp(true)}>Bulk import (CSV)</${Btn}><a class="btn b-pri" href="#/products/new"><${Ic} n="plus" s=${16}/> Add product</a></div></div>
  <${Load} q=${q}>${(rows) => html`<div class="card mt"><table class="tbl"><thead><tr><th></th><th>Product</th><th>Category</th><th>Retail</th><th>Dealer</th><th>MRP</th><th>Stock</th><th>Best seller</th><th>Status</th></tr></thead><tbody>
    ${rows.filter(p => !s || p.name.toLowerCase().includes(s.toLowerCase()) || (p.sku || '').toLowerCase().includes(s.toLowerCase())).map(p => html`<tr class="click" onClick=${() => go('/products/' + p.id)}>
      <td class="thumb">${p.image_ids && p.image_ids.length ? html`<img src=${'/media/' + p.image_ids[0]}/>` : html`<span class="muted small">${p.art}</span>`}</td><td><b>${p.name}</b><small>${p.sku || ''}</small></td><td>${p.category}</td><td>${+p.price ? inr(p.price) : 'On request'}</td><td>${+p.dealer_price ? inr(p.dealer_price) : '—'}</td><td>${inr(p.mrp)}</td><td>${p.stock}</td><td>${p.best_seller ? '★' : ''}</td><td><${Badge} s=${p.published ? 'active' : 'cancelled'}>${p.published ? 'Published' : 'Hidden'}<//></td></tr>`)}</tbody></table></div>`}<//>
  ${imp && html`<${Modal} title="Bulk import products" onClose=${() => setImp(false)}><p class="muted small">CSV columns: <code>name,category_slug,price,mrp,buy_price,sku,stock,min_stock,highlights,description</code> (highlights separated by |). Existing products (same name/SKU) are updated.</p>
    <input type="file" accept=".csv,text/csv" onChange=${async (e) => { const txt = await e.target.files[0].text(); const r = await run(() => fetch('/api/cms/products/import', { method: 'POST', headers: { Authorization: 'Bearer ' + auth.token, 'Content-Type': 'text/plain' }, body: txt }).then(r => r.json())); toast(`Imported ${r.imported} products`); setImp(false); q.reload(); }}/><//>`}</div>`;
}
export function ProductEdit({ id }) {
  const [bg, setBg] = useState(null);
  const isNew = id === 'new'; const cats = useApi('/api/cms/categories'); const brands = useApi('/api/cms/brands'); const all = useApi('/api/cms/products'); const secs = useApi('/api/cms/sectors'); const sett = useApi('/api/cms/settings'); const skuMeta = useApi('/api/cms/sku-meta'); const [skuPrev, setSkuPrev] = useState('');
  const [v, bind, setV] = useForm({ published: true, serial_tracked: true, gst_rate: 18, warranty_months: 12, art: 'dome', specs: [], faq: [], highlights: [], image_ids: [], related: [], maps: [] });
  useEffect(() => { if (!isNew) api('/api/cms/products/' + id).then(p => setV({ ...p, highlights: (p.highlights || []).join('\n') })); }, [id]);
  useEffect(() => { if (v.sku) return; const t = setTimeout(() => api('/api/cms/products/sku-preview', { body: { category_id: v.category_id, subtype: v.subtype, brand_id: v.brand_id, sku_cat: v.sku_cat } }).then(r => setSkuPrev(r.sku)).catch(() => { }), 250); return () => clearTimeout(t); }, [v.category_id, v.subtype, v.brand_id, v.sku_cat, v.sku]);
  const save = async () => { const body = { ...v, highlights: String(v.highlights || '').split('\n') }; const p = await run(() => isNew ? api('/api/cms/products', { body }) : put('/api/cms/products/' + id, body), 'Product saved'); if (isNew) go('/products/' + p.id); };
  const setSpec = (i, k, val) => setV(s => ({ ...s, specs: s.specs.map((x, j) => j === i ? { ...x, [k]: val } : x) }));
  const setFaq = (i, k, val) => setV(s => ({ ...s, faq: s.faq.map((x, j) => j === i ? { ...x, [k]: val } : x) }));
  return html`<div class="g2c wide-l"><div class="col-stack">
    <div class="card pad"><h3>Basic details</h3><div class="form2">
      <${F} l="Product name" full><input ...${bind('name')}/></${F}><${F} l="URL slug"><input ...${bind('slug')} placeholder="auto from name"/></${F}>
      <${F} l="SKU (blank = auto ITP-CAT-BRAND-0001)"><div class="row gap"><input class="grow" ...${bind('sku')} placeholder=${skuPrev ? 'auto: ' + skuPrev : 'auto on save'} onInput=${(e) => setV(x => ({ ...x, sku: e.target.value.toUpperCase() }))}/><button class="btn b-ghost sm" type="button" title="Fill next SKU" onClick=${async () => { const r = await run(() => api('/api/cms/products/sku-preview', { body: { category_id: v.category_id, subtype: v.subtype, brand_id: v.brand_id, sku_cat: v.sku_cat } })); setV(x => ({ ...x, sku: r.sku })); }}>⚙ Auto</button></div></${F}>
      <${F} l="Model no."><input ...${bind('model')}/></${F}><${F} l="Category"><select ...${bind('category_id')}><option value="">—</option>${(cats.data || []).map(c => html`<option value=${c.id}>${c.name}</option>`)}</select></${F}>
      <${F} l="Type / sub-category"><select ...${bind('subtype')}><option value="">—</option>${((cats.data || []).find(c => c.id === +v.category_id) || { subtypes: '' }).subtypes.split(',').filter(Boolean).map(t => html`<option>${t}</option>`)}</select></${F}>
      <${F} l="Brand"><select ...${bind('brand_id')}><option value="">—</option>${(brands.data || []).map(c => html`<option value=${c.id}>${c.name}</option>`)}</select></${F}>
      <${F} l="SKU category code"><select value=${v.sku_cat || ''} onChange=${(e) => setV(x => ({ ...x, sku_cat: e.target.value || null }))}><option value="">Auto (from type)</option>${(skuMeta.data ? skuMeta.data.categories : []).map(([n, c]) => html`<option value=${c}>${c} — ${n}</option>`)}</select></${F}><${F} l="Unit (Nos, Mtr, Box…)"><input ...${bind('unit')} placeholder="Nos"/></${F}></div>
      <p class="muted small">SKU standard: <b>ITP</b>-<b>category code</b>-<b>brand code</b>-<b>4-digit serial</b> (one running serial for all products). Generated automatically when the SKU box is blank; once given it never changes when you edit the product. You can type your own SKU — duplicates are blocked. ${!v.sku && skuPrev ? html`Next: <code>${skuPrev}</code>` : ''}</p></div>
    <div class="card pad"><h3>Pricing & stock</h3><div class="form2 f4">
      <${F} l="Retail price ₹ (excl. GST, 0 = on request)"><input type="number" ...${bind('price')}/></${F}><${F} l="Dealer price ₹ (registered dealers)"><input type="number" ...${bind('dealer_price')}/></${F}><${F} l="MRP ₹"><input type="number" ...${bind('mrp')}/></${F}><${F} l="Buy price ₹"><input type="number" ...${bind('buy_price')}/></${F}><${F} l="GST %"><input type="number" ...${bind('gst_rate')}/></${F}>
      <${F} l="HSN"><input ...${bind('hsn')}/></${F}><${F} l="Warranty (months)"><input type="number" ...${bind('warranty_months')}/></${F}><${F} l="Minimum stock"><input type="number" ...${bind('min_stock')}/></${F}>${isNew && html`<${F} l="Opening stock"><input type="number" ...${bind('stock')}/></${F}>`}</div>
      <div class="row gap"><label class="chk"><input type="checkbox" ...${bind('published', 'check')}/> Published on website</label><label class="chk"><input type="checkbox" ...${bind('best_seller', 'check')}/> Best seller</label><label class="chk"><input type="checkbox" ...${bind('serial_tracked', 'check')}/> Track serial numbers</label></div></div>
    <div class="card pad"><h3>Highlights, description & specifications</h3><div class="form2"><${F} l="Highlights (one per line)" full><textarea rows="4" ...${bind('highlights')}></textarea></${F}><${F} l="Description" full><textarea rows="4" ...${bind('description')}></textarea></${F}></div>
      <h4>Specifications</h4>${(v.specs || []).map((s, i) => html`<div class="row gap"><input value=${s.k} placeholder="Label" onInput=${(e) => setSpec(i, 'k', e.target.value)}/><input class="grow" value=${s.v} placeholder="Value" onInput=${(e) => setSpec(i, 'v', e.target.value)}/><button class="icbtn" onClick=${() => setV(x => ({ ...x, specs: x.specs.filter((_, j) => j !== i) }))}><${Ic} n="x" s=${14}/></button></div>`)}
      <${Btn} sm kind="ghost" icon="plus" onClick=${() => setV(x => ({ ...x, specs: [...(x.specs || []), { k: '', v: '' }] }))}>Add spec</${Btn}>
      <h4>FAQ</h4>${(v.faq || []).map((s, i) => html`<div class="row gap"><input value=${s.q} placeholder="Question" onInput=${(e) => setFaq(i, 'q', e.target.value)}/><input class="grow" value=${s.a} placeholder="Answer" onInput=${(e) => setFaq(i, 'a', e.target.value)}/><button class="icbtn" onClick=${() => setV(x => ({ ...x, faq: x.faq.filter((_, j) => j !== i) }))}><${Ic} n="x" s=${14}/></button></div>`)}
      <${Btn} sm kind="ghost" icon="plus" onClick=${() => setV(x => ({ ...x, faq: [...(x.faq || []), { q: '', a: '' }] }))}>Add FAQ</${Btn}></div></div>
  <div class="col-stack">
    <div class="card pad"><h3>Images</h3><div class="pgrid big">${(v.image_ids || []).map((i, ix) => html`<div class="pimgw"><img src=${'/media/' + i}/><button class="icbtn" title="Remove image" onClick=${() => setV(x => ({ ...x, image_ids: x.image_ids.filter(y => y !== i) }))}><${Ic} n="x" s=${12}/></button>
        <button class="bgbtn" title="Remove background" onClick=${() => setBg({ id: i, ix })}>✨ BG</button>${ix > 0 && html`<button class="mainbtn" title="Make main photo" onClick=${() => setV(x => ({ ...x, image_ids: [i, ...x.image_ids.filter(y => y !== i)] }))}>★</button>`}</div>`)}
      <label class="padd"><${Ic} n="plus"/><input type="file" accept="image/*" multiple onChange=${async (e) => { const ids = await run(() => upload(e.target.files)); setV(x => ({ ...x, image_ids: [...(x.image_ids || []), ...ids] })); }}/></label></div>
      <p class="muted small">✨ BG = automatic background remove · ★ = make main photo</p>
      <p class="muted small">First image is the main photo. Without photos, the built-in illustration is used:</p><select ...${bind('art')}>${ARTS.map(a => html`<option>${a}</option>`)}</select></div>
    <div class="card pad"><h3>Datasheet (PDF)</h3>${v.datasheet_id ? html`<div class="row gap"><a class="btn b-ghost sm" href=${'/media/' + v.datasheet_id} target="_blank"><${Ic} n="doc" s=${14}/> View datasheet</a><button class="btn b-ghost sm" onClick=${() => setV(x => ({ ...x, datasheet_id: null }))}>Remove</button></div>` : html`<p class="muted small">Upload the product datasheet / brochure — customers download it from the product page (Downloads tab).</p>`}
      <label class="btn b-ghost sm mt filebtn"><${Ic} n="plus" s=${14}/> ${v.datasheet_id ? 'Replace' : 'Upload'} PDF<input type="file" accept="application/pdf,.pdf" hidden onChange=${async (e) => { const [d] = await run(() => upload(e.target.files)); setV(x => ({ ...x, datasheet_id: d })); toast('Datasheet attached — click Save product'); }}/></label></div>
    <div class="card pad"><h3>Third-party links</h3><p class="muted small">Amazon / Flipkart / brand page / spec sheet links. Untick “Show” to keep a link only for your team (not on website).</p>
      ${(v.links || []).map((l, i) => html`<div class="menu-row"><label class="switch" title="Show on website"><input type="checkbox" checked=${l.show !== false} onChange=${(e) => setV(x => ({ ...x, links: x.links.map((y, j) => j === i ? { ...y, show: e.target.checked } : y) }))}/><span></span></label>
        <input class="w" value=${l.label || ''} placeholder="Amazon" onInput=${(e) => setV(x => ({ ...x, links: x.links.map((y, j) => j === i ? { ...y, label: e.target.value } : y) }))}/><input class="grow" value=${l.url || ''} placeholder="https://…" onInput=${(e) => setV(x => ({ ...x, links: x.links.map((y, j) => j === i ? { ...y, url: e.target.value } : y) }))}/>
        <a class="icbtn" href=${l.url} target="_blank" title="Open"><${Ic} n="ext" s=${14}/></a><button class="icbtn" onClick=${() => setV(x => ({ ...x, links: x.links.filter((_, j) => j !== i) }))}><${Ic} n="x" s=${14}/></button></div>`)}
      <button class="btn b-ghost sm" onClick=${() => setV(x => ({ ...x, links: [...(x.links || []), { label: '', url: '', show: true }] }))}><${Ic} n="plus" s=${14}/> Add link</button></div>
    <div class="card pad"><h3>Also show this product in</h3><p class="muted small">Main category is set above. Tick more places — the product then also appears on those category / solution / project pages.</p>
      ${(() => { const has = (k, r) => (v.maps || []).some(m => m.kind === k && String(m.ref) === String(r)); const tog = (k, r) => setV(x => ({ ...x, maps: has(k, r) ? x.maps.filter(m => !(m.kind === k && String(m.ref) === String(r))) : [...(x.maps || []), { kind: k, ref: String(r) }] }));
        const projs = (() => { try { return JSON.parse((sett.data || {}).project_solutions || '[]'); } catch (e) { return []; } })(); const ps = (pj) => String(pj.slug || pj.t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const chip = (k, r, label, dis) => html`<button type="button" class=${'mchip' + (has(k, r) || dis ? ' on' : '')} disabled=${dis} onClick=${() => tog(k, r)}>${has(k, r) || dis ? '✓ ' : '+ '}${label}${dis ? ' (main)' : ''}</button>`;
        return html`<div class="maps"><small class="muted">Categories</small><div class="mchips">${(cats.data || []).map(c => chip('category', c.id, c.name, +v.category_id === c.id))}</div>
          <small class="muted">Solutions (industries)</small><div class="mchips">${(secs.data || []).map(x => chip('sector', x.id, x.name))}</div>
          <small class="muted">Projects</small><div class="mchips">${projs.length ? projs.map(pj => chip('project', ps(pj), pj.t)) : html`<span class="muted small">No projects — add in Appearance › Solutions by project</span>`}</div></div>`; })()}</div>
    <div class="card pad"><h3>SEO</h3><${F} l="Meta title"><input ...${bind('meta_title')}/></${F}><${F} l="Meta description"><textarea rows="3" ...${bind('meta_desc')}></textarea></${F}></div>
    <div class="card pad"><h3>Frequently bought together</h3><p class="muted small">Shown on the product page with “Add to quote”. Drag order with ↑ ↓.</p>
      ${(v.related || []).map((rid, ix) => { const rp = (all.data || []).find(p => p.id === rid); return html`<div class="fbt-item"><span class="fbt-n">${ix + 1}</span><div class="grow"><b>${rp ? rp.name : '#' + rid}</b><small class="muted">${rp ? (+rp.price ? inr(rp.price) : 'On request') : ''}</small></div>
        <button class="icbtn" disabled=${ix === 0} onClick=${() => setV(x => { const r = [...x.related]; [r[ix - 1], r[ix]] = [r[ix], r[ix - 1]]; return { ...x, related: r }; })}>↑</button>
        <button class="icbtn" disabled=${ix === v.related.length - 1} onClick=${() => setV(x => { const r = [...x.related]; [r[ix + 1], r[ix]] = [r[ix], r[ix + 1]]; return { ...x, related: r }; })}>↓</button>
        <button class="icbtn" onClick=${() => setV(x => ({ ...x, related: x.related.filter(y => y !== rid) }))}><${Ic} n="x" s=${14}/></button></div>`; })}
      ${!(v.related || []).length && html`<p class="muted small">None selected — similar best sellers are shown automatically.</p>`}
      <${ProductPicker} ph="Search & add product…" onPick=${(p) => !p.custom && p.id !== +id && setV(x => ({ ...x, related: [...new Set([...(x.related || []), p.id])] }))}/></div>
    <div class="row gap"><${Btn} onClick=${save}>Save product</${Btn}>${!isNew && html`<a class="btn b-ghost" target="_blank" href=${'/product/' + v.slug}>View</a><${Btn} kind="ghost" icon="trash" onClick=${async () => { if (confirm('Delete product? (If used in orders it will be hidden instead.)')) { await run(() => del('/api/cms/products/' + id), 'Done'); go('/products'); } }}>Delete</${Btn}>`}</div>
  </div>${bg && html`<${BgRemove} mediaId=${bg.id} onClose=${() => setBg(null)} onDone=${(nid) => { setV(x => ({ ...x, image_ids: x.image_ids.map(y => y === bg.id ? nid : y) })); setBg(null); }}/>`}</div>`;
}
const SIMPLE = {
  categories: [['name', 'Name'], ['slug', 'URL slug'], ['blurb', 'Short description'], ['subtypes', 'Types (comma separated)'], ['sort', 'Order']],
  brands: [['name', 'Brand name'], ['code', 'SKU brand code (e.g. HIK, DEL; blank = auto)'], ['slug', 'URL slug (/brands/…)'], ['logo_id', 'Logo', 'img'], ['about', 'About (shown on brand page)', 'area'], ['sort', 'Order']],
  sectors: [['name', 'Sector'], ['slug', 'URL slug'], ['icon', 'Icon (home/building/cap/factory/plus/store)'], ['headline', 'Headline'], ['intro', 'Intro', 'area'], ['packages', 'Packages', 'pkgs'], ['sort', 'Order']],
  banners: [['title', 'Title'], ['subtitle', 'Subtitle'], ['category_id', 'Category (click opens this category page)', 'cat'], ['video_id', 'Banner video (MP4, max 50 MB)', 'video'], ['video_url', 'Or video link (YouTube / MP4 URL)', 'url'], ['image_id', 'Image (or video poster)', 'img'], ['mobile_image_id', 'Mobile image (optional)', 'img'], ['button', 'Button text'], ['link', 'Custom link (optional)'], ['active', 'Active', 'check'], ['sort', 'Order']],
  gallery: [['image_id', 'Photo', 'img'], ['caption', 'Caption'], ['sort', 'Order']],
};
export function Simple({ t }) {
  const q = useApi('/api/cms/' + t, [t]); const [ed, setEd] = useState(null); const cols = SIMPLE[t]; const cats = useApi(t === 'banners' ? '/api/cms/categories' : null);
  return html`<div><div class="row between"><span class="muted">Changes appear on the website instantly.</span><${Btn} icon="plus" onClick=${() => setEd({ active: true, packages: [] })}>Add</${Btn}></div>
  <${Load} q=${q}>${(rows) => html`<div class="card mt"><table class="tbl"><thead><tr>${cols.filter(c => c[2] !== 'pkgs' && c[2] !== 'area').map(c => html`<th>${c[1]}</th>`)}<th></th></tr></thead><tbody>
    ${rows.map(r => html`<tr>${cols.filter(c => c[2] !== 'pkgs' && c[2] !== 'area').map(([k, , ty]) => html`<td>${ty === 'img' ? (r[k] ? html`<img class="thumbimg" src=${'/media/' + r[k]}/>` : '—') : ty === 'video' ? (r[k] ? '🎬 video' : '—') : ty === 'cat' ? ((cats.data || []).find(c => c.id === r[k]) || {}).name || '—' : ty === 'check' ? (r[k] ? '✓' : '') : String(r[k] == null ? '' : r[k]).slice(0, 60)}</td>`)}
      <td class="nowrap"><button class="icbtn" onClick=${() => setEd(r)}><${Ic} n="edit" s=${15}/></button><button class="icbtn" onClick=${async () => { if (confirm('Delete?')) { await run(() => del(`/api/cms/${t}/${r.id}`)); q.reload(); } }}><${Ic} n="trash" s=${15}/></button></td></tr>`)}</tbody></table></div>`}<//>
  ${ed && html`<${SimpleEdit} t=${t} cols=${cols} r=${ed} onClose=${() => setEd(null)} onDone=${() => { setEd(null); q.reload(); }}/>`}</div>`;
}
// Which products show on a category / solution sector / project page — add or remove right here
export function ProductMapPanel({ kind, ref, title }) {
  const q = useApi(`/api/cms/maps?kind=${kind}&ref=${encodeURIComponent(ref)}`, [kind, ref]);
  const add = async (p) => { if (!p || p.custom) return; await run(() => api('/api/cms/maps', { body: { kind, ref, product_ids: [p.id] } }), 'Product added'); q.reload(); };
  const rm = async (p) => { await run(() => api('/api/cms/maps/remove', { body: { kind, ref, product_id: p.id } }), 'Removed'); q.reload(); };
  const mk = async (p) => { if (!confirm('Make this the MAIN category of ' + p.name + '? (old main category stays as an extra)')) return; await run(() => api('/api/cms/maps/move', { body: { ref, product_id: p.id } }), 'Main category changed'); q.reload(); };
  const row = (p, main) => html`<div class="pm-row">${(p.image_ids || [])[0] ? html`<img src=${'/media/' + p.image_ids[0] + '?w=80'}/>` : html`<span class="pm-noimg"></span>`}<div class="grow"><b>${p.name}</b><small>${p.sku || ''} · ₹${Number(p.price || 0).toLocaleString('en-IN')}${p.published ? '' : ' · hidden'}</small></div>
    ${main ? html`<span class="badge t-blue">main category</span>` : html`${kind === 'category' && html`<button class="btn b-ghost sm" onClick=${() => mk(p)}>Make main</button>`}<button class="icbtn" title="Remove from here" onClick=${() => rm(p)}><${Ic} n="x" s=${14}/></button>`}</div>`;
  return html`<div class="pmap"><div class="row between"><b>${title || 'Products shown here'}</b><a class="btn b-ghost sm" href="#/products/new">+ New product</a></div>
    <${ProductPicker} ph="Search product to add here…" onPick=${add}/>
    <${Load} q=${q}>${(d) => html`<div class="pm-list">${d.main.map(p => row(p, true))}${d.extra.map(p => row(p, false))}${!d.main.length && !d.extra.length && html`<p class="muted small">No products yet — search above to add.</p>`}</div>
      <small class="muted">${d.main.length + d.extra.length} product(s)${kind === 'category' ? ' · “main category” products are set in each product’s Category field' : ''}</small>`}<//></div>`;
}
function SimpleEdit({ t, cols, r, onClose, onDone }) {
  const [v, bind, setV] = useForm({ ...r, packages: r.packages || [] }); const cats = useApi(t === 'banners' ? '/api/cms/categories' : null);
  return html`<${Modal} wide=${t === 'sectors' || t === 'banners' || t === 'categories'} title=${(r.id ? 'Edit ' : 'Add ') + t.replace(/s$/, '')} onClose=${onClose} foot=${html`<${Btn} onClick=${async () => { await run(() => r.id ? put(`/api/cms/${t}/${r.id}`, v) : api(`/api/cms/${t}`, { body: v }), 'Saved'); onDone(); }}>Save</${Btn}>`}>
    <div class="form2">${cols.map(([k, l, ty]) => ty === 'img' ? html`<${F} l=${l}><div class="row gap">${v[k] && html`<img class="thumbimg" src=${'/media/' + v[k]}/>`}<input type="file" accept="image/*" onChange=${async (e) => { const [id] = await run(() => upload(e.target.files)); setV(s => ({ ...s, [k]: id })); }}/></div></${F}>`
      : ty === 'video' ? html`<${F} l=${l} full><div class="row gap">${v[k] ? html`<video class="thumbvid" src=${'/media/' + v[k]} muted controls></video><button class="btn b-ghost sm" onClick=${() => setV(s => ({ ...s, [k]: null }))}>Remove</button>` : ''}<input type="file" accept="video/mp4,video/webm,video/*" onChange=${async (e) => { const f = e.target.files[0]; if (f && f.size > 50 * 1024 * 1024) return toast('Video is larger than 50 MB — compress it or use a YouTube link', 'err'); toast('Uploading video…', 'warn'); const [id] = await run(() => upload(e.target.files)); setV(s => ({ ...s, [k]: id })); toast('Video uploaded'); }}/></div><small class="muted">Tip: 10–20 sec, 1920×640, under 15 MB loads fastest. Plays muted on loop.</small></${F}>`
      : ty === 'cat' ? html`<${F} l=${l}><select value=${v[k] || ''} onChange=${(e) => { const c = (cats.data || []).find(x => x.id === +e.target.value); setV(s => ({ ...s, [k]: e.target.value ? +e.target.value : null, title: s.title || (c && c.name), subtitle: s.subtitle || (c && c.blurb) })); }}><option value="">— none —</option>${(cats.data || []).map(c => html`<option value=${c.id}>${c.name}</option>`)}</select></${F}>`
      : ty === 'url' ? html`<${F} l=${l} full><input ...${bind(k)} placeholder="https://youtu.be/…  or  https://…/video.mp4"/></${F}>`
      : ty === 'check' ? html`<label class="chk"><input type="checkbox" ...${bind(k, 'check')}/> ${l}</label>`
      : ty === 'area' ? html`<${F} l=${l} full><textarea rows="3" ...${bind(k)}></textarea></${F}>`
      : ty === 'pkgs' ? html`<div class="full"><b>${l}</b>${v.packages.map((p, i) => html`<div class="row gap"><input value=${p.t} placeholder="Title" onInput=${(e) => setV(s => ({ ...s, packages: s.packages.map((x, j) => j === i ? { ...x, t: e.target.value } : x) }))}/><input class="grow" value=${p.d} placeholder="Description" onInput=${(e) => setV(s => ({ ...s, packages: s.packages.map((x, j) => j === i ? { ...x, d: e.target.value } : x) }))}/><select value=${p.art} onChange=${(e) => setV(s => ({ ...s, packages: s.packages.map((x, j) => j === i ? { ...x, art: e.target.value } : x) }))}>${ARTS.map(a => html`<option>${a}</option>`)}</select><button class="icbtn" onClick=${() => setV(s => ({ ...s, packages: s.packages.filter((_, j) => j !== i) }))}><${Ic} n="x" s=${14}/></button></div>`)}<${Btn} sm kind="ghost" icon="plus" onClick=${() => setV(s => ({ ...s, packages: [...s.packages, { t: '', d: '', art: 'dome' }] }))}>Add package</${Btn}></div>`
      : html`<${F} l=${l}><input ...${bind(k)}/></${F}>`)}</div>
    ${(t === 'categories' || t === 'sectors') && (r.id ? html`<${ProductMapPanel} kind=${t === 'categories' ? 'category' : 'sector'} ref=${r.id} title=${t === 'categories' ? 'Products in this category' : 'Products recommended for this solution'}/>` : html`<p class="muted small mt">Save first — then you can map products here.</p>`)}<//>`;
}
export function Pages() {
  const q = useApi('/api/cms/pages'); const [ed, setEd] = useState(null);
  return html`<div><div class="row between"><span class="muted">About-us text, stats and contact details are in Settings → Company.</span><${Btn} icon="plus" onClick=${() => setEd({ slug: '' })}>New page</${Btn}></div>
  <${Load} q=${q}>${(rows) => html`<div class="card mt"><table class="tbl"><thead><tr><th>Page</th><th>URL</th><th>Updated</th><th></th></tr></thead><tbody>${rows.map(p => html`<tr><td><b>${p.title}</b></td><td><a href=${'/page/' + p.slug} target="_blank">/page/${p.slug}</a></td><td>${dt(p.updated_at)}</td><td><button class="icbtn" onClick=${() => setEd(p)}><${Ic} n="edit" s=${15}/></button></td></tr>`)}</tbody></table></div>`}<//>
  ${ed && html`<${PageEdit} p=${ed} onClose=${() => setEd(null)} onDone=${() => { setEd(null); q.reload(); }}/>`}</div>`;
}
function PageEdit({ p, onClose, onDone }) {
  const [v, bind] = useForm(p);
  return html`<${Modal} wide title="Edit page" onClose=${onClose} foot=${html`<${Btn} onClick=${async () => { if (!v.slug) return toast('Slug required', 'err'); await run(() => put('/api/cms/pages/' + v.slug, v), 'Saved'); onDone(); }}>Save</${Btn}>`}>
  <div class="form2"><${F} l="URL slug"><input ...${bind('slug')} disabled=${!!p.slug}/></${F}><${F} l="Title"><input ...${bind('title')}/></${F}><${F} l="Content (blank line = new paragraph)" full><textarea rows="12" ...${bind('body')}></textarea></${F}>
  <${F} l="Meta title"><input ...${bind('meta_title')}/></${F}><${F} l="Meta description"><input ...${bind('meta_desc')}/></${F}></div><//>`;
}

// ================= Settings & integrations =================
export function Settings({ user }) {
  const q = useApi('/api/cms/settings'); const [tab, setTab] = useState('sales');
  return html`<div><div class="ph"><h1>Settings & integrations</h1><a class="btn b-ghost" href="/admin#/settings"><${Ic} n="globe" s=${15}/> Website & company details → Admin</a></div>
  <${Tabs} tabs=${[['sales', 'Sales rules'], ['whatsapp', 'WhatsApp API'], ['channels', 'Lead channels'], ['email', 'Email'], ['ai', 'AI (Ask AI & insights)'], ['payments', 'Payments & invoices'], ['websites', 'Connected websites'], ['tally', 'Tally'], ['data', 'Backup & data'], ['account', 'My account']]} cur=${tab} onChange=${setTab}/>
  <${Load} q=${q}>${(s) => html`<div class="mt">${tab === 'tally' ? html`<${TallySettings} s=${s} reload=${q.reload}/>` : tab === 'websites' ? html`<${ConnectedSites}/>` : html`<${SettingsForm} key=${tab} tab=${tab} s=${s} reload=${q.reload}/>`}</div>`}<//></div>`;
}
function SettingsForm({ tab, s, reload }) {
  const [v, bind] = useForm(s); const base = s.public_url || location.origin; const key = s.webhook_key;
  const save = async () => { await run(() => put('/api/cms/settings', v), 'Settings saved'); reload(); };
  const fld = (k, l, ph, type) => html`<${F} l=${l}><input type=${type || 'text'} ...${bind(k)} placeholder=${ph || ''}/></${F}>`;
  const url = (u) => html`<div class="codeline"><code>${u}</code><button class="icbtn" onClick=${() => { navigator.clipboard && navigator.clipboard.writeText(u); toast('Copied'); }}><${Ic} n="copy" s=${14}/></button></div>`;
  const SaveBtn = html`<div class="mt"><${Btn} onClick=${save}>Save</${Btn}></div>`;
  if (tab === 'company') return html`<div class="card pad"><div class="form2">${fld('company_name', 'Company name')}${fld('tagline', 'Tagline')}${fld('phone_sales', 'Sales phone', '+91 98XXX XXXXX')}${fld('phone_whatsapp', 'WhatsApp number', '+91 98XXX XXXXX')}${fld('phone_service', 'Service desk phone')}${fld('email', 'Email')}
    ${fld('address', 'Showroom address')}${fld('city', 'City line', 'Bhilwara, Rajasthan')}${fld('timings', 'Timings')}${fld('map_query', 'Google Maps search text')}${fld('gstin', 'GSTIN (on invoices)')}${fld('google_review_url', 'Google review link')}
    ${fld('stat_years', 'Stat: since')}${fld('stat_products', 'Stat: products')}${fld('stat_installs', 'Stat: installations')}${fld('stat_sectors', 'Stat: sectors')}
    <${F} l="About us text" full><textarea rows="6" ...${bind('about_text')}></textarea></${F}>${fld('ga_id', 'Google Analytics ID', 'G-XXXXXXX')}${fld('gsc_verification', 'Search Console verification code')}</div>
    <p class="muted small">Sitemap for Search Console: ${base}/sitemap.xml</p>${SaveBtn}</div>`;
  if (tab === 'sales') return html`<div class="card pad"><div class="form2">${fld('max_discount_pct', 'Max discount % without approval', '', 'number')}${fld('min_margin_pct', 'Min margin % without approval', '', 'number')}
    <${F} l="WhatsApp chatbot for new chats"><select ...${bind('wa_bot_enabled')}><option value="1">On</option><option value="0">Off (create lead directly)</option></select></${F}>
    <${F} l="Customer OTP required to close jobs"><select ...${bind('require_otp')}><option value="1">Yes (OTP or signature)</option><option value="0">No</option></select></${F}>
    <${F} l="Staff alerts on WhatsApp"><select ...${bind('staff_wa_alerts')}><option value="0">In-app only</option><option value="1">In-app + WhatsApp</option></select></${F}>
    <${F} l="Inbox quick replies (JSON list)" full><input ...${bind('quick_replies')}/></${F}>
    <${F} l="Default quotation terms & conditions (one per line — editable per quotation)" full><textarea rows="8" ...${bind('quote_terms')}></textarea></${F}>
    <${F} l="Default delivery terms" full><input ...${bind('delivery_terms')}/></${F}>
    <${F} l="Walk-in repair job-sheet terms" full><textarea rows="3" ...${bind('carry_in_terms')}></textarea></${F}>
    <${F} l="Staff live location tracking"><select ...${bind('location_tracking')}><option value="1">On (while checked in & app open)</option><option value="0">Off</option></select></${F}>
    <${F} l="Location update every (minutes)"><input type="number" min="1" ...${bind('location_interval_min')}/></${F}></div>${SaveBtn}</div>`;
  if (tab === 'whatsapp') return html`<div class="card pad"><div class="note"><b>Official WhatsApp Business Cloud API (Meta)</b> — real two-way integration, not redirect. Needs: Meta Business account (verified), a phone number registered on WhatsApp Cloud API, a permanent System User token. Meta charges per conversation (marketing / utility / authentication) as per Meta’s India rate card; service conversations (customer-initiated) are free within 24 h. Messages outside 24 h need approved templates (set names below).</div>
    <div class="form2">${fld('wa_phone_id', 'Phone number ID')}${fld('wa_token', 'Permanent access token', '', 'password')}${fld('meta_app_secret', 'App secret (webhook signature)', '', 'password')}${fld('meta_verify_token', 'Webhook verify token')}
    ${fld('wa_tpl_quote', 'Template: quotation (4 params)')}${fld('wa_tpl_payment', 'Template: payment reminder (4 params)')}${fld('wa_tpl_amc', 'Template: AMC reminder (3 params)')}${fld('wa_tpl_nudge', 'Template: follow-up nudge (1 param)')}${fld('wa_tpl_otp', 'Template: OTP (1 param)')}</div>
    <h4>Webhook URL (Meta App → WhatsApp → Configuration)</h4>${url(base + '/webhooks/whatsapp')}<p class="small muted">Subscribe to: messages</p>${SaveBtn}
    <h4 class="mt">Test</h4><${TestWa}/></div>`;
  if (tab === 'channels') return html`<div class="card pad"><p class="muted">Every channel posts into the same CRM lead inbox with source tracking, duplicate detection and auto-assignment. Webhook key: <code>${key}</code></p>
    <h4>Facebook & Instagram — Lead Ads + Messenger/IG DMs (Meta Graph API)</h4><div class="form2">${fld('meta_page_token', 'Page access token (leads_retrieval, pages_messaging, instagram_manage_messages)', '', 'password')}</div>${url(base + '/webhooks/meta')}<p class="small muted">Subscribe the Page to <b>leadgen</b> and <b>messages</b>; Instagram to <b>messages</b>. Requires Meta app review for these permissions.</p>
    <h4>IndiaMART — CRM Integration API (pull every 10 min) + Push API</h4><div class="form2">${fld('indiamart_key', 'IndiaMART CRM key (Lead Manager → Import/Export → CRM integration)', '', 'password')}</div>${url(base + '/webhooks/indiamart?key=' + key)}<p class="small muted">Push URL above can be given to IndiaMART for real-time; pull API works with key only. Available on IndiaMART paid seller plans.</p>
    <h4>Google Ads lead forms</h4>${url(base + '/webhooks/google-ads')}<p class="small muted">In Google Ads → Lead form → Webhook: use URL above and key <code>${key}</code>.</p>
    <h4>Google Business Profile / LinkedIn Lead Gen / Justdial / any form</h4>${url(base + '/webhooks/lead?key=' + key)}<p class="small muted">LinkedIn Lead Gen Forms API needs LinkedIn Marketing Developer Platform approval; until then connect via Zapier / Make (LinkedIn Lead Gen trigger → POST JSON {name, phone, email, company, need, source:"linkedin"}). Google Business Profile messages/calls are not exposed by Google’s API — route GBP calls via an IVR number (below).</p>
    <h4>Phone calls / missed calls (Exotel, Knowlarity, MyOperator, Tata Tele IVR)</h4>${url(base + '/webhooks/call?key=' + key)}<p class="small muted">Set as “passthru / call-end webhook” in your IVR provider. Paid IVR number required (~₹500–₹1,500/month).</p>
    <h4>Website</h4><p class="small muted">All website forms (enquiry, quote, quick enquiry, sector assessment, contact, service request) are captured automatically.</p>${SaveBtn}</div>`;
  if (tab === 'ai') return html`<div class="g2c"><div class="card pad"><h3>AI provider</h3>
    <p class="muted small">Used by the website “Ask AI” chat and CRM › AI insights. Charges are billed by the provider to your own account (pay per use; a few hundred rupees a month for a business this size).</p>
    <${F} l="Provider"><select ...${bind('ai_provider')}><option value="anthropic">Claude (Anthropic) — recommended</option><option value="openai">OpenAI (ChatGPT)</option><option value="gemini">Google Gemini</option></select></${F}>
    <div class="form2">${fld('ai_api_key', 'API key', (v.ai_provider || 'anthropic') === 'anthropic' ? 'sk-ant-…  (console.anthropic.com › API keys)' : v.ai_provider === 'openai' ? 'sk-…  (platform.openai.com › API keys)' : 'AIza…  (aistudio.google.com › Get API key)', 'password')}${fld('ai_model', 'Model (blank = default)', (v.ai_provider || 'anthropic') === 'anthropic' ? 'claude-haiku-5-5' : v.ai_provider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.0-flash')}</div>
    <div class="row gap mt"><button class="btn b-ghost" onClick=${async () => { const r = await run(() => api('ai/test', { body: {} })); toast(r.ok ? 'AI connected ✓ ' + (r.reply || '') : 'AI error: ' + r.error, r.ok ? 'ok' : 'err'); }}>Test connection</button><span class="muted small">Save first, then test.</span></div>${SaveBtn}</div>
    <div class="card pad"><h3>Website “Ask AI” chat</h3><label class="chk"><input type="checkbox" checked=${v.ai_chat_enabled !== '0'} onChange=${(e) => bind('ai_chat_enabled').onInput({ target: { value: e.target.checked ? '1' : '0' } })}/> Show the Ask AI button on the website</label>
      <div class="form2">${fld('ai_chat_title', 'Button / chat title', 'Ask AI')}</div><${F} l="Welcome message"><textarea rows="3" ...${bind('ai_chat_hello')} placeholder="Namaste! 🙏 Main IT Paradise ka AI assistant hoon…"></textarea></${F}>
      <p class="small muted">Customers ask in any language; the AI suggests products from your live catalogue (with links) and, when they want a quotation, takes name + mobile and creates a lead with source “Website · Ask AI chat”. The full chat is saved on the lead.</p>${SaveBtn}</div></div>`;
  if (tab === 'email') return html`<${EmailSettings} v=${v} bind=${bind} fld=${fld} SaveBtn=${SaveBtn}/>`;
  if (tab === 'payments') return html`<div class="card pad"><h4>Business & billing details</h4><div class="form2">${fld('company_name', 'Company name (on PDFs)')}${fld('gstin', 'GSTIN (on invoices)')}${fld('address', 'Full address (printed on quotation / invoice / job sheet)')}${fld('phone_sales', 'Phone (printed on documents)')}${fld('phone_whatsapp', 'WhatsApp number')}${fld('email', 'Email (printed on documents)')}${fld('bos_prefix', 'Bill of supply (non-GST) number prefix', 'BOS')}
      <${F} l="Logo position on quotation / invoice PDF"><select ...${bind('pdf_logo_pos')}><option value="left">Left (logo + company name left)</option><option value="right">Right (logo + company right, title left)</option><option value="center">Center (logo on top centre)</option><option value="none">No logo</option></select></${F}>
      <${F} l=${'Logo size on PDF: ' + (v.pdf_logo_size || 52) + ' pt'}><input type="range" min="36" max="80" ...${bind('pdf_logo_size')}/></${F}>
      <div class="row gap"><button class="btn b-ghost sm" onClick=${async () => { await put('/api/cms/settings', { pdf_logo_pos: v.pdf_logo_pos || 'left', pdf_logo_size: v.pdf_logo_size || '52' }); const l = await api('/api/quotations'); const first = (l.rows || l)[0]; if (!first) return toast('Create one quotation to preview', 'warn'); openFile('/api/quotations/' + first.id + '/pdf'); }}>Save & preview on a quotation</button></div>${fld('google_review_url', 'Google review link (after installation)')}${fld('upi_id', 'UPI ID (for pay links & invoices)', 'itparadise@okaxis')}${fld('bank_details', 'Bank details (on invoices)')}${fld('payment_link_base', 'Payment gateway link template (optional)', 'https://rzp.io/l/{invoice}')}</div><p class="small muted">By default the payment link opens a page with UPI deep-link for the exact due amount. For card / netbanking, connect Razorpay / Cashfree payment links (gateway charges ~2%).</p>${SaveBtn}</div>`;
  if (tab === 'data') return html`<div class="card pad"><h4>Full backup</h4><p class="muted small">Download the complete database (all tables) as JSON. The server also keeps an automatic daily copy of the full database (last 7 days).</p><${Btn} icon="download" onClick=${() => openFile('/api/backup', 'itparadise-backup.json')}>Download backup</${Btn}>
    <h4 class="mt">Restore</h4><p class="muted small t-red">Replaces ALL current data with the backup file.</p><input type="file" accept=".json" onChange=${async (e) => { if (!confirm('Restore will replace all current data. Continue?')) return; const j = JSON.parse(await e.target.files[0].text()); await run(() => api('restore', { body: j }), 'Restored'); }}/>
    <h4 class="mt">Export (CSV / Excel)</h4><div class="chips">${['customers', 'leads', 'quotations', 'orders', 'invoices', 'payments', 'products', 'suppliers', 'purchases', 'serials', 'jobs', 'amcs', 'activities', 'audit_log'].map(t => html`<button class="chip" onClick=${() => openFile('/api/export/' + t, t + '.csv')}>${t}</button>`)}</div>
    ${s.demo_data === '1' && html`<h4 class="mt">Demo data</h4><p class="muted small">Sample leads, quotes, orders and tickets were added for training. Remove them before going live (products, website content and users are kept).</p><${Btn} kind="ghost" icon="trash" onClick=${async () => { if (confirm('Delete ALL leads, customers, quotes, orders, payments, jobs, AMCs and messages?')) { await run(() => api('/api/cms/clear-demo', { body: {} }), 'Demo data cleared'); reload(); } }}>Clear demo data</${Btn}>`}
    <h4 class="mt">API documentation</h4><p class="small"><a href="/static/API.md" target="_blank">REST API & webhook reference</a></p></div>`;
  if (tab === 'account') return html`<${Account}/>`;
}
function TestWa() { const [v, bind] = useForm({ phone: '', text: 'Test message from IT Paradise CRM ✅' }); return html`<div class="row gap"><input ...${bind('phone')} placeholder="91XXXXXXXXXX"/><input class="grow" ...${bind('text')}/><${Btn} kind="wa" onClick=${async () => { const r = await run(() => api('/api/cms/settings/test-whatsapp', { body: v })); toast(r.ok ? 'Sent ✓' : 'Failed: ' + (r.error || r.status), r.ok ? 'ok' : 'err'); }}>Send test</${Btn}></div>`; }
function EmailSettings({ v, bind, fld, SaveBtn }) {
  const [to, setTo] = useState(''); const log = useApi('email/log');
  const prov = v.email_provider || (v.resend_api_key ? 'resend' : v.smtp_host ? 'smtp' : 'resend');
  const tog = (k, l, d) => html`<label class="chk"><input type="checkbox" checked=${(v[k] ?? '1') !== '0'} onChange=${(e) => bind(k).onInput({ target: { value: e.target.checked ? '1' : '0' } })}/> ${l}${d ? html` <small class="muted">— ${d}</small>` : ''}</label>`;
  return html`<div class="g2c"><div class="col-stack"><div class="card pad"><h3>Sending emails</h3>
    <${F} l="Email service"><select ...${bind('email_provider')} value=${prov}><option value="resend">Resend (recommended — resend.com)</option><option value="smtp">SMTP (Gmail / Zoho / hosting mail)</option></select></${F}>
    ${prov === 'resend' ? html`<div class="note small">1. Sign up at resend.com · 2. Domains › Add <b>itparadise.in</b> and add the DNS records it shows (in Hostinger › DNS) · 3. API Keys › Create (Sending access) and paste below.</div>
      <div class="form2">${fld('resend_api_key', 'Resend API key', 're_xxxxxxxx', 'password')}</div>`
      : html`<div class="form2">${fld('smtp_host', 'SMTP host', 'smtp.gmail.com')}${fld('smtp_port', 'Port', '587')}${fld('smtp_user', 'Username')}${fld('smtp_pass', 'Password / app password', '', 'password')}</div>`}
    <div class="form2">${fld('email_from', 'From (name & address)', 'IT Paradise <sales@itparadise.in>')}${fld('email_reply_to', 'Replies go to', 'itparadise.in@gmail.com')}</div>
    <p class="small muted">With Resend the From address must be on your verified domain (e.g. sales@itparadise.in). Customer replies go to the “Replies go to” address.</p>
    <div class="row gap mt"><input class="grow" placeholder="Send a test to… (blank = alerts address)" value=${to} onInput=${(e) => setTo(e.target.value)}/><button class="btn b-ghost" onClick=${async () => { const r = await run(() => api('email/test', { body: { to } })); toast(r.ok ? 'Test email sent to ' + r.to + ' ✓' : 'Not sent: ' + (r.error || r.status), r.ok ? 'ok' : 'err'); log.reload(); }}>Send test</button></div>${SaveBtn}</div>
    <div class="card pad"><h3>Incoming enquiries → leads (IMAP, every 5 min)</h3><div class="form2">${fld('imap_host', 'IMAP host', 'imap.gmail.com')}${fld('imap_port', 'Port', '993')}${fld('imap_user', 'Mailbox (e.g. info@itparadise.in)')}${fld('imap_pass', 'Password / app password', '', 'password')}</div><p class="small muted">Unread emails become leads (sender, subject, phone number detected from body) and are marked read.</p>${SaveBtn}</div></div>
  <div class="col-stack"><div class="card pad"><h3>Which emails go out</h3>
    <h4>To the team (alerts)</h4>${fld('email_alerts_to', 'Alert emails to (comma-separated)', 'owner@itparadise.in, sales@itparadise.in')}
    ${tog('email_alert_lead', 'New lead / enquiry', 'from website, WhatsApp, IndiaMART, Facebook…')}${tog('email_alert_ticket', 'New service ticket from website')}${tog('email_alert_dealer', 'New dealer registration')}
    <h4>To customers</h4>${tog('email_cust_lead_ack', 'Thank-you for enquiry', '“We have received your requirement…”')}${tog('email_cust_ticket', 'Service ticket registered', 'with tracking link')}${tog('email_cust_payment', 'Payment reminder', 'with pay-online button, along with the WhatsApp reminder')}${tog('email_cust_dealer', 'Dealer account approved')}
    <p class="small muted">Always available as buttons: quotation by email (PDF + attachments), invoice by email (PDF), email campaigns in Marketing.</p>${SaveBtn}</div>
    <div class="card pad"><h3>Recent emails</h3><${Load} q=${log}>${(rows) => rows.length ? rows.map(r => html`<div class="lrow"><div><b>${r.to_addr || '—'}</b><small>${r.body}${r.error ? ' · ' + r.error : ''}</small></div><${Badge} s=${r.status === 'sent' ? 'won' : r.status === 'failed' ? 'lost' : 'pending'}>${r.status}<//></div>`) : html`<p class="muted small">No emails yet.</p>`}<//></div></div></div>`;
}
export function Account() {
  const [p, setP] = useState(''); const me = useApi('me/profile'); const [f, setF] = useState(null);
  useEffect(() => { if (me.data) setF({ name: me.data.name || '', phone: me.data.phone || '', designation: me.data.designation || '' }); }, [me.data]);
  return html`<div class="g2c"><div class="card pad"><h3>My profile</h3><p class="muted small">Your name, mobile and designation are printed on quotations (“Your contact”) and in WhatsApp / email messages you send.</p>
    ${f && html`<div class="form2"><${F} l="Full name" full><input value=${f.name} onInput=${(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Rakesh Sharma"/></${F}><${F} l="Mobile"><input value=${f.phone} onInput=${(e) => setF({ ...f, phone: e.target.value })}/></${F}><${F} l="Designation"><input value=${f.designation} onInput=${(e) => setF({ ...f, designation: e.target.value })} placeholder="e.g. Proprietor / Sales Manager"/></${F}></div>
    <div class="mt"><${Btn} onClick=${async () => { const u = await run(() => api('me', { method: 'PATCH', body: f }), 'Profile saved'); if (u && u.name) { auth.user = { ...auth.user, name: u.name }; try { localStorage.setItem('itp_user', JSON.stringify(auth.user)); } catch (e) { } } }}>Save profile</${Btn}></div>`}</div>
  <div class="card pad"><h3>Change my password</h3><input type="password" value=${p} onInput=${(e) => setP(e.target.value)} placeholder="New password (min 6)"/><div class="mt"><${Btn} onClick=${async () => { await run(() => api('me/password', { body: { password: p } }), 'Password changed'); setP(''); }}>Update password</${Btn}></div></div></div>`;
}

// ================= Separate website admin (/admin) =================
export function AdminHome() {
  const p = useApi('/api/cms/products'); const c = useApi('/api/cms/categories'); const e = useApi('/api/cms/enquiries');
  return html`<div><div class="ph"><h1>Website admin</h1><a class="btn b-ghost" href="/" target="_blank"><${Ic} n="ext" s=${15}/> View website</a></div>
    <div class="kpis">${[['Products', p.data && p.data.length, '#/products'], ['Published', p.data && p.data.filter(x => x.published).length, '#/products'], ['Best sellers', p.data && p.data.filter(x => x.best_seller).length, '#/products'], ['Categories', c.data && c.data.length, '#/categories'], ['Enquiries (7 d)', e.data && e.data.week, '#/enquiries'], ['Quote requests (7 d)', e.data && e.data.quotes, '#/enquiries']].map(([l, v, h]) => html`<a class="kpi click" href=${h}><small>${l}</small><b>${v == null ? '…' : v}</b></a>`)}</div>
    <div class="g2c"><div class="card pad"><h3>Quick actions</h3><div class="qa"><a class="btn b-ghost" href="#/products/new">+ New product</a><a class="btn b-ghost" href="#/categories">Manage categories</a><a class="btn b-ghost" href="#/banners">Home banners</a><a class="btn b-ghost" href="#/settings">Contact details, about us & SEO</a></div></div>
    <div class="card pad"><h3>Latest website enquiries</h3><${Load} q=${e}>${(d) => d.rows.length ? d.rows.slice(0, 8).map(r => html`<div class="lrow"><div><b>${r.name}</b><small>${r.source_detail || ''} · ${r.need || ''}</small></div><small>${dt(r.created_at, 1)}</small></div>`) : html`<${Empty}/>`}<//><p class="muted small">Enquiries are handled by the sales team in the <a class="t-blue" href="/crm">CRM</a>.</p></div></div></div>`;
}
export function Enquiries() {
  const e = useApi('/api/cms/enquiries');
  return html`<div><div class="ph"><h1>Website enquiries</h1><a class="btn b-ghost" href="/crm#/leads">Open in CRM →</a></div><${Load} q=${e}>${(d) => html`<div class="card"><table class="tbl"><thead><tr><th>Date</th><th>Name</th><th>Mobile</th><th>Form</th><th>Requirement</th><th>Assigned</th><th>Stage</th></tr></thead><tbody>
    ${d.rows.map(r => html`<tr><td>${dt(r.created_at, 1)}</td><td><b>${r.name}</b></td><td>${r.phone ? '+' + r.phone : ''}</td><td>${r.source_detail}</td><td class="clip">${r.need}</td><td>${r.owner || '—'}</td><td><${Badge} s=${r.stage}/></td></tr>`)}</tbody></table></div>`}<//></div>`;
}
export function WebsiteSettings() {
  const q = useApi('/api/cms/settings');
  return html`<div><div class="ph"><h1>Website settings</h1><a class="btn b-ghost" href="/" target="_blank"><${Ic} n="ext" s=${15}/> View website</a></div><${Load} q=${q}>${(s) => html`<${SettingsForm} tab="company" s=${s} reload=${q.reload}/>`}<//></div>`;
}

// ================= Automatic background removal =================
// Edge flood-fill on plain/studio backgrounds (no external service), optional remove.bg API for complex photos.
function removeBg(img, tol, feather, crop) {
  const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, w, h), p = d.data;
  // background reference = median colour of the border
  const sam = []; const add = (i, j) => { const k = (j * w + i) * 4; sam.push([p[k], p[k + 1], p[k + 2]]); };
  for (let i = 0; i < w; i += Math.max(1, w >> 7)) { add(i, 0); add(i, h - 1); } for (let j = 0; j < h; j += Math.max(1, h >> 7)) { add(0, j); add(w - 1, j); }
  const med = [0, 1, 2].map(ch => sam.map(s => s[ch]).sort((a, b) => a - b)[sam.length >> 1]);
  const dist = (k) => Math.sqrt((p[k] - med[0]) ** 2 + (p[k + 1] - med[1]) ** 2 + (p[k + 2] - med[2]) ** 2);
  const seen = new Uint8Array(w * h), st = []; const T = tol, T2 = tol * (1 + feather);
  for (let i = 0; i < w; i++) { st.push(i, (h - 1) * w + i); } for (let j = 0; j < h; j++) { st.push(j * w, j * w + w - 1); }
  while (st.length) { const n = st.pop(); if (seen[n]) continue; const k = n * 4; const dd = dist(k); if (dd > T2) continue; seen[n] = 1;
    p[k + 3] = dd <= T ? 0 : Math.round(255 * (dd - T) / (T2 - T)); const i = n % w, j = (n / w) | 0;
    if (i > 0) st.push(n - 1); if (i < w - 1) st.push(n + 1); if (j > 0) st.push(n - w); if (j < h - 1) st.push(n + w); }
  x.putImageData(d, 0, 0);
  if (!crop) return c;
  let x0 = w, y0 = h, x1 = 0, y1 = 0; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (p[(j * w + i) * 4 + 3] > 20) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; }
  if (x1 <= x0) return c; const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1; o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height); return o;
}
export function BgRemove({ mediaId, onClose, onDone }) {
  const [tol, setTol] = useState(38); const [fe, setFe] = useState(0.6); const [crop, setCrop] = useState(true); const [img, setImg] = useState(null); const [out, setOut] = useState(null); const [busy, setBusy] = useState(false);
  const s = useApi('/api/cms/settings');
  useEffect(() => { const i = new Image(); i.onload = () => setImg(i); i.src = '/media/' + mediaId; }, [mediaId]);
  useEffect(() => { if (!img) return; const t = setTimeout(() => setOut(removeBg(img, tol, fe, crop)), 60); return () => clearTimeout(t); }, [img, tol, fe, crop]);
  const save = async (blob) => { const fd = new FormData(); fd.append('files', blob, 'product-nobg.png'); const r = await api('/api/cms/media', { body: fd }); onDone(r.ids[0]); toast('Background removed ✓'); };
  return html`<${Modal} wide title="Remove background" onClose=${onClose} foot=${html`
    ${s.data && s.data.removebg_key && html`<${Btn} kind="ghost" onClick=${async () => { setBusy(true); try { const r = await run(() => api('/api/cms/removebg/' + mediaId, { body: {} })); onDone(r.id); toast('Background removed (AI) ✓'); } finally { setBusy(false); } }}>AI remove (remove.bg)</${Btn}>`}
    <${Btn} disabled=${!out || busy} onClick=${() => new Promise(ok => out.toBlob(async b => { await run(() => save(b)); ok(); }, 'image/png'))}>Save transparent PNG</${Btn}>`}>
    <div class="bgwrap"><div><small class="muted">Original</small><div class="bgprev">${img && html`<img src=${img.src}/>`}</div></div>
      <div><small class="muted">Result</small><div class="bgprev checker">${out ? html`<img src=${out.toDataURL('image/png')}/>` : html`<div class="spin"><span></span></div>`}</div></div></div>
    <div class="form2 mt"><${F} l=${'Strength: ' + tol}><input type="range" min="8" max="120" value=${tol} onInput=${(e) => setTol(+e.target.value)}/></${F}><${F} l=${'Edge softness: ' + fe}><input type="range" min="0" max="1.5" step="0.1" value=${fe} onInput=${(e) => setFe(+e.target.value)}/></${F}></div>
    <label class="chk"><input type="checkbox" checked=${crop} onChange=${(e) => setCrop(e.target.checked)}/> Auto-crop to product</label>
    <p class="muted small">Works best on studio / plain-background photos. For busy backgrounds add a remove.bg API key in Admin → Appearance to enable AI removal.</p><//>`;
}

// ================= Appearance (logo, theme, fonts, hero, home sections) =================
const FONTS = ['Poppins', 'Montserrat', 'Inter', 'Outfit', 'Plus Jakarta Sans', 'Manrope', 'Raleway', 'Nunito', 'Roboto', 'Open Sans', 'Lato', 'Playfair Display', 'DM Serif Display'];
const SECTION_LABELS = { banners: 'Banner slider (category videos)', categories: 'Shop by category', industries: 'Solutions by industry & project', best: 'Best sellers', testimonials: 'Testimonials (client references)', reviews: 'Google reviews (needs API key)', how: 'How we work', quote: 'Quote form' };
export function Appearance() {
  const q = useApi('/api/cms/settings');
  return html`<div><div class="ph"><h1>Appearance</h1><a class="btn b-ghost" href="/" target="_blank"><${Ic} n="ext" s=${15}/> Preview website</a></div><${Load} q=${q}>${(s) => html`<${AppearanceForm} s=${s} reload=${q.reload}/>`}<//></div>`;
}
function AppearanceForm({ s, reload }) {
  const J = (v, d) => { try { return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const [v, bind, setV] = useForm(s);
  const [secs, setSecs] = useState(J(s.home_sections, Object.keys(SECTION_LABELS).map(k => ({ k, on: true }))));
  const [projs, setProjs] = useState(J(s.project_solutions, [])); const [pm, setPm] = useState(null);
  const up = async (k, files) => { const ids = await run(() => upload(files)); setV(x => ({ ...x, [k]: String(ids[0]) })); };
  const save = async () => { await run(() => put('/api/cms/settings', { ...v, home_sections: JSON.stringify(secs), project_solutions: JSON.stringify(projs) }), 'Appearance saved — live on website'); reload(); };
  const mv = (i, d) => setSecs(a => { const r = [...a]; const j = i + d; if (j < 0 || j >= r.length) return r; [r[i], r[j]] = [r[j], r[i]]; return r; });
  const color = (k, l) => html`<${F} l=${l}><div class="row gap"><input type="color" class="cpick" value=${v[k] || '#1E9BE0'} onInput=${(e) => setV(x => ({ ...x, [k]: e.target.value }))}/><input ...${bind(k)}/></div></${F}>`;
  return html`<div class="g2c wide-l"><div class="col-stack">
    <div class="card pad"><h3>Logo</h3>
      ${(() => { const typ = v.logo_type || (v.logo_show_text === '0' ? 'full' : 'icon_name'); const full = v.logo_id ? '/media/' + v.logo_id : '/static/img/logo.svg'; const icon = v.logo_icon_id ? '/media/' + v.logo_icon_id : full; const nameImg = v.logo_name_id ? '/media/' + v.logo_name_id : null;
        const txt = (big) => nameImg ? html`<img src=${nameImg} class="lt-nameimg"/>` : html`<span class=${'lt-txt' + (big ? ' big' : '')}><b>${v.company_name || 'IT PARADISE'}</b><small>${v.logo_tagline || 'TECHNOLOGY. INTEGRATED.'}</small></span>`;
        const prev = (t) => t === 'full' ? html`<img src=${full}/>` : t === 'icon' ? html`<img src=${icon}/>` : t === 'name' ? txt(true) : html`<img src=${icon}/>${txt()}`;
        const TYPES = [['full', 'Full logo', 'One image with icon + name'], ['icon_name', 'Icon + name', 'Icon image + company name'], ['icon', 'Icon logo', 'Only the symbol'], ['name', 'Name logo', 'Only the name (text or image)']];
        const upl = (k, l, hint) => html`<div class="lt-up"><div class="lt-up-prev">${v[k] ? html`<img src=${'/media/' + v[k]}/>` : html`<small class="muted">none</small>`}</div><div class="grow"><b>${l}</b><small class="muted">${hint}</small><div class="row gap"><label class="btn b-ghost sm filebtn">${v[k] ? 'Replace' : 'Upload'}<input type="file" accept="image/*" hidden onChange=${(e) => up(k, e.target.files)}/></label>${v[k] && html`<button class="btn b-ghost sm" onClick=${() => setV(x => ({ ...x, [k]: '' }))}>Remove</button>`}</div></div></div>`;
        return html`<div class="lt-grid">${TYPES.map(([k, l, d]) => html`<button type="button" class=${'lt-card' + (typ === k ? ' on' : '')} onClick=${() => setV(x => ({ ...x, logo_type: k, logo_show_text: k === 'icon_name' || k === 'name' ? '1' : '0' }))}><div class="lt-prev">${prev(k)}</div><b>${l}</b><small>${d}</small></button>`)}</div>
          <div class="lt-ups">${upl('logo_id', 'Full logo image', 'Icon + name together (PNG/SVG, transparent background best). Also used on PDFs & CRM.')}${upl('logo_icon_id', 'Icon logo image', 'Square symbol only — used for “Icon” types, browser tab icon and phone notifications.')}${upl('logo_name_id', 'Name logo image (optional)', 'Wordmark image. If empty, the company name text below is used.')}</div>
          <div class="form2 mt"><${F} l="Company name (name logo text)"><input ...${bind('company_name')}/></${F}><${F} l="Tagline under name"><input ...${bind('logo_tagline')}/></${F}>
            <${F} l="On mobile show"><select ...${bind('logo_type_mobile')}><option value="">Same as computer</option>${TYPES.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></${F}>
            <${F} l="In footer show"><select ...${bind('logo_type_footer')}><option value="">Same as header</option>${TYPES.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></${F}></div>
          <div class="form2 mt"><${F} l=${'Logo height on computer: ' + (v.logo_height || 44) + ' px'}><input type="range" min="28" max="90" value=${v.logo_height || 44} onInput=${(e) => setV(x => ({ ...x, logo_height: e.target.value }))}/></${F}>
            <${F} l=${'Logo height on mobile: ' + (v.logo_height_mobile || 34) + ' px'}><input type="range" min="24" max="60" value=${v.logo_height_mobile || 34} onInput=${(e) => setV(x => ({ ...x, logo_height_mobile: e.target.value }))}/></${F}></div>
          <div class="logo-size-prev lt-live" style=${{ '--h': (v.logo_height || 44) + 'px' }}><small class="muted">Header preview</small><div>${prev(typ)}</div></div>`; })()}
      <div class="logo-designs"><small class="muted">Ready-made icon designs in your theme — click to use as the icon logo:</small><div class="row gap wrap">${['network', 'palm', 'orbit'].map(n => html`<button class="ld" onClick=${async () => { if (!confirm('Use this design as your icon logo?')) return; const r = await run(() => api('/api/cms/logo-design', { body: { name: n } }), 'Logo applied'); setV(x => ({ ...x, logo_icon_id: String(r.logo_id), logo_id: x.logo_id || String(r.logo_id), logo_type: 'icon_name', logo_show_text: '1' })); }}><img src=${'/static/img/logos/' + n + '.svg'}/><span>${{ network: 'Network IP', palm: 'Tech palm (paradise)', orbit: 'Orbit iP' }[n]}</span></button>`)}</div></div>
      <p class="muted small">Remember to press <b>Save</b> below. Website header, footer, browser icon and staff-app notifications follow these settings; quotations & invoices use the full logo.</p></div>
    <div class="card pad"><h3>Website layout</h3><div class="form2">
      <${F} l="Header style"><select ...${bind('layout_header')}><option value="classic">Classic (logo left, menu right)</option><option value="centered">Centered logo</option><option value="compact">Compact (no search box)</option><option value="dark">Dark header</option></select></${F}>
      <${F} l="Page width"><select ...${bind('layout_width')}><option value="boxed">Boxed (1240 px)</option><option value="wide">Wide (1440 px)</option><option value="full">Full width</option></select></${F}>
      <${F} l="Products per row (listing)"><select ...${bind('layout_cols')}><option value="3">3</option><option value="4">4</option><option value="5">5</option></select></${F}>
      <${F} l="Product card style"><select ...${bind('layout_cards')}><option value="shadow">Shadow</option><option value="border">Border only</option><option value="flat">Flat</option></select></${F}>
      <${F} l="Corners"><select ...${bind('layout_radius')}><option value="rounded">Rounded</option><option value="sharp">Sharp</option><option value="pill">Pill buttons</option></select></${F}>
      <${F} l="Footer"><select ...${bind('layout_footer')}><option value="dark">Dark</option><option value="light">Light</option></select></${F}></div>
      <div class="row gap"><label class="chk"><input type="checkbox" checked=${v.layout_topbar !== '0'} onChange=${(e) => setV(x => ({ ...x, layout_topbar: e.target.checked ? '1' : '0' }))}/> Top info bar</label><label class="chk"><input type="checkbox" checked=${v.layout_catbar !== '0'} onChange=${(e) => setV(x => ({ ...x, layout_catbar: e.target.checked ? '1' : '0' }))}/> Category strip under menu</label></div>
      <p class="muted small">Menu order & names → <a class="t-blue" href="#/menu">Menu & page positions</a></p></div>
    <div class="card pad"><h3>Theme colours & fonts</h3><div class="form2">${color('theme_primary', 'Primary (buttons, links)')}${color('theme_secondary', 'Secondary (gradient end)')}${color('theme_navy', 'Dark (header, footer, hero)')}
      <${F} l="Heading font"><select ...${bind('heading_font')}>${FONTS.map(f => html`<option>${f}</option>`)}</select></${F}><${F} l="Body font"><select ...${bind('body_font')}>${FONTS.filter(f => !/Serif|Playfair/.test(f)).map(f => html`<option>${f}</option>`)}</select></${F}></div>
      <div class="theme-prev" style=${{ '--p': v.theme_primary, '--s': v.theme_secondary, '--n': v.theme_navy, fontFamily: v.heading_font }}><b>Heading preview — ${v.heading_font}</b><span class="tp-btn">Get a Quote</span><span class="tp-dark">Dark</span></div></div>
    <div class="card pad"><h3>Hero section (top of home page)</h3><div class="form2"><${F} l="Small line above heading"><input ...${bind('hero_eyebrow')}/></${F}><${F} l="Style"><select ...${bind('hero_style')}><option value="laptop">3D laptop animation</option><option value="image">Image / banner on right</option><option value="none">Text only</option></select></${F}>
      <${F} l="Heading line 1"><input ...${bind('hero_title_1')}/></${F}><${F} l="Heading line 2 (gradient)"><input ...${bind('hero_title_2')}/></${F}><${F} l="Sub text" full><textarea rows="2" ...${bind('hero_sub')}></textarea></${F}>
      ${v.hero_style === 'image' && html`<${F} l="Hero image" full><div class="row gap">${v.hero_image_id && html`<img class="thumbimg big" src=${'/media/' + v.hero_image_id}/>`}<input type="file" accept="image/*" onChange=${(e) => up('hero_image_id', e.target.files)}/></div></${F}>`}
      <${F} l="Stat: since"><input ...${bind('stat_years')}/></${F}><${F} l="Stat: products"><input ...${bind('stat_products')}/></${F}><${F} l="Stat: installations"><input ...${bind('stat_installs')}/></${F}><${F} l="Stat: sectors"><input ...${bind('stat_sectors')}/></${F}></div></div>
    <div class="card pad"><h3>Solutions by project</h3>${projs.map((p, i) => html`<div class="proj-ed"><input value=${p.t} placeholder="Title" onInput=${(e) => setProjs(a => a.map((x, j) => j === i ? { ...x, t: e.target.value } : x))}/><input class="grow" value=${p.d} placeholder="Description" onInput=${(e) => setProjs(a => a.map((x, j) => j === i ? { ...x, d: e.target.value } : x))}/>
      <select value=${p.art} onChange=${(e) => setProjs(a => a.map((x, j) => j === i ? { ...x, art: e.target.value } : x))}>${ARTS.map(a => html`<option>${a}</option>`)}</select><input value=${p.link || ''} placeholder="/products/…" onInput=${(e) => setProjs(a => a.map((x, j) => j === i ? { ...x, link: e.target.value } : x))}/>
      <button class="btn b-ghost sm" onClick=${async () => { const slug = p.slug || String(p.t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); if (!slug) return toast('Enter a title first', 'err'); const next = projs.map((x, j) => j === i ? { ...x, slug } : x); setProjs(next); if (!p.slug) await put('/api/cms/settings', { project_solutions: JSON.stringify(next) }); setPm({ slug, t: p.t }); }}>Products</button>
      <button class="icbtn" onClick=${() => setProjs(a => a.filter((_, j) => j !== i))}><${Ic} n="x" s=${14}/></button></div>`)}
      ${pm && html`<${Modal} wide title=${'Products — ' + pm.t} onClose=${() => setPm(null)}><${ProductMapPanel} kind="project" ref=${pm.slug} title="Products for this project (shown on its page)"/><p class="muted small">Page: <a href=${'/projects/' + pm.slug} target="_blank">/projects/${pm.slug}</a> — the “Products” button on the home page opens it.</p><//>`}
      <${Btn} sm kind="ghost" icon="plus" onClick=${() => setProjs(a => [...a, { t: '', d: '', art: 'dome', link: '' }])}>Add project solution</${Btn}></div>
  </div><div class="col-stack">
    <div class="card pad"><h3>Home page layout</h3><p class="muted small">Turn sections on/off and change their order.</p>
      ${secs.map((x, i) => html`<div class="sec-row"><label class="switch"><input type="checkbox" checked=${x.on} onChange=${(e) => setSecs(a => a.map((y, j) => j === i ? { ...y, on: e.target.checked } : y))}/><span></span></label><b class="grow">${SECTION_LABELS[x.k] || x.k}</b><button class="icbtn" onClick=${() => mv(i, -1)}>↑</button><button class="icbtn" onClick=${() => mv(i, 1)}>↓</button></div>`)}
      <p class="muted small">Edit section content: <a class="t-blue" href="#/categories">Categories</a> · <a class="t-blue" href="#/sectors">Industries</a> · <a class="t-blue" href="#/banners">Banners</a> · <a class="t-blue" href="#/products">Best sellers (★ in product)</a></p></div>
    <div class="card pad"><h3>Advanced</h3><${F} l="remove.bg API key (optional, AI background removal)"><input type="password" ...${bind('removebg_key')}/></${F}><${F} l="Custom CSS (optional)"><textarea rows="8" class="code" ...${bind('custom_css')} placeholder=".hero{...}"></textarea></${F}>
      <${CssHelp} onInsert=${(css) => setV(x => ({ ...x, custom_css: ((x.custom_css || '') + '\n' + css).trim() }))}/></div>
    <div class="savebar"><${Btn} onClick=${save}>Save appearance</${Btn}></div>
  </div></div>`;
}

// ================= CSS customisation help =================
const CSS_SNIPPETS = [
  ['Bigger hero heading', '.hero h1{font-size:72px}'],
  ['Hide the laptop animation on mobile', '@media(max-width:700px){.lap-stage{display:none}}'],
  ['Round product photos background', '.pimg{background:#fff}.pcard{border-radius:20px}'],
  ['Change all button corners', '.btn{border-radius:30px}'],
  ['Taller home banner slider', '.bslider{aspect-ratio:21/9}'],
  ['Change footer colour', '.ftr{background:#071630}'],
  ['Hide WhatsApp floating button', '.fab-wa{display:none}'],
  ['Category strip colour', '.catbar{background:#0B1F44}.catbar a{color:#fff}'],
];
export function CssHelp({ onInsert }) {
  const [open, setOpen] = useState(false);
  return html`<div class="csshelp"><button class="btn b-ghost sm" onClick=${() => setOpen(!open)}>${open ? 'Hide' : 'How to use custom CSS'} ?</button>
    ${open && html`<div class="csshelp-b"><p class="small">Custom CSS is added on every website page <b>after</b> our styles, so anything you write here wins. Write <code>selector{property:value}</code>. Save → refresh the website to see it. If something breaks, just clear this box and save.</p>
      <table class="tbl sm"><thead><tr><th>Part of website</th><th>CSS selector</th></tr></thead><tbody>
      ${[['Theme colours (best way)', ':root{--blue:#E91E63;--blue2:#AD1457;--navy:#1A1A2E}'], ['Header / menu', '.hdr, .nav a, .logo'], ['Top info bar', '.topbar'], ['Category strip', '.catbar'], ['Hero (top of home)', '.hero, .hero h1, .hero p'], ['Banner slider', '.bslider, .bs-copy'], ['Section headings', '.h2, .eyebrow'], ['Product card', '.pcard, .pname, .pprice'], ['Buttons', '.btn, .btn-primary, .btn-wa'], ['Category page top', '.cat-hero, .cat-intro'], ['Product page', '.pd, .pd-title, .pd-price'], ['Reviews', '.rv-card'], ['Footer', '.ftr']].map(([a, b]) => html`<tr><td>${a}</td><td><code>${b}</code></td></tr>`)}</tbody></table>
      <p class="small"><b>Ready-made examples</b> — click to add:</p><div class="chips">${CSS_SNIPPETS.map(([l, c]) => html`<button class="chip" title=${c} onClick=${() => onInsert(c)}>+ ${l}</button>`)}</div>
      <p class="muted small">Tip: open the website, turn on <b>✏️ Edit mode</b> (bottom-left, visible only to you) to see which admin page controls each section.</p></div>`}</div>`;
}

// ================= Tally integration =================
function TallySettings({ s, reload }) {
  const st = useApi('/api/tally/status'); const [v, bind, setV] = useForm(s); const [imp, setImp] = useState(null);
  const today = new Date().toISOString().slice(0, 10); const [from, setFrom] = useState(today.slice(0, 8) + '01'); const [to, setTo] = useState(today);
  const keys = ['tally_company', 'tally_sales_ledger', 'tally_service_ledger', 'tally_cgst_ledger', 'tally_sgst_ledger', 'tally_igst_ledger', 'tally_round_ledger', 'tally_receipt_ledger', 'tally_cash_ledger', 'tally_debtors_group', 'tally_sales_vchtype', 'tally_bos_vchtype', 'tally_auto', 'tally_from_date', 'tally_pull_masters', 'tally_interval_min'];
  const save = () => run(() => put('/api/cms/settings', Object.fromEntries(keys.map(k => [k, v[k] == null ? '' : v[k]]))), 'Tally settings saved').then(() => { reload(); st.reload(); });
  const doImport = async (file, kind) => {
    const txt = await file.text();
    const r = await run(() => fetch('/api/tally/import?' + new URLSearchParams({ kind: kind || '', update_stock: v._upd ? '1' : '0' }), { method: 'POST', headers: { Authorization: 'Bearer ' + auth.token, 'Content-Type': 'text/plain' }, body: txt }).then(async (x) => { const j = await x.json(); if (!x.ok) throw new Error(j.error || 'Import failed'); return j; }));
    setImp(r); toast('Import done');
  };
  const L = (k, l, ph) => html`<${F} l=${l}><input ...${bind(k)} placeholder=${ph || ''}/></${F}>`;
  return html`<div class="g2c wide-l"><div class="col-stack">
    <div class="card pad"><h3>1 · Sync status</h3><${Load} q=${st}>${(d) => html`<div class="kpis k2"><${Kpi} l="Invoices to send" v=${d.inv_pending} sub=${d.inv_synced + ' already in Tally'}/><${Kpi} l="Receipts to send" v=${d.pay_pending} sub=${d.pay_synced + ' already in Tally'}/><${Kpi} l="Errors" v=${d.errors} tone=${d.errors ? 'red' : 'grey'}/><${Kpi} l="Tally bridge" v=${d.last_ping ? ago(d.last_ping) + ' ago' : 'Not connected'}/></div>
      ${d.errors_list.length > 0 && html`<table class="tbl sm mt"><thead><tr><th>Voucher</th><th>Tally error</th><th></th></tr></thead><tbody>${d.errors_list.map(e => html`<tr><td>${e.number}</td><td class="t-red">${e.tally_error}</td><td><button class="btn b-ghost sm" onClick=${async () => { await api('/api/tally/resend', { body: e.t === 'invoice' ? { invoices: [e.id] } : { payments: [e.id] } }); st.reload(); }}>Retry</button></td></tr>`)}</tbody></table>`}
      <h4 class="mt">Option A — Download & import (no setup)</h4><p class="muted small">Download vouchers as Tally XML and import in Tally: <b>Gateway → Import → Vouchers</b> (Tally Prime: Alt+O → Import → Masters/Transactions). Customer ledgers and stock items are included and created if missing.</p>
      <div class="row gap wrap"><input type="date" value=${from} onChange=${(e) => setFrom(e.target.value)}/><input type="date" value=${to} onChange=${(e) => setTo(e.target.value)}/>
        <${Btn} icon="download" onClick=${() => openFile(`/api/tally/export?from=${from}&to=${to}&types=sales,receipt`, 'tally-vouchers.xml')}>Download Tally XML</${Btn}>
        <${Btn} kind="ghost" onClick=${async () => { if (!confirm('Download only vouchers not yet sent and mark them as synced?')) return; await openFile(`/api/tally/export?pending=1&mark=1`, 'tally-pending.xml'); setTimeout(() => st.reload(), 1500); }}>Pending only & mark synced</${Btn}></div>
      <h4 class="mt">Option B — Automatic sync (Tally bridge)</h4><p class="muted small">Install the small bridge on the computer where Tally is open. Every few minutes it posts new invoices & receipts into Tally and copies Tally customers & stock items into the CRM. Tally must be open with port 9000 enabled.</p>
      <div class="row gap wrap"><a class="btn b-ghost" href="/static/downloads/tally-bridge.zip" download><${Ic} n="download" s=${15}/> Download Tally bridge</a><span class="small">Tally key: <code>${d.key}</code></span><button class="btn b-ghost sm" onClick=${() => { navigator.clipboard && navigator.clipboard.writeText(d.key); toast('Key copied'); }}>Copy</button><button class="btn b-ghost sm" onClick=${async () => { if (confirm('Create a new key? The old bridge stops until you update its config.')) { await api('/api/tally/new-key', { body: {} }); st.reload(); } }}>New key</button></div>
      <label class="chk mt"><input type="checkbox" checked=${v.tally_auto === '1'} onChange=${(e) => setV(x => ({ ...x, tally_auto: e.target.checked ? '1' : '0' }))}/> <b>Auto-sync vouchers to Tally</b> (optional — off = nothing is sent)</label>
      <label class="chk"><input type="checkbox" checked=${v.tally_pull_masters !== '0'} onChange=${(e) => setV(x => ({ ...x, tally_pull_masters: e.target.checked ? '1' : '0' }))}/> Import customers & stock items from Tally every hour</label>
      <div class="form2">${L('tally_from_date', 'Sync vouchers dated from (YYYY-MM-DD)', today.slice(0, 8) + '01')}${L('tally_interval_min', 'Check every (minutes)', '5')}</div>`}<//></div>
    <div class="card pad"><h3>2 · Import from Tally</h3><p class="muted small">In Tally open <b>List of Accounts</b> (Ledgers) or <b>Stock Items</b> → Export (Alt+E) → format XML → import the file here. Excel/CSV also works (save Excel as CSV with columns like Ledger Name, GSTIN, Address, State, Mobile, Email — or Item Name, HSN, GST Rate, Unit, Qty, Rate).</p>
      <div class="row gap wrap"><label class="btn b-ghost filebtn"><${Ic} n="user" s=${15}/> Import customer masters<input type="file" hidden accept=".xml,.csv,text/xml,text/csv" onChange=${(e) => e.target.files[0] && doImport(e.target.files[0], 'customers')}/></label>
        <label class="btn b-ghost filebtn"><${Ic} n="box" s=${15}/> Import stock items<input type="file" hidden accept=".xml,.csv,text/xml,text/csv" onChange=${(e) => e.target.files[0] && doImport(e.target.files[0], 'items')}/></label></div>
      <label class="chk"><input type="checkbox" checked=${!!v._upd} onChange=${(e) => setV(x => ({ ...x, _upd: e.target.checked }))}/> Also overwrite current stock quantity with Tally quantity</label>
      ${imp && html`<p class="t-green small">✓ Customers: ${imp.customers_added} added, ${imp.customers_updated} updated · Stock items: ${imp.items_added} added, ${imp.items_updated} updated${imp.skipped ? ` · ${imp.skipped} other ledgers skipped` : ''}</p>`}
      <p class="muted small">New stock items come in as <b>hidden</b> on the website — add photos & publish them from Admin → Products.</p></div>
  </div><div class="col-stack">
    <div class="card pad"><h3>Tally names (must match your Tally exactly)</h3><div class="form2">
      ${L('tally_company', 'Company name in Tally', 'IT Paradise 2026-27')}${L('tally_debtors_group', 'Customer group', 'Sundry Debtors')}
      ${L('tally_sales_ledger', 'Sales ledger (goods)', 'Sales')}${L('tally_service_ledger', 'Sales ledger (services)', 'Service Income')}
      ${L('tally_cgst_ledger', 'CGST ledger', 'CGST')}${L('tally_sgst_ledger', 'SGST ledger', 'SGST')}${L('tally_igst_ledger', 'IGST ledger', 'IGST')}${L('tally_round_ledger', 'Round-off ledger', 'Round Off')}
      ${L('tally_receipt_ledger', 'Bank ledger (UPI / card / NEFT)', 'Bank')}${L('tally_cash_ledger', 'Cash ledger', 'Cash')}
      ${L('tally_sales_vchtype', 'Voucher type for GST invoice', 'Sales')}${L('tally_bos_vchtype', 'Voucher type for bill of supply', 'Sales')}</div>
      <div class="savebar"><${Btn} onClick=${save}>Save Tally settings</${Btn}></div></div></div></div>`;
}
