// SKU auto-generation: {CAT}-{TYPE}-{FEAT}-{SEQ}  e.g. CCTV-IPC-4MP-001
// CAT  = category code (Admin → Categories → SKU code)
// TYPE = product type code (Admin → Categories → type codes)
// FEAT = feature code typed on the product (e.g. 4MP, I5, 1KVA) — optional
// SEQ  = running number for that prefix
const { q, one, getSettings } = require('./db');

const clean = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 10);
const typeCode = (t) => { const w = String(t || '').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean); return (w.length > 1 ? w.map(x => x[0]).join('') : (w[0] || '').slice(0, 3)).toUpperCase().slice(0, 4); };

async function skuPrefix({ category_id, subtype, feature_code }) {
  const s = await getSettings();
  const cat = category_id ? await one('SELECT code, slug, subtype_codes FROM categories WHERE id=$1', [category_id]) : null;
  const codes = (cat && cat.subtype_codes) || {};
  const CAT = clean(cat ? (cat.code || cat.slug.slice(0, 4)) : 'GEN');
  const TYPE = subtype ? clean(codes[subtype] || codes[String(subtype).trim()] || typeCode(subtype)) : '';
  const FEAT = clean(feature_code);
  const pattern = s.sku_pattern || '{CAT}-{TYPE}-{FEAT}-{SEQ}';
  return pattern.replace('{CAT}', CAT).replace('{TYPE}', TYPE).replace('{FEAT}', FEAT)
    .replace(/-{2,}/g, '-').replace(/^-+/, '');
}

async function nextSku(d, excludeId) {
  const s = await getSettings();
  const digits = Math.max(2, Math.min(6, +s.sku_seq_digits || 3));
  let pre = await skuPrefix(d);
  pre = pre.replace(/-+\{SEQ\}/, '-{SEQ}').replace(/^-+/, '');
  const [head, tail] = pre.split('{SEQ}');
  const rows = await q('SELECT sku FROM products WHERE sku LIKE $1 AND ($2::int IS NULL OR id<>$2)', [head.replace(/[%_]/g, '\\$&') + '%', excludeId || null]);
  let max = 0;
  for (const r of rows) { const m = r.sku.slice(head.length).match(/^(\d+)/); if (m && (!tail || r.sku.endsWith(tail))) max = Math.max(max, +m[1]); }
  return head + String(max + 1).padStart(digits, '0') + (tail || '');
}

module.exports = { nextSku, skuPrefix, typeCode };
