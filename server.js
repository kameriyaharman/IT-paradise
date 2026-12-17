const express = require('express');
const path = require('path');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const { migrate, getSettings, setSetting, one } = require('./src/db');
const { seed } = require('./src/seed');
const automations = require('./src/automations');

// Bumped on each release so a deploy can be confirmed at /health
const BUILD = '2026-12-11.4';

const app = express();
app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by');
app.use(compression());
app.use(cookieParser());
app.use(express.json({ limit: '2mb', verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: true }));

// Basic security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!req.path.startsWith('/app')) res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// Remember public URL for links in WhatsApp messages
app.use(async (req, res, next) => {
  try {
    const s = await getSettings();
    const host = req.get('host');
    if (!process.env.PUBLIC_URL && !s.public_url && host && !/localhost|127\.0\.0\.1|healthcheck|railway\.internal/.test(host)) await setSetting('public_url', `https://${host}`);
  } catch (e) { /* ignore */ }
  next();
});

app.get(['/download/app', '/download/ITParadise.apk'], (req, res) => {
  const f = path.join(__dirname, 'public/downloads/ITParadise.apk');
  if (!require('fs').existsSync(f)) return res.status(503).send('The Android app is being built — please try again in a few minutes.');
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.download(f, 'ITParadise.apk');
});
app.get('/health', (req, res) => {
  const d = require('./src/db'); let since = null;
  if (d.EMBEDDED) { try { since = require('fs').statSync(path.join(d.DATA_DIR, 'pgdata', 'PG_VERSION')).mtime; } catch (e) {} }
  res.json({ ok: true, build: BUILD, db: d.EMBEDDED ? 'embedded' : 'external', db_since: since });
});
app.get('/push-sw.js', (req, res) => { res.setHeader('Service-Worker-Allowed', '/'); res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, 'public/push-sw.js')); });
app.use('/static', express.static(path.join(__dirname, 'public'), { maxAge: '7d', setHeaders: (res, f) => { if (/[\\/]crm[\\/]/.test(f)) res.setHeader('Cache-Control', 'no-cache'); } }));
app.use('/vendor/preact', express.static(path.join(__dirname, 'node_modules/preact/dist'), { maxAge: '30d' }));
app.use('/vendor/hooks', express.static(path.join(__dirname, 'node_modules/preact/hooks/dist'), { maxAge: '30d' }));
app.use('/vendor/qr', express.static(path.join(__dirname, 'node_modules/html5-qrcode'), { maxAge: '30d' }));
app.use('/vendor/htm', express.static(path.join(__dirname, 'node_modules/htm/dist'), { maxAge: '30d' }));

app.get('/media/:id', async (req, res) => {
  const id = +req.params.id || 0;
  const meta = await one('SELECT mime, octet_length(data)::int size, filename, private FROM media WHERE id=$1', [id]);
  if (!meta) return res.status(404).end();
  if (meta.private) { // staff documents: owner only (Bearer, cookie or short file token)
    const u = await require('./src/auth').userFromRequest(req).catch(() => null);
    if (!u || u.role !== 'owner') return res.status(403).send('Private file');
    res.setHeader('Cache-Control', 'private, no-store');
    const m = await one('SELECT data FROM media WHERE id=$1', [id]); res.setHeader('Content-Type', meta.mime || 'application/octet-stream'); return res.end(m.data);
  }
  const w = +req.query.w;
  if (w > 0 && /^image\/(jpeg|jpg|png|webp)$/.test(meta.mime || '')) {
    const m = await one('SELECT data FROM media WHERE id=$1', [id]);
    const v = await require('./src/media').variant(id, m.data, meta.mime, w, /image\/webp/.test(req.headers.accept || ''));
    if (v) { res.setHeader('Content-Type', v.mime); res.setHeader('Vary', 'Accept'); res.setHeader('Cache-Control', 'public, max-age=2592000, immutable'); return res.end(v.buf); }
  }
  res.setHeader('Content-Type', meta.mime || 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
  res.setHeader('Accept-Ranges', 'bytes');
  if (/pdf/.test(meta.mime || '') && req.query.dl) res.setHeader('Content-Disposition', `attachment; filename="${String(meta.filename || 'file.pdf').replace(/[^\w.\- ]/g, '')}"`);
  const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  if (range && meta.size) { // video streaming (Safari/iOS need range support)
    const start = range[1] ? +range[1] : 0; const end = Math.min(range[2] ? +range[2] : start + 2 * 1024 * 1024 - 1, meta.size - 1);
    if (start >= meta.size) { res.status(416).setHeader('Content-Range', `bytes */${meta.size}`); return res.end(); }
    const part = await one('SELECT substring(data FROM $2 FOR $3) d FROM media WHERE id=$1', [id, start + 1, end - start + 1]);
    res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${meta.size}`);
    res.setHeader('Content-Length', end - start + 1);
    return res.end(part.d);
  }
  const m = await one('SELECT data FROM media WHERE id=$1', [id]);
  res.setHeader('Content-Length', meta.size || 0);
  res.end(m.data);
});
// One logo everywhere (website, CRM, admin, app, PDFs) — set in Admin → Appearance
app.get('/logo', async (req, res) => {
  const s = await getSettings();
  res.setHeader('Cache-Control', 'no-cache');
  res.redirect(302, s.logo_id ? '/media/' + s.logo_id : '/static/img/logo.svg');
});
app.get('/api/brand', async (req, res) => {
  const s = await getSettings();
  res.setHeader('Cache-Control', 'no-cache');
  res.json({ name: s.company_name || 'IT PARADISE', tagline: s.logo_tagline || 'TECHNOLOGY. INTEGRATED.', logo: s.logo_id ? '/media/' + s.logo_id : '/static/img/logo.svg', show_text: s.logo_show_text !== '0', primary: s.theme_primary, navy: s.theme_navy });
});
const tallyRoutes = require('./src/routes/tally');
app.use('/api/tally-bridge', tallyRoutes.bridge);
app.use('/api/tally', tallyRoutes.owner);
app.use('/api/hr', require('./src/routes/staff'));
app.use('/api/templates', require('./src/routes/templates'));
const MK = require('./src/routes/marketing');
app.use(MK.pub);
app.use('/api/marketing', MK.r);
app.use('/api/insights', require('./src/routes/insights'));
const connectRoutes = require('./src/routes/connect');
app.use(connectRoutes.pub);
app.use('/api/sites', connectRoutes.admin);

app.use('/webhooks', require('./src/routes/webhooks'));
app.use('/api/cms', require('./src/routes/cms'));
app.use('/api/public', require('./src/routes/public'));
const { watch, captureCreated } = require('./src/watch');
app.use('/api', captureCreated, watch, require('./src/routes/api'));

// CRM (desktop) and staff app (mobile) — same SPA, layout switches by path
const spa = (req, res) => res.sendFile(path.join(__dirname, 'public/crm/index.html'));
app.get(['/crm', '/crm/*splat', '/app', '/app/*splat', '/admin', '/admin/*splat'], spa);

app.use('/', require('./src/texts').middleware, require('./src/routes/site'));

// Errors
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  if (req.path.startsWith('/api') || req.path.startsWith('/webhooks')) return res.status(status).json({ error: err.message || 'Server error' });
  res.status(status).send('Something went wrong');
});

const PORT = process.env.PORT || 3000;
(async () => {
  await migrate();
  await seed();
  automations.start();
  require('./src/db').startBackups();
  app.listen(PORT, () => console.log(`IT Paradise running on :${PORT}`));
})().catch((e) => { console.error('Startup failed', e); process.exit(1); });
