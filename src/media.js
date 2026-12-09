// Image optimisation: shrink large uploads once, and serve resized copies (?w=) for layout-sized images
let sharp = null; try { sharp = require('sharp'); } catch (e) { }
const MAX = 2000;

async function optimise(buf, mime) {
  if (!sharp || !/^image\/(jpeg|jpg|png|webp)$/.test(mime || '')) return { buf, mime };
  try {
    const img = sharp(buf, { failOn: 'none' }).rotate();
    const m = await img.metadata();
    const big = (m.width || 0) > MAX || (m.height || 0) > MAX;
    if (!big && buf.length < 450 * 1024) return { buf, mime, width: m.width, height: m.height };
    let p = img.resize({ width: MAX, height: MAX, fit: 'inside', withoutEnlargement: true });
    if (/png/.test(mime)) p = p.png({ compressionLevel: 9, palette: !m.hasAlpha ? false : undefined });
    else if (/webp/.test(mime)) p = p.webp({ quality: 82 });
    else p = p.jpeg({ quality: 82, mozjpeg: true });
    const out = await p.toBuffer({ resolveWithObject: true });
    return out.data.length < buf.length ? { buf: out.data, mime, width: out.info.width, height: out.info.height } : { buf, mime, width: m.width, height: m.height };
  } catch (e) { return { buf, mime }; }
}

// tiny in-memory LRU of resized variants
const cache = new Map(); let bytes = 0; const LIMIT = 60 * 1024 * 1024;
const SIZES = [96, 160, 240, 320, 480, 640, 800, 960, 1200, 1600];
async function variant(id, data, mime, w, webp) {
  if (!sharp || !/^image\/(jpeg|jpg|png|webp)$/.test(mime || '')) return null;
  w = SIZES.find(s => s >= w) || 1600;
  const key = `${id}:${w}:${webp ? 'w' : 'o'}`;
  if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
  try {
    let p = sharp(data, { failOn: 'none' }).rotate().resize({ width: w, withoutEnlargement: true });
    let outMime = mime;
    if (webp) { p = p.webp({ quality: 80 }); outMime = 'image/webp'; }
    else if (/png/.test(mime)) p = p.png({ compressionLevel: 9 });
    else p = p.jpeg({ quality: 80 });
    const v = { buf: await p.toBuffer(), mime: outMime };
    cache.set(key, v); bytes += v.buf.length;
    while (bytes > LIMIT && cache.size) { const k = cache.keys().next().value; bytes -= cache.get(k).buf.length; cache.delete(k); }
    return v;
  } catch (e) { return null; }
}
module.exports = { optimise, variant };
