// Branded PDF product catalogue (per category or full range), styled like the website.
// Cover page → category intro → product grid pages → back page with contact + QR.
const PDFDocument = require('pdfkit');
const SVGtoPDF = require('svg-to-pdfkit');
const QR = require('qrcode');
const path = require('path');
const { q, one, getSettings } = require('./db');
const { art } = require('./art');

let sharp = null; try { sharp = require('sharp'); } catch (e) { }
const F = (n) => path.join(__dirname, 'fonts', `Poppins-${n}.ttf`);
const inr = (n) => '₹' + Math.round(Number(n || 0)).toLocaleString('en-IN');
const W = 595.28, H = 841.89;

async function imageBuf(id) {
  if (!id) return null;
  const m = await one('SELECT mime, data FROM media WHERE id=$1', [+id]).catch(() => null);
  if (!m || !m.data) return null;
  if (/png|jpe?g/.test(m.mime || '')) return m.data;
  if (sharp && /image\//.test(m.mime || '')) { try { return await sharp(m.data).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer(); } catch (e) { return null; } }
  return null;
}
async function pngBuf(id) { // keeps transparency (logos)
  if (!id) return null;
  const m = await one('SELECT mime, data FROM media WHERE id=$1', [+id]).catch(() => null);
  if (!m) return null;
  if (/png|jpe?g/.test(m.mime || '')) return m.data;
  if (sharp) { try { return await sharp(m.data).png().toBuffer(); } catch (e) { } }
  return null;
}
const drawArt = (doc, key, x, y, w, h) => { try { SVGtoPDF(doc, art(key), x, y, { width: w, height: h, preserveAspectRatio: 'xMidYMid meet' }); } catch (e) { } };

async function cataloguePdf(res, { category = 'all', price = 'retail', filename } = {}) {
  const s = await getSettings();
  const theme = { p: s.theme_primary || '#1E9BE0', s2: s.theme_secondary || '#1373C9', n: s.theme_navy || '#0B1F44' };
  const cats = category === 'all' ? await q('SELECT * FROM categories ORDER BY sort') : await q('SELECT * FROM categories WHERE slug=$1', [category]);
  if (!cats.length) return res.status(404).send('Category not found');
  const logo = await pngBuf(s.logo_id);
  const brands = await q('SELECT name FROM brands ORDER BY sort, name LIMIT 24');
  const site = (s.public_url || 'https://itparadise.in').replace(/\/$/, '');
  const qr = await QR.toBuffer(category === 'all' ? site : `${site}/products/${cats[0].slug}`, { margin: 1, width: 240, color: { dark: theme.n, light: '#ffffff' } });
  const company = s.company_name || 'IT PARADISE';
  const title = category === 'all' ? 'Complete Product Range' : cats[0].name;

  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, info: { Title: `${company} — ${title} Catalogue`, Author: company } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename || (company + ' ' + title + ' Catalogue').replace(/[^\w]+/g, '-')}.pdf"`);
  doc.pipe(res);

  const logoBlock = (x, y, size, light) => {
    if (logo) { doc.roundedRect(x, y, size, size, size * .2).fill('#ffffff'); try { doc.image(logo, x + size * .08, y + size * .08, { fit: [size * .84, size * .84], align: 'center', valign: 'center' }); } catch (e) { } }
    else { doc.roundedRect(x, y, size, size, size * .2).fill(theme.p); doc.fillColor('#fff').font(F('Bold')).fontSize(size * .5).text('IT', x, y + size * .2, { width: size, align: 'center' }); }
    doc.fillColor(light ? '#ffffff' : theme.n).font(F('Bold')).fontSize(size * .38).text(company, x + size + 10, y + size * .12, { lineBreak: false });
    doc.fillColor(light ? '#9FD6F5' : theme.p).font(F('Medium')).fontSize(size * .16).text(s.logo_tagline || 'TECHNOLOGY. INTEGRATED.', x + size + 11, y + size * .62, { characterSpacing: 1.4, lineBreak: false });
  };
  const contactLine = [s.phone_sales && ('☎ ' + s.phone_sales), s.email, site.replace(/^https?:\/\//, '')].filter(Boolean).join('   ·   ').replace('☎ ', 'Ph ');

  // ---------- Cover ----------
  doc.addPage();
  const g = doc.linearGradient(0, 0, W, H); g.stop(0, theme.n).stop(1, '#05101F');
  doc.rect(0, 0, W, H).fill(g);
  doc.save(); doc.circle(W - 40, 170, 230).fillOpacity(.10).fill(theme.p); doc.circle(60, H - 120, 180).fillOpacity(.08).fill(theme.s2); doc.restore();
  doc.fillOpacity(1);
  logoBlock(48, 56, 54, true);
  doc.fillColor('#9FD6F5').font(F('Medium')).fontSize(11).text('PRODUCT CATALOGUE ' + new Date().getFullYear(), 48, 260, { characterSpacing: 3 });
  doc.fillColor('#ffffff').font(F('Bold')).fontSize(40).text(title, 48, 282, { width: W - 96, lineGap: -6 });
  const ty = doc.y + 8;
  doc.rect(48, ty, 70, 5).fill(theme.p);
  doc.fillColor('#C8D6EA').font(F('Regular')).fontSize(12).text(category === 'all' ? 'Computing · CCTV · Networking · Attendance · Power · Print & Display — supplied, installed and supported.' : (cats[0].blurb || ''), 48, ty + 22, { width: W - 140 });
  // hero illustration card
  const heroArt = { 'business-computing': 'laptop', 'video-surveillance': 'dome', 'enterprise-networking': 'switch', 'access-attendance': 'attendance', 'power-backup': 'ups', 'print-display': 'mfp' };
  const firstWithImg = await one(`SELECT p.image_ids, p.art FROM products p ${category === 'all' ? '' : 'WHERE p.category_id=' + cats[0].id} ORDER BY p.best_seller DESC, (array_length(p.image_ids,1) IS NOT NULL) DESC, p.id LIMIT 1`);
  doc.roundedRect(70, 470, W - 140, 250, 24).fill('#ffffff');
  const coverImg = cats[0].banner_id ? await imageBuf(cats[0].banner_id) : (firstWithImg && firstWithImg.image_ids && firstWithImg.image_ids[0] ? await imageBuf(firstWithImg.image_ids[0]) : null);
  if (coverImg) { try { doc.image(coverImg, 90, 485, { fit: [W - 180, 220], align: 'center', valign: 'center' }); } catch (e) { drawArt(doc, heroArt[cats[0].slug] || 'laptop', 110, 485, W - 220, 220); } }
  else drawArt(doc, heroArt[cats[0].slug] || (firstWithImg && firstWithImg.art) || 'laptop', 110, 485, W - 220, 220);
  doc.fillColor('#ffffff').font(F('Medium')).fontSize(9.5).text(contactLine, 48, H - 70, { width: W - 96, align: 'center' });
  doc.fillColor('#7F93B5').font(F('Regular')).fontSize(8.5).text([s.address, s.city].filter((v, i, a) => v && a.indexOf(v) === i).join(', ') || 'Bhilwara, Rajasthan', 48, H - 52, { width: W - 96, align: 'center' });

  // ---------- Page chrome ----------
  let pageNo = 1;
  const chrome = (catName) => {
    pageNo++;
    doc.rect(0, 0, W, 64).fill(theme.n);
    logoBlock(36, 14, 36, true);
    doc.fillColor('#9FD6F5').font(F('Medium')).fontSize(9).text(String(catName || '').toUpperCase(), 300, 27, { width: W - 336, align: 'right', characterSpacing: 1.2 });
    doc.rect(0, H - 34, W, 34).fill('#F2F6FB');
    doc.fillColor('#5B6B82').font(F('Regular')).fontSize(8).text(contactLine, 36, H - 22, { width: W - 120 });
    doc.fillColor(theme.n).font(F('Bold')).fontSize(9).text(String(pageNo), W - 66, H - 22, { width: 30, align: 'right' });
  };

  for (const cat of cats) {
    const prods = await q(`SELECT p.*, b.name brand FROM products p LEFT JOIN brands b ON b.id=p.brand_id WHERE p.published AND p.category_id=$1 ORDER BY p.subtype NULLS LAST, p.best_seller DESC, p.name`, [cat.id]);
    // Category intro
    doc.addPage(); chrome(cat.name);
    doc.fillColor(theme.p).font(F('Medium')).fontSize(10).text('CATEGORY', 48, 100, { characterSpacing: 2 });
    doc.fillColor(theme.n).font(F('Bold')).fontSize(30).text(cat.name, 48, 116, { width: W - 96 });
    doc.rect(48, doc.y + 6, 60, 4).fill(theme.p);
    doc.fillColor('#33415C').font(F('Regular')).fontSize(11.5).text(cat.intro || cat.blurb || '', 48, doc.y + 24, { width: W - 96, lineGap: 4 });
    let y = doc.y + 20;
    const types = (cat.subtypes || '').split(',').map(x => x.trim()).filter(Boolean);
    let x = 48;
    doc.font(F('Medium')).fontSize(9.5);
    for (const t of types) { const w = doc.widthOfString(t) + 26; if (x + w > W - 48) { x = 48; y += 30; } doc.roundedRect(x, y, w, 22, 11).fill('#E8F4FD'); doc.fillColor(theme.s2).text(t, x + 13, y + 6, { lineBreak: false }); x += w + 8; }
    y += 50;
    doc.roundedRect(48, y, W - 96, 120, 16).fill('#F4F7FB');
    const catBanner = cat.banner_id ? await imageBuf(cat.banner_id) : null;
    if (catBanner) { try { doc.image(catBanner, 60, y + 10, { fit: [200, 100] }); } catch (e) { } } else drawArt(doc, heroArt[cat.slug] || 'laptop', 60, y + 10, 200, 100);
    doc.fillColor(theme.n).font(F('Bold')).fontSize(22).text(String(prods.length), 300, y + 28);
    doc.fillColor('#5B6B82').font(F('Regular')).fontSize(10).text('products in this catalogue', 300, y + 58);
    doc.fillColor(theme.p).font(F('Medium')).fontSize(10).text('Supply · Installation · AMC support', 300, y + 76);
    // features strip
    y += 150;
    const perks = [['Genuine products', 'Authorised brands with GST bill'], ['Expert installation', 'Trained technicians on site'], ['Warranty support', 'We handle claims for you'], ['AMC & service', 'Fast service, ticket tracking']];
    perks.forEach((p, i) => { const px = 48 + (i % 2) * ((W - 96) / 2), py = y + Math.floor(i / 2) * 62; doc.circle(px + 14, py + 14, 14).fill(theme.p); doc.fillColor('#fff').font(F('Bold')).fontSize(11).text('+', px + 10, py + 7); doc.fillColor(theme.n).font(F('Bold')).fontSize(11).text(p[0], px + 38, py + 2); doc.fillColor('#5B6B82').font(F('Regular')).fontSize(9).text(p[1], px + 38, py + 19); });

    // Product grid: 2 × 3 per page
    const cw = (W - 96 - 16) / 2, ch = 236;
    for (let i = 0; i < prods.length; i++) {
      const slot = i % 6;
      if (slot === 0) { doc.addPage(); chrome(cat.name); }
      const p = prods[i];
      const cx = 48 + (slot % 2) * (cw + 16), cy = 84 + Math.floor(slot / 2) * (ch + 12);
      doc.roundedRect(cx, cy, cw, ch, 14).lineWidth(.8).fillAndStroke('#ffffff', '#E3E9F2');
      doc.roundedRect(cx + 8, cy + 8, cw - 16, 104, 10).fill('#F4F7FB');
      const buf = p.image_ids && p.image_ids[0] ? await imageBuf(p.image_ids[0]) : null;
      if (buf) { try { doc.image(buf, cx + 16, cy + 12, { fit: [cw - 32, 96], align: 'center', valign: 'center' }); } catch (e) { drawArt(doc, p.art, cx + 40, cy + 12, cw - 80, 96); } }
      else drawArt(doc, p.art, cx + 40, cy + 12, cw - 80, 96);
      if (p.best_seller) { doc.roundedRect(cx + 14, cy + 14, 62, 16, 8).fill(theme.p); doc.fillColor('#fff').font(F('Medium')).fontSize(7).text('BEST SELLER', cx + 14, cy + 18.5, { width: 62, align: 'center' }); }
      let ty2 = cy + 120;
      doc.fillColor(theme.p).font(F('Medium')).fontSize(7.5).text([p.subtype, p.brand].filter(Boolean).join(' · ').toUpperCase(), cx + 14, ty2, { width: cw - 28, characterSpacing: .6, lineBreak: false, ellipsis: true });
      doc.fillColor(theme.n).font(F('Bold')).fontSize(10.5).text(p.name, cx + 14, ty2 + 12, { width: cw - 28, height: 30, ellipsis: true, lineGap: -1 });
      ty2 = cy + 160;
      doc.fillColor('#5B6B82').font(F('Regular')).fontSize(8);
      (p.highlights || []).slice(0, 3).forEach((hl, k) => { doc.circle(cx + 17, ty2 + 4 + k * 12, 1.6).fill(theme.p); doc.fillColor('#5B6B82').text(hl, cx + 23, ty2 + k * 12, { width: cw - 40, lineBreak: false, ellipsis: true }); });
      doc.moveTo(cx + 14, cy + ch - 34).lineTo(cx + cw - 14, cy + ch - 34).lineWidth(.5).strokeColor('#E3E9F2').stroke();
      const pr = price === 'dealer' ? +p.dealer_price || +p.price : +p.price;
      doc.fillColor('#8A98AE').font(F('Regular')).fontSize(7.5).text('SKU ' + (p.sku || '—'), cx + 14, cy + ch - 24, { lineBreak: false });
      if (price !== 'none') {
        doc.fillColor(theme.n).font(F('Bold')).fontSize(12).text(pr > 0 ? inr(pr) : 'Price on request', cx + 90, cy + ch - 27, { width: cw - 104, align: 'right', lineBreak: false });
        if (pr > 0) doc.fillColor('#8A98AE').font(F('Regular')).fontSize(6.5).text((price === 'dealer' ? 'Dealer price' : 'Price') + ' + GST', cx + 90, cy + ch - 13, { width: cw - 104, align: 'right', lineBreak: false });
      } else doc.fillColor(theme.p).font(F('Medium')).fontSize(9).text('Ask for best price', cx + 90, cy + ch - 24, { width: cw - 104, align: 'right', lineBreak: false });
      doc.link(cx, cy, cw, ch, `${site}/product/${p.slug}`);
    }
  }

  // ---------- Back page ----------
  doc.addPage();
  const g2 = doc.linearGradient(0, 0, W, H); g2.stop(0, theme.n).stop(1, '#05101F');
  doc.rect(0, 0, W, H).fill(g2);
  doc.save(); doc.circle(W, H, 260).fillOpacity(.10).fill(theme.p); doc.restore(); doc.fillOpacity(1);
  logoBlock(48, 70, 54, true);
  doc.fillColor('#ffffff').font(F('Bold')).fontSize(30).text('One partner for your\ncomplete technology needs.', 48, 190, { width: W - 96, lineGap: -2 });
  doc.fillColor('#C8D6EA').font(F('Regular')).fontSize(11).text('Assess · Supply · Integrate · Support — since 2006.', 48, doc.y + 12);
  let by = doc.y + 40;
  const row = (label, val) => { if (!val) return; doc.fillColor('#9FD6F5').font(F('Medium')).fontSize(8.5).text(label.toUpperCase(), 48, by, { characterSpacing: 1.2 }); doc.fillColor('#ffffff').font(F('Regular')).fontSize(12).text(val, 48, by + 13, { width: 300 }); by = doc.y + 14; };
  row('Visit us', [s.address, s.city].filter((v, i, a) => v && a.indexOf(v) === i).join(', ') || 'Bhilwara, Rajasthan');
  row('Call / WhatsApp', [s.phone_sales, s.phone_whatsapp && s.phone_whatsapp !== s.phone_sales ? s.phone_whatsapp : ''].filter(Boolean).join('  ·  '));
  row('Email', s.email); row('Website', site.replace(/^https?:\/\//, '')); row('GSTIN', s.gstin); row('Timings', s.timings || 'Mon–Sat · 10 AM – 8 PM');
  doc.roundedRect(W - 230, by - 230 > 330 ? 330 : by - 230, 182, 210, 16).fill('#ffffff');
  const qy = by - 230 > 330 ? 330 : by - 230;
  doc.image(qr, W - 214, qy + 16, { width: 150 });
  doc.fillColor(theme.n).font(F('Bold')).fontSize(10).text('Scan to view online', W - 230, qy + 172, { width: 182, align: 'center' });
  doc.fillColor('#5B6B82').font(F('Regular')).fontSize(8).text('Live prices & quick quote', W - 230, qy + 186, { width: 182, align: 'center' });
  if (brands.length) {
    by = Math.max(by, qy + 240) + 10;
    doc.fillColor('#9FD6F5').font(F('Medium')).fontSize(8.5).text('BRANDS WE SUPPLY & SUPPORT', 48, by, { characterSpacing: 1.2 });
    doc.fillColor('#ffffff').font(F('Regular')).fontSize(10.5).text(brands.map(b => b.name).join('   ·   '), 48, by + 16, { width: W - 96, lineGap: 4 });
  }
  doc.fillColor('#7F93B5').font(F('Regular')).fontSize(7.5).text('Prices are exclusive of GST and subject to change without notice. Images are for illustration. E&OE.', 48, H - 50, { width: W - 96, align: 'center' });
  doc.end();
}

module.exports = { cataloguePdf };
