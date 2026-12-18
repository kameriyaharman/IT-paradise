// Public website (server-rendered, SEO-friendly URLs)
const express = require('express');
const { q, one, getSettings } = require('../db');
const { art } = require('../art');
const { icon } = require('../icons');
const pdf = require('../pdf');
const D = require('../dealer');
const { cataloguePdf } = require('../catalogue');
const NAV_DEFAULT = [{ label: 'Home', url: '/', kind: 'link', on: true }, { label: 'Products', url: '/products', kind: 'products', on: true }, { label: 'Solutions', url: '/solutions', kind: 'solutions', on: true }, { label: 'Brands', url: '/brands', kind: 'brands', on: true }, { label: 'About Us', url: '/about', kind: 'about', on: true }, { label: 'Support', url: '/support', kind: 'support', on: true }, { label: 'Contact', url: '/contact', kind: 'link', on: true }];

const r = express.Router();
const projSlug = (pj) => String(pj.slug || pj.t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const DEFAULT_SECTIONS = [{ k: 'banners', on: true }, { k: 'categories', on: true }, { k: 'industries', on: true }, { k: 'best', on: true }, { k: 'testimonials', on: true }, { k: 'reviews', on: true }, { k: 'how', on: true }, { k: 'quote', on: true }];
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const inr = (n) => Number(n || 0).toLocaleString('en-IN');

async function base(req) {
  const s = await getSettings();
  const categories = await q(`SELECT c.*, (SELECT count(*) FROM products p WHERE (p.category_id=c.id OR EXISTS(SELECT 1 FROM product_maps pm WHERE pm.product_id=p.id AND pm.kind='category' AND pm.ref=c.id::text)) AND p.published)::int count FROM categories c ORDER BY sort`);
  const sectors = await q('SELECT slug,name,icon,headline,packages FROM sectors ORDER BY sort');
  const projCounts = Object.fromEntries((await q(`SELECT pm.ref, count(*)::int n FROM product_maps pm JOIN products p ON p.id=pm.product_id AND p.published WHERE pm.kind='project' GROUP BY pm.ref`)).map(x => [x.ref, x.n]));
  const J = (v, d) => { try { return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const wa = (s.phone_whatsapp || s.phone_sales || '').replace(/\D/g, '');
  const dealer = await D.getDealer(req);
  const brandsNav = await q('SELECT b.name, b.slug FROM brands b WHERE EXISTS (SELECT 1 FROM products p WHERE p.brand_id=b.id AND p.published) ORDER BY b.sort, b.name LIMIT 40');
  const pages = await q('SELECT slug,title FROM pages ORDER BY slug');
  const dealerOn = dealer && !dealer.pending;
  return {
    dealer: dealerOn ? dealer : null, dealerPending: dealer && dealer.pending ? dealer : null, dealerEnabled: s.dealer_enabled !== '0',
    priceOf: (p) => dealerOn && +p.dealer_price > 0 ? +p.dealer_price : +p.price,
    nav: require('../menu').withDrops(J(s.nav_menu, NAV_DEFAULT).filter(x => x.on !== false), { dealerEnabled: s.dealer_enabled !== '0', dealer: dealerOn }), brandsNav, pagesNav: pages,
    layout: { header: s.layout_header || 'classic', width: s.layout_width || 'boxed', cols: s.layout_cols || '5', cards: s.layout_cards || 'shadow', radius: s.layout_radius || 'rounded', footer: s.layout_footer || 'dark', topbar: s.layout_topbar !== '0', catbar: s.layout_catbar !== '0' },
    logoH: +s.logo_height || 44, logoHm: +s.logo_height_mobile || 34,
    s, categories, sectors, art, icon, inr, path: req.path,
    theme: { primary: s.theme_primary || '#1E9BE0', secondary: s.theme_secondary || '#1373C9', navy: s.theme_navy || '#0B1F44', font: s.heading_font || 'Poppins', bodyFont: s.body_font || 'Poppins' },
    logoUrl: s.logo_id ? '/media/' + s.logo_id : '/static/img/logo.svg', logoText: s.logo_show_text !== '0',
    logo: (() => { const full = s.logo_id ? '/media/' + s.logo_id : (s.logo_icon_id ? '/media/' + s.logo_icon_id : '/static/img/logo.svg'); const icon = s.logo_icon_id ? '/media/' + s.logo_icon_id : full;
      const T = ['full', 'icon_name', 'icon', 'name']; const type = T.includes(s.logo_type) ? s.logo_type : (s.logo_show_text === '0' ? 'full' : 'icon_name');
      const esc = (x) => String(x || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
      return { full, icon, nameImg: s.logo_name_id ? '/media/' + s.logo_name_id : null, type, mobile: T.includes(s.logo_type_mobile) ? s.logo_type_mobile : null, footer: T.includes(s.logo_type_footer) ? s.logo_type_footer : null,
        name: esc(s.company_name || 'IT PARADISE'), tagline: esc(s.logo_tagline || 'TECHNOLOGY. INTEGRATED.') }; })(),
    homeSections: J(s.home_sections, DEFAULT_SECTIONS), projects: J(s.project_solutions, []).map(pj => ({ ...pj, slug: projSlug(pj), nprod: projCounts[projSlug(pj)] || 0 })),
    waNum: wa.length === 10 ? '91' + wa : wa,
    canonical: (s.public_url || '') + req.path,
    img: (p, cls) => { if (!(p.image_ids && p.image_ids.length)) return art(p.art, cls); const i = p.image_ids[0]; const big = cls === 'big';
      return `<img class="art ${cls || ''}" src="/media/${i}?w=${big ? 960 : 480}" srcset="/media/${i}?w=${big ? 640 : 320} ${big ? 640 : 320}w, /media/${i}?w=${big ? 960 : 480} ${big ? 960 : 480}w, /media/${i}?w=${big ? 1600 : 800} ${big ? 1600 : 800}w" sizes="${big ? '(max-width:900px) 100vw, 600px' : '(max-width:600px) 50vw, 260px'}" data-full="/media/${i}" alt="${String(p.name).replace(/"/g, '&quot;')}" ${big ? '' : 'loading="lazy"'}>`; },
    mimg: (id, w) => `/media/${id}?w=${w}`,
  };
}
const card = `p.id,p.slug,p.name,p.price,p.mrp,p.dealer_price,p.sku,p.art,p.image_ids,p.best_seller,p.stock,c.name cat,c.slug cslug`;

r.get('/', h(async (req, res) => {
  const b = await base(req);
  const best = await q(`SELECT ${card} FROM products p JOIN categories c ON c.id=p.category_id WHERE p.published AND p.best_seller ORDER BY c.sort, p.id LIMIT 10`);
  const banners = await q('SELECT bn.*, c.slug cslug, c.name cname, c.icon cicon FROM banners bn LEFT JOIN categories c ON c.id=bn.category_id WHERE bn.active ORDER BY bn.sort, bn.id');
  const reviews = await q(`SELECT * FROM reviews WHERE show AND source<>'testimonial' ORDER BY sort, id DESC LIMIT 12`);
  const testimonials = await q(`SELECT * FROM reviews WHERE show AND source='testimonial' ORDER BY sort, id DESC LIMIT 12`);
  res.render('home', { ...b, best, banners, reviews, testimonials, title: `${b.s.company_name || 'IT PARADISE'} — Computers, CCTV, Networking & Security in Bhilwara`, desc: 'One partner for computing, security, networking, attendance, power and display — supplied, integrated and supported in Bhilwara, Rajasthan since 2006.' });
}));

async function listing(req, res, cat, brand) {
  const b = await base(req);
  const w = ['p.published'], p = [];
  const add = (sql, v) => { p.push(v); w.push(sql.split('?').join('$' + p.length)); };
  if (cat) { p.push(cat.id); w.push(`(p.category_id=$${p.length} OR EXISTS(SELECT 1 FROM product_maps pm WHERE pm.product_id=p.id AND pm.kind='category' AND pm.ref=$${p.length}::text))`); }
  if (req.query.type) add('p.subtype=?', req.query.type);
  if (brand) add('p.brand_id=?', brand.id);
  else if (req.query.brand) add('p.brand_id=?', +req.query.brand);
  if (req.query.q) add(`(p.name ILIKE ? OR p.description ILIKE ? OR c.name ILIKE ? OR p.subtype ILIKE ? OR array_to_string(p.highlights,' ') ILIKE ?)`, `%${req.query.q}%`);
  if (req.query.min) add('p.price>=?', +req.query.min);
  if (req.query.max) add('p.price<=?', +req.query.max);
  if (req.query.spec) add(`(array_to_string(p.highlights,' ') ILIKE ? OR p.name ILIKE ?)`, `%${req.query.spec}%`);
  const sort = { new: 'p.id DESC', price: 'p.price=0, p.price ASC', 'price-desc': 'p.price DESC' }[req.query.sort] || 'p.best_seller DESC, p.id';
  const per = 12, page = Math.max(1, +req.query.page || 1);
  const total = (await one(`SELECT count(*)::int n FROM products p JOIN categories c ON c.id=p.category_id WHERE ${w.join(' AND ')}`, p)).n;
  const items = await q(`SELECT ${card} FROM products p JOIN categories c ON c.id=p.category_id WHERE ${w.join(' AND ')} ORDER BY ${sort} LIMIT ${per} OFFSET ${(page - 1) * per}`, p);
  const brands = await q(`SELECT DISTINCT b.id, b.name FROM brands b JOIN products p ON p.brand_id=b.id ${cat ? `WHERE (p.category_id=${+cat.id} OR EXISTS(SELECT 1 FROM product_maps pm WHERE pm.product_id=p.id AND pm.kind='category' AND pm.ref='${+cat.id}'))` : ''} ORDER BY b.name`);
  const title = cat ? `${cat.name} — ${cat.blurb} in Bhilwara | IT Paradise` : brand ? `${brand.name} products — supply & installation in Bhilwara | IT Paradise` : req.query.q ? `Search: ${req.query.q} | IT Paradise` : 'All products | IT Paradise Bhilwara';
  const typeCounts = cat ? await q(`SELECT subtype, count(*)::int n FROM products p WHERE published AND (p.category_id=$1 OR EXISTS(SELECT 1 FROM product_maps pm WHERE pm.product_id=p.id AND pm.kind='category' AND pm.ref=$1::text)) GROUP BY subtype`, [cat.id]) : [];
  res.render('listing', { ...b, cat, brand: brand || null, typeCounts, items, total, page, pages: Math.ceil(total / per), brands, query: req.query, title, desc: cat ? `${cat.name}: ${cat.blurb}. Supply + installation available from IT Paradise, Bhilwara.` : 'Computers, CCTV, networking, attendance, UPS, printers and displays — supply + installation in Bhilwara.' });
}
r.get('/products', h((req, res) => listing(req, res, null)));
r.get('/testimonials', h(async (req, res) => {
  const b = await base(req);
  const rows = await q(`SELECT * FROM reviews WHERE show AND source='testimonial' ORDER BY sort, id DESC`);
  res.render('testimonials', { ...b, rows, title: 'Client Testimonials & References | IT Paradise', desc: 'What schools, factories, offices and hospitals say about IT Paradise — CCTV, networking, computers and AMC support.' });
}));
r.get('/categories', h(async (req, res) => {
  const b = await base(req);
  res.render('categories', { ...b, title: 'All Categories | IT Paradise', desc: 'Browse all product categories — computing, CCTV, networking, attendance, power backup, printers and displays.' });
}));
r.get('/brands/:slug', h(async (req, res, next) => {
  const brand = await one('SELECT * FROM brands WHERE slug=$1', [req.params.slug]);
  if (!brand) return next();
  return listing(req, res, null, brand);
}));
// Category catalogue PDF (public). Dealers get dealer prices.
r.get('/catalogue/:slug.pdf', h(async (req, res, next) => {
  const s = await getSettings();
  if (req.params.slug !== 'all' && !(await one('SELECT 1 FROM categories WHERE slug=$1', [req.params.slug]))) return next();
  const dealer = await D.getDealer(req);
  await cataloguePdf(res, { category: req.params.slug, price: dealer && !dealer.pending ? 'dealer' : (s.catalogue_price_public || 'retail') });
}));
r.get('/search', h((req, res) => listing(req, res, null)));
r.get('/products/:slug', h(async (req, res, next) => {
  const cat = await one('SELECT * FROM categories WHERE slug=$1', [req.params.slug]);
  if (!cat) return next();
  return listing(req, res, cat);
}));

r.get('/product/:slug', h(async (req, res, next) => {
  const b = await base(req);
  const p = await one(`SELECT p.*, c.name cat, c.slug cslug, br.name brand, br.slug brand_slug FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN brands br ON br.id=p.brand_id WHERE p.slug=$1 AND p.published`, [req.params.slug]);
  if (!p) return next();
  let together = p.related && p.related.length ? await q(`SELECT ${card} FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id = ANY($1) AND p.published`, [p.related]) : [];
  if (!together.length) together = await q(`SELECT ${card} FROM products p JOIN categories c ON c.id=p.category_id WHERE p.published AND p.category_id<>$1 AND p.best_seller LIMIT 3`, [p.category_id]);
  const similar = await q(`SELECT ${card} FROM products p JOIN categories c ON c.id=p.category_id WHERE p.published AND p.category_id=$1 AND p.id<>$2 ORDER BY p.best_seller DESC, random() LIMIT 5`, [p.category_id, p.id]);
  const off = p.mrp > p.price && p.price > 0 ? Math.round((1 - p.price / p.mrp) * 100) : 0;
  res.render('product', { ...b, p, together, similar, off, title: p.meta_title || `${p.name} | IT Paradise`, desc: p.meta_desc || (p.description || '').slice(0, 155) });
}));

r.get('/solutions', h(async (req, res) => res.redirect('/solutions/' + ((await one('SELECT slug FROM sectors ORDER BY sort LIMIT 1')) || {}).slug)));
r.get('/solutions/:slug', h(async (req, res, next) => {
  const b = await base(req);
  const sector = await one('SELECT * FROM sectors WHERE slug=$1', [req.params.slug]);
  if (!sector) return next();
  const products = await q(`SELECT ${card} FROM products p JOIN categories c ON c.id=p.category_id JOIN product_maps pm ON pm.product_id=p.id AND pm.kind='sector' AND pm.ref=$1 WHERE p.published ORDER BY pm.sort, p.best_seller DESC, p.name`, [String(sector.id)]);
  res.render('solution', { ...b, sector, products, title: `${sector.name} — ${sector.headline} | IT Paradise`, desc: sector.intro });
}));

r.get('/projects/:slug', h(async (req, res, next) => {
  const b = await base(req);
  const pj = (b.projects || []).find(x => projSlug(x) === req.params.slug);
  if (!pj) return next();
  const products = await q(`SELECT ${card} FROM products p JOIN categories c ON c.id=p.category_id JOIN product_maps pm ON pm.product_id=p.id AND pm.kind='project' AND pm.ref=$1 WHERE p.published ORDER BY pm.sort, p.best_seller DESC, p.name`, [req.params.slug]);
  res.render('project', { ...b, pj, products, title: `${pj.t} — Project solutions | IT Paradise`, desc: pj.d });
}));
r.get('/brands', h(async (req, res) => {
  const b = await base(req);
  const brands = await q(`SELECT b.*, (SELECT count(*) FROM products p WHERE p.brand_id=b.id AND p.published)::int count FROM brands b ORDER BY sort, name`);
  res.render('brands', { ...b, brands, title: 'Brands we work with | IT Paradise', desc: 'Authorised and trusted technology brands supplied and supported by IT Paradise, Bhilwara.' });
}));
r.get('/about', h(async (req, res) => {
  const b = await base(req);
  const brands = await q('SELECT * FROM brands ORDER BY sort, name LIMIT 18');
  res.render('about', { ...b, brands, title: 'About IT Paradise — Trusted Since 2006', desc: 'IT Paradise is a technology, security and system-integration partner for homes and businesses in Bhilwara, Rajasthan.' });
}));
r.get('/contact', h(async (req, res) => {
  const b = await base(req);
  res.render('contact', { ...b, title: 'Contact IT Paradise — Bhilwara', desc: 'Call, WhatsApp, email or visit IT Paradise in Bhilwara for sales, service and AMC.' });
}));
r.get('/support', h(async (req, res) => {
  const b = await base(req);
  res.render('support', { ...b, title: 'Support — request a service | IT Paradise', desc: 'Raise a service request for CCTV, computers, networking, attendance, UPS or printers. AMC plans available.' });
}));
r.get('/gallery', h(async (req, res) => {
  const b = await base(req);
  const items = await q('SELECT * FROM gallery ORDER BY sort, id DESC');
  res.render('page', { ...b, page: { title: 'Photo gallery', body: '' }, gallery: items, title: 'Photo gallery | IT Paradise', desc: 'Installations and projects by IT Paradise.' });
}));
r.get('/page/:slug', h(async (req, res, next) => {
  const b = await base(req);
  const page = await one('SELECT * FROM pages WHERE slug=$1', [req.params.slug]);
  if (!page) return next();
  res.render('page', { ...b, page, gallery: null, title: page.meta_title || `${page.title} | IT Paradise`, desc: page.meta_desc || (page.body || '').slice(0, 155) });
}));
r.get('/quote', h(async (req, res) => res.render('quote', { ...(await base(req)), title: 'My quote list | IT Paradise', desc: 'Add products to your quote list and get one combined quotation with installation.' })));
r.get('/enquiry-sent', h(async (req, res) => res.render('sent', { ...(await base(req)), title: 'Enquiry sent | IT Paradise', desc: '' })));

// Customer-facing documents
r.get(['/q/:token', '/q/:token/:file'], h(async (req, res, next) => {
  const qt = await one('SELECT * FROM quotations WHERE token=$1', [req.params.token]);
  if (!qt) return next();
  await q('UPDATE quotations SET opened_count=opened_count+1, last_opened_at=now() WHERE id=$1', [qt.id]);
  if (qt.lead_id) {
    const { addActivity } = require('../leads');
    await addActivity(qt.lead_id, 'quote', `Customer opened quotation ${qt.number} (${qt.opened_count + 1}×)`);
  }
  await pdf.quotationPdf(res, qt.id);
}));
r.get('/r/:ref', h(async (req, res, next) => {
  const [id, tail] = String(req.params.ref).split('-');
  const p = await one('SELECT * FROM payments WHERE id=$1', [+id || 0]);
  if (!p || (p.number || '').slice(-4) !== tail) return next();
  await pdf.receiptPdf(res, p.id);
}));
r.get('/track', h(async (req, res) => {
  const b = await base(req);
  let job = null, err = null;
  if (req.query.ticket) {
    const t = String(req.query.ticket).trim().toUpperCase(); const m = String(req.query.mobile || '').replace(/\D/g, '').slice(-10);
    job = await one(`SELECT j.*, u.name tech FROM jobs j LEFT JOIN users u ON u.id=j.technician_id LEFT JOIN customers c ON c.id=j.customer_id
      WHERE upper(j.number)=$1 AND ($2='' OR right(regexp_replace(coalesce(j.phone,c.phone,''),'\\D','','g'),10)=$2)`, [t, m]);
    if (!job) err = 'No ticket found for this number' + (m ? ' and mobile' : '') + '. Please check and try again.';
  }
  res.render('track', { ...b, job, err, query: req.query, title: 'Track Service Ticket | IT Paradise', desc: 'Track the status of your repair or service ticket with IT Paradise using your ticket number.' });
}));
r.get('/track/:token', h(async (req, res, next) => {
  const b = await base(req);
  const job = await one(`SELECT j.*, u.name tech FROM jobs j LEFT JOIN users u ON u.id=j.technician_id WHERE track_token=$1`, [req.params.token]);
  if (!job) return next();
  res.render('track', { ...b, job, err: null, query: {}, title: `Track ${job.number} | IT Paradise`, desc: '' });
}));
r.get('/pay/:ref', h(async (req, res, next) => {
  const b = await base(req);
  const inv = await one(`SELECT i.*, c.name cname FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id WHERE i.number=$1 OR i.order_id::text=$1`, [req.params.ref]);
  if (!inv) return next();
  const due = inv.total - inv.paid;
  const upi = b.s.upi_id ? `upi://pay?pa=${encodeURIComponent(b.s.upi_id)}&pn=${encodeURIComponent(b.s.company_name || 'IT Paradise')}&am=${Math.round(due)}&cu=INR&tn=${encodeURIComponent(inv.number)}` : null;
  res.render('pay', { ...b, inv, due, upi, title: `Pay ${inv.number} | IT Paradise`, desc: '' });
}));

// ---------- Dealer portal ----------
r.get('/dealer/login', h(async (req, res) => {
  const b = await base(req);
  if (b.dealer) return res.redirect('/dealer');
  res.render('dealer-login', { ...b, query: req.query, tab: req.query.tab === 'register' ? 'register' : 'login', err: req.query.err || '', ok: req.query.ok || '', form: {}, title: 'Dealer Login | IT Paradise', desc: 'Registered dealers can log in to see dealer prices and place orders online.' });
}));
r.post('/dealer/login', h(async (req, res) => {
  const d = await D.login(req.body.email, req.body.password);
  if (!d) return res.redirect('/dealer/login?err=' + encodeURIComponent('Wrong email / mobile or password'));
  D.setCookie(res, d.id);
  res.redirect(d.status === 'approved' ? (req.body.next && /^\/[\w\-/?=&]*$/.test(req.body.next) ? req.body.next : '/dealer') : '/dealer');
}));
const regHits = new Map(); // simple anti-spam: max 5 registrations per IP per hour
r.post('/dealer/register', h(async (req, res) => {
  const b = await base(req); const f = req.body || {};
  const ip = req.ip || ''; const now = Date.now(); const hits = (regHits.get(ip) || []).filter(t => now - t < 3600e3);
  if (hits.length >= 5) return res.render('dealer-login', { ...b, query: req.query, tab: 'register', err: 'Too many registrations from this network — please try after some time or call us.', ok: '', form: f, title: 'Dealer Registration | IT Paradise', desc: '' });
  hits.push(now); regHits.set(ip, hits);
  const back = (err) => res.render('dealer-login', { ...b, tab: 'register', err, ok: '', form: f, title: 'Dealer Registration | IT Paradise', desc: '' });
  if (!f.firm || !f.name || !f.email || !f.phone || String(f.password || '').length < 6) return back('Please fill firm, name, mobile, email and a password of at least 6 characters.');
  if (await one('SELECT 1 FROM dealers WHERE lower(email)=lower($1)', [f.email.trim()])) return back('This email is already registered — please log in.');
  const { normPhone, notifyRole } = require('../notify');
  const d = await one(`INSERT INTO dealers(firm,name,phone,email,password_hash,gstin,city,address) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [f.firm.trim(), f.name.trim(), normPhone(f.phone), f.email.trim().toLowerCase(), await require('../auth').hash(String(f.password)), (f.gstin || '').toUpperCase().trim() || null, f.city || null, f.address || null]);
  await notifyRole('owner', 'New dealer registration', `${f.firm} · ${f.city || ''} — approve in Admin → Dealers`, '/admin#/dealers');
  require('../notify').alertEmail('dealer', `New dealer registration: ${f.firm}`, `Firm: ${f.firm}\nContact: ${f.name} · +${normPhone(f.phone)} · ${f.email}\nCity: ${f.city || '-'}\nGSTIN: ${f.gstin || '-'}\n\nApprove or reject: ${(b.s && b.s.public_url) || ''}/admin#/dealers`).catch(() => {});
  D.setCookie(res, d.id);
  res.redirect('/dealer');
}));
r.get('/dealer/logout', (req, res) => { res.clearCookie(D.COOKIE); res.redirect('/'); });
r.get('/dealer', h(async (req, res) => {
  const b = await base(req);
  const raw = await D.getDealer(req);
  if (!raw) return res.redirect('/dealer/login');
  const orders = raw.pending ? [] : await q(`SELECT o.*, i.id inv_id, i.number inv_no, i.paid, (SELECT string_agg(qty::int || ' × ' || description, ', ') FROM order_items WHERE order_id=o.id) items_text FROM orders o LEFT JOIN invoices i ON i.order_id=o.id WHERE o.dealer_id=$1 ORDER BY o.id DESC LIMIT 100`, [raw.id]);
  res.render('dealer', { ...b, me: raw, orders, placed: req.query.placed || '', title: 'Dealer Dashboard | IT Paradise', desc: '' });
}));
r.get('/dealer/invoice/:id', h(async (req, res, next) => {
  const dl = await D.getDealer(req); if (!dl || dl.pending) return res.redirect('/dealer/login');
  const inv = await one('SELECT i.id FROM invoices i JOIN orders o ON o.id=i.order_id WHERE i.id=$1 AND o.dealer_id=$2', [req.params.id, dl.id]);
  if (!inv) return next();
  await pdf.invoicePdf(res, inv.id);
}));

r.get('/robots.txt', h(async (req, res) => { const s = await getSettings(); res.type('text').send(`User-agent: *\nDisallow: /crm\nDisallow: /app\nDisallow: /api\nDisallow: /q/\nDisallow: /pay/\nDisallow: /track/\nDisallow: /dealer\nSitemap: ${s.public_url || ''}/sitemap.xml\n`); }));
r.get('/sitemap.xml', h(async (req, res) => {
  const s = await getSettings(); const u = s.public_url || '';
  const urls = ['/', '/products', '/categories', '/testimonials', '/about', '/contact', '/support', '/track', '/quote', '/brands', '/gallery',
    ...(await q('SELECT slug FROM categories')).map(c => '/products/' + c.slug), ...(await q('SELECT slug FROM brands WHERE slug IS NOT NULL')).map(c => '/brands/' + c.slug), ...(await q('SELECT slug FROM sectors')).map(c => '/solutions/' + c.slug),
    ...(await q('SELECT slug FROM products WHERE published')).map(p => '/product/' + p.slug), ...(await q('SELECT slug FROM pages')).map(p => '/page/' + p.slug)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(x => `<url><loc>${u}${x}</loc></url>`).join('')}</urlset>`);
}));

r.use(h(async (req, res) => { res.status(404).render('page', { ...(await base(req)), page: { title: 'Page not found', body: 'The page you are looking for does not exist. Try the search above or browse our products.' }, gallery: null, title: 'Not found | IT Paradise', desc: '' }); }));

module.exports = r;
