// Website admin panel API (owner only): products, categories, brands, sectors, banners, pages, gallery, settings, media
const express = require('express');
const multer = require('multer');
const { q, one, getSettings, setSetting } = require('../db');
const { authenticate, allow, audit, hash } = require('../auth');
const SKU = require('../sku');

const r = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } });
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
r.use(authenticate, allow('owner'));

const slugify = (s) => String(s || '').toLowerCase().replace(/[″"']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
const arr = (v) => Array.isArray(v) ? v : String(v || '').split('\n').map(x => x.trim()).filter(Boolean);

r.post('/media', upload.array('files', 20), h(async (req, res) => {
  const ids = [];
  const priv = req.query.private === '1';
  for (const f of req.files || []) { const o = await require('../media').optimise(f.buffer, f.mimetype); ids.push((await one('INSERT INTO media(filename,mime,data,private,width,height) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [f.originalname, o.mime, o.buf, priv, o.width || null, o.height || null])).id); }
  res.json({ ids });
}));

r.get('/texts', h(async (req, res) => { const T = require('../texts'); res.json({ groups: T.extract(), overrides: await T.overrides() }); }));
r.put('/texts', h(async (req, res) => {
  const map = {}; for (const [k, v] of Object.entries(req.body.overrides || {})) if (typeof v === 'string' && v.trim() !== '' && v !== k) map[k] = v;
  await setSetting('site_texts', JSON.stringify(map)); await audit(req, 'update', 'site_texts', 'all', { count: Object.keys(map).length }); res.json({ ok: true, count: Object.keys(map).length });
}));
r.get('/menu-defaults', (req, res) => { const M = require('../menu'); res.json({ drops: M.DROP_DEFAULT, icons: M.MENU_ICONS }); });
// Products
r.get('/products', h(async (req, res) => res.json(await q(`SELECT p.*, c.name category, b.name brand FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN brands b ON b.id=p.brand_id ORDER BY p.id DESC`))));
r.get('/products/:id', h(async (req, res) => { const p = await one('SELECT * FROM products WHERE id=$1', [req.params.id]); if (p) p.maps = await q('SELECT kind, ref FROM product_maps WHERE product_id=$1 ORDER BY kind, ref', [p.id]); res.json(p); }));
// Product ↔ category / solution sector / project mapping
const mapRow = `p.id, p.name, p.sku, p.price, p.image_ids, p.published`;
r.get('/maps', h(async (req, res) => {
  const { kind, ref } = req.query; if (!kind || !ref) return res.status(400).json({ error: 'kind & ref required' });
  const main = kind === 'category' ? await q(`SELECT ${mapRow} FROM products p WHERE p.category_id=$1 ORDER BY p.name`, [+ref]) : [];
  const extra = await q(`SELECT ${mapRow}, pm.sort FROM product_maps pm JOIN products p ON p.id=pm.product_id WHERE pm.kind=$1 AND pm.ref=$2 ORDER BY pm.sort, p.name`, [kind, String(ref)]);
  res.json({ main, extra });
}));
r.post('/maps', h(async (req, res) => {
  const { kind, ref } = req.body; const ids = (req.body.product_ids || [req.body.product_id]).map(Number).filter(Boolean);
  if (!['category', 'sector', 'project'].includes(kind) || !ref) return res.status(400).json({ error: 'Bad mapping' });
  for (const id of ids) await q('INSERT INTO product_maps(product_id,kind,ref) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [id, kind, String(ref)]);
  res.json({ ok: true, added: ids.length });
}));
r.post('/maps/remove', h(async (req, res) => { await q('DELETE FROM product_maps WHERE product_id=$1 AND kind=$2 AND ref=$3', [+req.body.product_id, req.body.kind, String(req.body.ref)]); res.json({ ok: true }); }));
r.post('/maps/move', h(async (req, res) => { // make this category the product's main category
  const pid = +req.body.product_id, cid = +req.body.ref; const cur = await one('SELECT category_id FROM products WHERE id=$1', [pid]);
  await q('UPDATE products SET category_id=$2 WHERE id=$1', [pid, cid]);
  await q(`DELETE FROM product_maps WHERE product_id=$1 AND kind='category' AND ref=$2`, [pid, String(cid)]);
  if (cur && cur.category_id && cur.category_id !== cid) await q(`INSERT INTO product_maps(product_id,kind,ref) VALUES($1,'category',$2) ON CONFLICT DO NOTHING`, [pid, String(cur.category_id)]);
  res.json({ ok: true });
}));
async function saveProduct(d, id) {
  const p = await saveProductCore(d, id);
  if (p && Array.isArray(d.maps)) {
    await q('DELETE FROM product_maps WHERE product_id=$1', [p.id]);
    for (const m of d.maps) if (m && ['category', 'sector', 'project'].includes(m.kind) && m.ref && !(m.kind === 'category' && +m.ref === +p.category_id))
      await q('INSERT INTO product_maps(product_id,kind,ref) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [p.id, m.kind, String(m.ref)]);
  }
  return p;
}
async function saveProductCore(d, id) {
  const slug = slugify(d.slug || d.name);
  if (id && (!d.sku || !String(d.sku).trim())) { const cur = await one('SELECT sku FROM products WHERE id=$1', [id]); if (cur && cur.sku) d.sku = cur.sku; } // never lose an assigned SKU
  if (!d.sku || !String(d.sku).trim()) d.sku = await SKU.nextSku(d); // auto only when blank — never regenerated on edit
  else { d.sku = SKU.normalize(d.sku); await SKU.assertUnique(d.sku, id ? +id : null); }
  const vals = [slug, d.name, d.sku || null, d.model || null, d.category_id || null, d.subtype || null, d.brand_id || null, d.art || null,
    (d.image_ids || []).map(Number), +d.price || 0, +d.mrp || 0, +d.buy_price || 0, d.gst_rate === '' || d.gst_rate == null ? 18 : +d.gst_rate, d.hsn || null,
    arr(d.highlights), JSON.stringify(d.specs || []), d.description || null, JSON.stringify(d.faq || []), +d.warranty_months || 12,
    +d.min_stock || 0, !!d.best_seller, d.published !== false, d.serial_tracked !== false, d.meta_title || null, d.meta_desc || null, (d.related || []).map(Number),
    +d.dealer_price || 0, d.datasheet_id || null, d.feature_code || null, d.unit || 'Nos', d.sku_cat || null,
    JSON.stringify((d.links || []).filter(l => l && l.url).map(l => ({ label: String(l.label || 'View').slice(0, 60), url: String(l.url).trim(), show: l.show !== false })))];
  if (id) return one(`UPDATE products SET slug=$1,name=$2,sku=$3,model=$4,category_id=$5,subtype=$6,brand_id=$7,art=$8,image_ids=$9,price=$10,mrp=$11,buy_price=$12,gst_rate=$13,hsn=$14,
    highlights=$15,specs=$16,description=$17,faq=$18,warranty_months=$19,min_stock=$20,best_seller=$21,published=$22,serial_tracked=$23,meta_title=$24,meta_desc=$25,related=$26,dealer_price=$27,datasheet_id=$28,feature_code=$29,unit=$30,sku_cat=$31,links=$32,updated_at=now() WHERE id=$33 RETURNING *`, [...vals, id]);
  return one(`INSERT INTO products(slug,name,sku,model,category_id,subtype,brand_id,art,image_ids,price,mrp,buy_price,gst_rate,hsn,highlights,specs,description,faq,warranty_months,min_stock,best_seller,published,serial_tracked,meta_title,meta_desc,related,dealer_price,datasheet_id,feature_code,unit,sku_cat,links,stock)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33) RETURNING *`, [...vals, +d.stock || 0]);
}
r.get('/sku-meta', h(async (req, res) => { const st = await getSettings(); res.json({ pattern: st.sku_pattern || 'ITP-{CAT}-{BRAND}-{SEQ}', categories: SKU.SKU_CATEGORIES }); }));
r.post('/products/sku-preview', h(async (req, res) => res.json({ sku: await SKU.previewSku(req.body) })));
// Generate SKUs for products that have none (existing SKUs are never changed)
r.post('/products/sku-generate', h(async (req, res) => {
  const rows = await q(`SELECT id,category_id,subtype,brand_id,sku_cat FROM products WHERE sku IS NULL OR sku='' ORDER BY id`);
  for (const p of rows) await q('UPDATE products SET sku=$2 WHERE id=$1', [p.id, await SKU.nextSku(p)]);
  await audit(req, 'sku_generate', 'product', null, { count: rows.length });
  res.json({ updated: rows.length });
}));
// One-time: renumber ALL products to the ITP standard (for the go-live; old demo SKUs are replaced, quote packages updated)
r.post('/products/sku-standardize', h(async (req, res) => {
  if (req.body.confirm !== 'RENUMBER') return res.status(400).json({ error: 'Confirmation missing' });
  const rows = await q('SELECT id,sku,category_id,subtype,brand_id,sku_cat FROM products ORDER BY category_id, subtype, id');
  await q(`UPDATE products SET sku=NULL`); await q(`INSERT INTO counters(name,value) VALUES('SKU',0) ON CONFLICT(name) DO UPDATE SET value=0`);
  const map = {};
  for (const p of rows) { const n = await SKU.nextSku(p); map[p.sku] = n; await q('UPDATE products SET sku=$2 WHERE id=$1', [p.id, n]); }
  for (const t of await q('SELECT id, items FROM quote_templates')) await q('UPDATE quote_templates SET items=$2 WHERE id=$1', [t.id, JSON.stringify((t.items || []).map(i => i.sku && map[i.sku] ? { ...i, sku: map[i.sku] } : i))]);
  await audit(req, 'sku_standardize', 'product', null, { count: rows.length });
  res.json({ updated: rows.length });
}));
r.post('/products', h(async (req, res) => { const p = await saveProduct(req.body); await audit(req, 'create', 'product', p.id); res.json(p); }));
r.put('/products/:id', h(async (req, res) => { const p = await saveProduct(req.body, req.params.id); await audit(req, 'update', 'product', p.id); res.json(p); }));
r.delete('/products/:id', h(async (req, res) => {
  const used = await one('SELECT 1 FROM order_items WHERE product_id=$1 UNION SELECT 1 FROM quotation_items WHERE product_id=$1 LIMIT 1', [req.params.id]);
  if (used) { await q('UPDATE products SET published=false WHERE id=$1', [req.params.id]); return res.json({ ok: true, unpublished: true }); }
  await q('DELETE FROM products WHERE id=$1', [req.params.id]); await audit(req, 'delete', 'product', req.params.id); res.json({ ok: true });
}));
// Bulk CSV import: name,category_slug,price,mrp,buy_price,sku,stock,min_stock,highlights(|),description
r.post('/products/import', express.text({ type: '*/*', limit: '5mb' }), h(async (req, res) => {
  const lines = String(req.body || '').split(/\r?\n/).filter(Boolean);
  const head = lines.shift().split(',').map(s => s.trim().toLowerCase());
  let n = 0;
  for (const line of lines) {
    const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map(c => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"'));
    const o = Object.fromEntries(head.map((k, i) => [k, (cells[i] || '').trim()]));
    if (!o.name) continue;
    const cat = o.category_slug ? await one('SELECT id FROM categories WHERE slug=$1', [o.category_slug]) : null;
    const ex = await one('SELECT id FROM products WHERE slug=$1 OR (sku IS NOT NULL AND sku=$2)', [slugify(o.name), o.sku || '__']);
    await saveProduct({ ...o, category_id: cat && cat.id, highlights: (o.highlights || '').split('|') }, ex && ex.id);
    n++;
  }
  res.json({ imported: n });
}));

// Categories / brands / sectors / banners / gallery — simple CRUD
const simple = {
  categories: ['slug', 'name', 'blurb', 'icon', 'subtypes', 'sort', 'code', 'intro', 'banner_id', 'video_id', 'video_url', 'subtype_codes', 'image_id'],
  brands: ['name', 'slug', 'code', 'logo_id', 'about', 'sort'],
  reviews: ['author', 'rating', 'text', 'review_date', 'photo_url', 'source', 'show', 'sort', 'company', 'designation', 'photo_id', 'logo_id', 'video_url', 'project'],
  sectors: ['slug', 'name', 'icon', 'headline', 'intro', 'packages', 'sort'],
  banners: ['title', 'subtitle', 'image_id', 'link', 'active', 'sort', 'video_id', 'video_url', 'category_id', 'mobile_image_id', 'button'],
  gallery: ['image_id', 'caption', 'sort'],
};
const JSON_COLS = { packages: () => [], subtype_codes: () => ({}) };
for (const [t, cols] of Object.entries(simple)) {
  r.get(`/${t}`, h(async (req, res) => res.json(await q(`SELECT * FROM ${t} ORDER BY ${cols.includes('sort') ? 'sort,' : ''}id`))));
  r.post(`/${t}`, h(async (req, res) => {
    const d = { ...req.body }; if (cols.includes('slug')) d.slug = slugify(d.slug || d.name);
    if (t === 'brands' && !d.code) d.code = SKU.brandCodeFor(d.name);
    if (cols.includes('slug') && !d.slug) d.slug = slugify(d.name);
    const v = cols.map(c => JSON_COLS[c] ? JSON.stringify(d[c] || JSON_COLS[c]()) : (d[c] === '' ? null : d[c]));
    res.json(await one(`INSERT INTO ${t}(${cols.join(',')}) VALUES(${cols.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`, v));
  }));
  r.put(`/${t}/:id`, h(async (req, res) => {
    const d = req.body; const set = [], p = [req.params.id];
    if (cols.includes('slug') && 'slug' in d) d.slug = slugify(d.slug || d.name);
    for (const c of cols) if (c in d) { p.push(JSON_COLS[c] ? JSON.stringify(d[c] || JSON_COLS[c]()) : (d[c] === '' ? null : d[c])); set.push(`${c}=$${p.length}`); }
    res.json(await one(`UPDATE ${t} SET ${set.join(',')} WHERE id=$1 RETURNING *`, p));
  }));
  r.delete(`/${t}/:id`, h(async (req, res) => { await q(`DELETE FROM ${t} WHERE id=$1`, [req.params.id]); res.json({ ok: true }); }));
}

// Pages (about, privacy, terms, warranty, amc-plans)
r.get('/pages', h(async (req, res) => res.json(await q('SELECT * FROM pages ORDER BY slug'))));
r.put('/pages/:slug', h(async (req, res) => res.json(await one(`INSERT INTO pages(slug,title,body,meta_title,meta_desc) VALUES($1,$2,$3,$4,$5)
  ON CONFLICT(slug) DO UPDATE SET title=$2, body=$3, meta_title=$4, meta_desc=$5, updated_at=now() RETURNING *`, [req.params.slug, req.body.title, req.body.body, req.body.meta_title, req.body.meta_desc]))));

// Settings — secrets are write-only (masked on read)
const SECRET_KEYS = ['google_places_key', 'removebg_key', 'wa_token', 'meta_app_secret', 'meta_page_token', 'indiamart_key', 'smtp_pass', 'imap_pass', 'webhook_key'];
r.get('/settings', h(async (req, res) => {
  const s = await getSettings(true);
  const out = {};
  for (const [k, v] of Object.entries(s)) out[k] = SECRET_KEYS.includes(k) && v ? (k === 'webhook_key' ? v : '••••' + v.slice(-4)) : v;
  res.json(out);
}));
r.put('/settings', h(async (req, res) => {
  for (const [k, v] of Object.entries(req.body || {})) {
    if (SECRET_KEYS.includes(k) && String(v).startsWith('••••')) continue;
    await setSetting(k, v);
  }
  await audit(req, 'update', 'settings', null, Object.keys(req.body || {}));
  res.json({ ok: true });
}));
r.post('/settings/test-whatsapp', h(async (req, res) => {
  const { sendWhatsApp } = require('../notify');
  res.json(await sendWhatsApp(req.body.phone, req.body.template ? { template: req.body.template } : { text: req.body.text || 'Test message from IT Paradise CRM ✅' }, { userId: req.user.id }));
}));

r.post('/removebg/:id', h(async (req, res) => {
  const s = await getSettings();
  if (!s.removebg_key) return res.status(400).json({ error: 'Add a remove.bg API key in Appearance first' });
  const m = await one('SELECT filename,mime,data FROM media WHERE id=$1', [req.params.id]);
  if (!m) return res.status(404).json({ error: 'Image not found' });
  const fd = new FormData(); fd.append('image_file', new Blob([m.data], { type: m.mime || 'image/jpeg' }), m.filename || 'image.jpg'); fd.append('size', 'auto'); fd.append('crop', 'true');
  const r = await fetch('https://api.remove.bg/v1.0/removebg', { method: 'POST', headers: { 'X-Api-Key': s.removebg_key }, body: fd });
  if (!r.ok) { const j = await r.json().catch(() => ({})); return res.status(400).json({ error: (j.errors && j.errors[0] && j.errors[0].title) || 'remove.bg failed' }); }
  const buf = Buffer.from(await r.arrayBuffer());
  const n = await one('INSERT INTO media(filename,mime,data) VALUES($1,$2,$3) RETURNING id', [(m.filename || 'image').replace(/\.\w+$/, '') + '-nobg.png', 'image/png', buf]);
  res.json({ id: n.id });
}));
r.get('/enquiries', h(async (req, res) => {
  const rows = await q(`SELECT l.id,l.name,l.phone,l.need,l.stage,l.source_detail,l.created_at,u.name owner FROM leads l LEFT JOIN users u ON u.id=l.owner_id WHERE l.source='website' ORDER BY l.id DESC LIMIT 200`);
  const k = await one(`SELECT count(*)::int week, count(*) FILTER (WHERE source_detail ILIKE 'Quote list%')::int quotes FROM leads WHERE source='website' AND created_at > now()-interval '7 days'`);
  res.json({ rows, ...k });
}));
r.post('/clear-demo', h(async (req, res) => { await require('../seed').clearDemo(); await audit(req, 'clear', 'demo_data'); res.json({ ok: true }); }));

// ---------- Google reviews (selected reviews shown on the website) ----------
r.post('/reviews/fetch-google', h(async (req, res) => {
  const s = await getSettings(true);
  if (!s.google_places_key || !s.google_place_id) return res.status(400).json({ error: 'Add Google Places API key and Place ID first (Reviews → Google settings)' });
  const r2 = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(s.google_place_id)}?languageCode=en`, { headers: { 'X-Goog-Api-Key': s.google_places_key, 'X-Goog-FieldMask': 'rating,userRatingCount,reviews' } });
  const j = await r2.json().catch(() => ({}));
  if (!r2.ok) return res.status(400).json({ error: (j.error && j.error.message) || 'Google request failed' });
  let added = 0;
  for (const rv of j.reviews || []) {
    const ext = rv.name || (rv.authorAttribution && rv.authorAttribution.displayName + rv.publishTime);
    const x = await one(`INSERT INTO reviews(author,rating,text,review_date,photo_url,source,ext_id,show) VALUES($1,$2,$3,$4,$5,'google',$6,false)
      ON CONFLICT(ext_id) DO NOTHING RETURNING id`, [(rv.authorAttribution || {}).displayName || 'Google user', rv.rating || 5, (rv.originalText || rv.text || {}).text || '', rv.relativePublishTimeDescription || (rv.publishTime || '').slice(0, 10), (rv.authorAttribution || {}).photoUri || null, ext]);
    if (x) added++;
  }
  if (j.rating) { await setSetting('google_rating', j.rating); await setSetting('google_rating_count', j.userRatingCount || ''); }
  res.json({ added, rating: j.rating, count: j.userRatingCount, note: 'Google API returns the 5 most relevant reviews. New ones are hidden until you tick “Show”.' });
}));

// ---------- Ready-made logo designs (theme colours) ----------
r.post('/logo-design', h(async (req, res) => {
  const name = String(req.body.name || '').replace(/[^a-z]/g, '');
  const file = require('path').join(__dirname, '../../public/img/logos', name + '.svg');
  if (!require('fs').existsSync(file)) return res.status(404).json({ error: 'Design not found' });
  const svg = require('fs').readFileSync(file);
  let png = null; try { png = await require('sharp')(svg, { density: 300 }).resize(512, 512).png().toBuffer(); } catch (e) { }
  const m = await one('INSERT INTO media(filename,mime,data) VALUES($1,$2,$3) RETURNING id', [name + '.png', 'image/png', png || svg]);
  const cur = await getSettings(); await setSetting('logo_icon_id', String(m.id)); if (!cur.logo_id) await setSetting('logo_id', String(m.id)); await setSetting('logo_type', 'icon_name'); await setSetting('logo_show_text', '1');
  await audit(req, 'logo_design', 'settings', null, { name });
  res.json({ logo_id: m.id });
}));

// ---------- Dealers ----------
r.get('/dealers', h(async (req, res) => res.json(await q(`SELECT d.id,d.firm,d.name,d.phone,d.email,d.gstin,d.city,d.address,d.status,d.payment_terms,d.notes,d.customer_id,d.last_login,d.created_at,
  (SELECT count(*)::int FROM orders o WHERE o.dealer_id=d.id) orders, (SELECT coalesce(sum(total),0) FROM orders o WHERE o.dealer_id=d.id AND o.status<>'cancelled') business FROM dealers d ORDER BY d.status='pending' DESC, d.id DESC`))));
r.put('/dealers/:id', h(async (req, res) => {
  const d = req.body; const cur = await one('SELECT * FROM dealers WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  let customer = cur.customer_id;
  if (d.status === 'approved' && !customer) {
    customer = (await one(`INSERT INTO customers(name,company,contact_person,phone,email,city,address,gstin,type) VALUES($1,$1,$2,$3,$4,$5,$6,$7,'dealer') RETURNING id`, [cur.firm, cur.name, cur.phone, cur.email, cur.city, cur.address, cur.gstin])).id;
  }
  const u = await one(`UPDATE dealers SET status=coalesce($2,status), payment_terms=coalesce($3,payment_terms), notes=coalesce($4,notes), customer_id=$5, firm=coalesce($6,firm), gstin=coalesce($7,gstin) WHERE id=$1 RETURNING id,firm,status`, [cur.id, d.status || null, d.payment_terms || null, d.notes, customer, d.firm || null, d.gstin || null]);
  if (d.password) await q('UPDATE dealers SET password_hash=$2 WHERE id=$1', [cur.id, await hash(String(d.password))]);
  if (d.status === 'approved' && cur.status !== 'approved' && cur.email) {
    const s = await getSettings(); const url = `${(s.public_url || '').replace(/\/$/, '')}/dealer/login`;
    require('../notify').customerEmail('dealer', cur.email, `Your dealer account is approved — ${s.company_name || 'IT Paradise'}`, `Dear ${cur.name || cur.firm},\n\nYour dealer account for ${cur.firm} is now approved. Log in to see dealer prices and place orders online: ${url}\n\nLogin email: ${cur.email}\n\nRegards,\n${s.company_name || 'IT Paradise'}`, null, { button: { label: 'Dealer login', url } }).catch(() => {});
  }
  if (d.status === 'approved' && cur.status !== 'approved' && cur.phone) {
    const { sendWhatsApp } = require('../notify'); const s = await getSettings();
    sendWhatsApp(cur.phone, { text: `Namaste ${cur.name || cur.firm} ji 🙏 Your dealer account with ${s.company_name || 'IT Paradise'} is approved. Login to see dealer prices and place orders: ${(s.public_url || '')}/dealer/login` }).catch(() => {});
  }
  await audit(req, 'update', 'dealer', cur.id, { status: d.status });
  res.json(u);
}));
r.delete('/dealers/:id', h(async (req, res) => {
  const cur = await one('SELECT id, firm FROM dealers WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  await q('UPDATE orders SET dealer_id=NULL WHERE dealer_id=$1', [cur.id]);
  await q('UPDATE quotations SET dealer_id=NULL WHERE dealer_id=$1', [cur.id]);
  await q('DELETE FROM dealers WHERE id=$1', [cur.id]);
  await audit(req, 'delete', 'dealer', cur.id, { firm: cur.firm });
  res.json({ ok: true });
}));
r.post('/dealers', h(async (req, res) => {
  const d = req.body; if (!d.firm || !d.email || !d.password) return res.status(400).json({ error: 'Firm, email and password required' });
  res.json(await one(`INSERT INTO dealers(firm,name,phone,email,password_hash,gstin,city,address,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'pending') RETURNING id`,
    [d.firm, d.name, require('../notify').normPhone(d.phone), String(d.email).toLowerCase().trim(), await hash(String(d.password)), d.gstin, d.city, d.address]));
}));

// ---------- PDF catalogue ----------
r.get('/catalogue', h(async (req, res) => require('../catalogue').cataloguePdf(res, { category: req.query.category || 'all', price: req.query.price || 'retail' })));

module.exports = r;
