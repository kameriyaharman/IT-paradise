// IT Paradise SKU standard (client sheet "IT_Paradise_SKU_Standard_Developer.xlsx")
//   ITP-{CATEGORY CODE}-{BRAND CODE}-{4-digit GLOBAL SERIAL}   e.g. ITP-CAM-HIK-0001
//   • category code: from the product's type (Admin → Categories → type → SKU category), else the category's code
//   • brand code: Admin → Brands → code; no / unlisted brand = OTH (own brand = ITP)
//   • serial: one global counter, never reset by category or brand; concurrency-safe
//   • generated only when the SKU field is blank; never regenerated on edit; manual SKU allowed (validated unique)
const { q, one, getSettings } = require('./db');

const SKU_CATEGORIES = [['Laptop', 'LAP'], ['Desktop', 'DES'], ['Server', 'SRV'], ['CCTV Camera', 'CAM'], ['NVR / DVR', 'NVR'], ['Networking', 'NET'], ['Wi-Fi / Router', 'WIF'], ['Switch', 'SWT'], ['Interactive Panel', 'IFP'], ['Attendance Machine', 'ATT'], ['Access Control', 'ACS'], ['Video Door Phone', 'VDP'], ['EPABX / IPBX', 'PBX'], ['Fire Safety', 'FIR'], ['GPS Tracking', 'GPS'], ['Home Automation', 'HAU'], ['Smart Locks', 'LCK'], ['PA / Audio', 'AUD'], ['Printer', 'PRT'], ['Monitor', 'MON'], ['UPS', 'UPS'], ['Software / Digital Solutions', 'SFT'], ['Cable / Accessories', 'ACC']];
const BRAND_CODES = { 'dell': 'DEL', 'hp': 'HP', 'lenovo': 'LEN', 'hikvision': 'HIK', 'cp plus': 'CP', 'prama': 'PRA', 'd-link': 'DLK', 'tp-link': 'TPL', 'cisco': 'CIS', 'mikrotik': 'MIK', 'ubiquiti': 'UBI', 'fortinet': 'FOR', 'samsung': 'SAM', 'lg': 'LG', 'panasonic': 'PAN', 'beetel': 'BTL', 'finolex': 'FIN', 'apc': 'APC', 'it paradise': 'ITP', 'generic': 'ITP' };
const clean = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 6);
const brandCodeFor = (name) => BRAND_CODES[String(name || '').toLowerCase().trim()] || clean(String(name || '').replace(/[^A-Za-z]/g, '')).slice(0, 3) || 'OTH';

async function codes(d) {
  const cat = d.category_id ? await one('SELECT code, subtype_codes FROM categories WHERE id=$1', [d.category_id]) : null;
  const map = (cat && cat.subtype_codes) || {};
  const CAT = clean(d.sku_cat) || clean(d.subtype && (map[d.subtype] || map[String(d.subtype).trim()])) || clean(cat && cat.code) || 'GEN';
  const br = d.brand_id ? await one('SELECT name, code FROM brands WHERE id=$1', [d.brand_id]) : null;
  const BRAND = br ? (clean(br.code) || brandCodeFor(br.name)) : 'OTH';
  return { CAT, BRAND };
}
async function skuPrefix(d) {
  const s = await getSettings(); const { CAT, BRAND } = await codes(d);
  return (s.sku_pattern || 'ITP-{CAT}-{BRAND}-{SEQ}').replace('{CAT}', CAT).replace('{BRAND}', BRAND).replace(/\{FEAT\}-?/, '').replace(/\{TYPE\}-?/, '');
}
async function syncCounter() { // make sure the global counter is ahead of every existing ITP- serial
  const m = await one(`SELECT coalesce(max((regexp_match(sku, '-(\\d{3,6})$'))[1]::int),0) n FROM products WHERE sku LIKE 'ITP-%'`);
  await q(`INSERT INTO counters(name,value) VALUES('SKU',$1) ON CONFLICT(name) DO UPDATE SET value=GREATEST(counters.value,$1)`, [m.n]);
}
// Preview: next serial without consuming it
async function previewSku(d) {
  await syncCounter(); const s = await getSettings();
  const c = await one(`SELECT value FROM counters WHERE name='SKU'`);
  return (await skuPrefix(d)).replace('{SEQ}', String((c ? c.value : 0) + 1).padStart(+s.sku_seq_digits || 4, '0'));
}
// Allocate: consumes the next global serial (atomic UPDATE … RETURNING)
async function nextSku(d) {
  await syncCounter(); const s = await getSettings();
  for (let i = 0; i < 20; i++) {
    const c = await one(`UPDATE counters SET value=value+1 WHERE name='SKU' RETURNING value`);
    const sku = (await skuPrefix(d)).replace('{SEQ}', String(c.value).padStart(+s.sku_seq_digits || 4, '0'));
    if (!(await one('SELECT 1 FROM products WHERE sku=$1', [sku]))) return sku;
  }
  throw new Error('Could not allocate a unique SKU');
}
const normalize = (sku) => String(sku || '').toUpperCase().trim().replace(/\s+/g, '-');
async function assertUnique(sku, id) {
  const ex = await one('SELECT id, name FROM products WHERE upper(sku)=upper($1) AND ($2::int IS NULL OR id<>$2)', [sku, id || null]);
  if (ex) throw Object.assign(new Error(`SKU ${sku} is already used by “${ex.name}”`), { status: 400 });
}

module.exports = { nextSku, previewSku, skuPrefix, normalize, assertUnique, SKU_CATEGORIES, BRAND_CODES, brandCodeFor, syncCounter };
