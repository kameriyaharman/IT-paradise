// "Website text" — every fixed word on the website can be changed from Admin › Website text.
// We list the text found in the page templates, and replace it in the final HTML at render time
// (only in visible text and placeholder/title attributes — never inside scripts, styles or links).
const fs = require('fs');
const path = require('path');
const { getSettings } = require('./db');

const VIEWS = path.join(__dirname, '..', 'views');
const PAGES = [
  ['partials/header.ejs', 'Header & menu'], ['partials/footer.ejs', 'Footer & popup forms'], ['home.ejs', 'Home page'], ['about.ejs', 'About us'],
  ['contact.ejs', 'Contact'], ['support.ejs', 'Support'], ['categories.ejs', 'All categories'], ['listing.ejs', 'Product list'], ['product.ejs', 'Product page'],
  ['partials/card.ejs', 'Product card'], ['solution.ejs', 'Solution pages'], ['project.ejs', 'Project pages'], ['brands.ejs', 'Brands'], ['testimonials.ejs', 'Testimonials'],
  ['partials/tcard.ejs', 'Testimonial card'], ['quote.ejs', 'Quote list / cart'], ['sent.ejs', 'Enquiry sent'], ['track.ejs', 'Track ticket'], ['pay.ejs', 'Payment page'],
  ['dealer-login.ejs', 'Dealer login / register'], ['dealer.ejs', 'Dealer account'], ['page.ejs', 'Pages & gallery'],
];
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, '’').replace(/&mdash;/g, '—').replace(/&middot;/g, '·').replace(/&rarr;/g, '→').replace(/&times;/g, '×').replace(/&copy;/g, '©');
const isText = (t) => /[A-Za-z\u0900-\u097F]{2,}/.test(t) && !/[{}=;]|^\s*\/\//.test(t) && t.length <= 400;

let cache = null;
function extract() {
  if (cache) return cache;
  const seen = new Set(); const groups = [];
  for (const [file, label] of PAGES) {
    let src; try { src = fs.readFileSync(path.join(VIEWS, file), 'utf8'); } catch (e) { continue; }
    const items = [];
    const push = (raw) => { const t = decode(raw).replace(/\s+/g, ' ').trim(); if (!t || !isText(t) || seen.has(t)) return; seen.add(t); items.push(t); };
    // quoted UI strings inside <%= … %> output tags, e.g. dealer ? 'My cart' : 'My quote list'
    for (const m of src.matchAll(/<%[=-]([\s\S]*?)%>/g)) if (!/encodeURIComponent|wa\.me/.test(m[1])) for (const l of m[1].matchAll(/'([A-Z][^'\\]{2,80})'/g)) if (/\s|^[A-Z][a-z]+$/.test(l[1]) && !/[/#.]\w|\$\{|^[A-Z_]+$/.test(l[1])) push(l[1]);
    let body = src.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<%[\s\S]*?%>/g, '\u0000');
    for (const m of body.matchAll(/(?:placeholder|title|aria-label)="([^"\u0000]+)"/g)) push(m[1]);
    for (const m of body.matchAll(/>([^<>]+)</g)) for (const piece of m[1].split('\u0000')) push(piece);
    if (items.length) groups.push({ page: label, file, items });
  }
  cache = groups; return groups;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');
function apply(html, map) {
  const keys = Object.keys(map || {}).filter(k => map[k] != null && map[k] !== k);
  if (!keys.length) return html;
  const exact = new Map(keys.map(k => [k, map[k]]));
  const long = keys.filter(k => k.length >= 14).sort((a, b) => b.length - a.length);
  const fixText = (seg) => {
    const dec = decode(seg); const t = dec.replace(/\s+/g, ' ').trim(); if (!t) return seg;
    if (exact.has(t)) { const lead = seg.match(/^\s*/)[0], tail = seg.match(/\s*$/)[0]; return lead + esc(exact.get(t)) + tail; }
    let out = dec, hit = false;
    for (const k of long) if (out.includes(k)) { out = out.split(k).join(exact.get(k)); hit = true; }
    return hit ? esc(out) : seg;
  };
  return html.split(/(<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>)/i).map((part, i) => {
    if (i % 2) return part;
    part = part.replace(/(placeholder|title|aria-label)="([^"]*)"/g, (all, a, v) => { const t = decode(v).trim(); return exact.has(t) ? `${a}="${escAttr(exact.get(t))}"` : all; });
    return part.replace(/>([^<>]+)</g, (all, seg) => '>' + fixText(seg) + '<');
  }).join('');
}
async function overrides() { const s = await getSettings(); try { return JSON.parse(s.site_texts || '{}'); } catch (e) { return {}; } }
// Express middleware: run every rendered website page through the text overrides
function middleware(req, res, next) {
  const orig = res.render.bind(res);
  res.render = (view, options, cb) => {
    if (typeof options === 'function') { cb = options; options = {}; }
    orig(view, options, (err, html) => {
      if (err) return cb ? cb(err) : next(err);
      overrides().then((map) => apply(html, map)).catch(() => html).then((out) => cb ? cb(null, out) : res.send(out));
    });
  };
  next();
}
module.exports = { extract, apply, overrides, middleware };
