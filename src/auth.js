const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { one, q, DATA_DIR } = require('./db');

// JWT_SECRET from env if given; otherwise a random secret generated once and kept in the data folder.
function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const fs = require('fs'); const path = require('path');
  const f = path.join(DATA_DIR, 'jwt.secret');
  try { const s = fs.readFileSync(f, 'utf8').trim(); if (s) return s; } catch (e) {}
  const s = require('crypto').randomBytes(48).toString('hex');
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(f, s, { mode: 0o600, flag: 'wx' }); return s; }
  catch (e) { try { return fs.readFileSync(f, 'utf8').trim() || s; } catch (e2) { return s; } }
}
const SECRET = loadSecret();

function sign(user) {
  return jwt.sign({ id: user.id, role: user.role, name: user.name }, SECRET, { expiresIn: '30d' });
}

async function login(email, password) {
  const u = await one('SELECT * FROM users WHERE (lower(email)=lower($1) OR phone=$1) AND active', [String(email || '').trim()]);
  if (!u || !(await bcrypt.compare(String(password || ''), u.password_hash))) return null;
  return u;
}

// Attach req.user from Bearer token or cookie
async function authenticate(req, res, next) {
  const h = req.headers.authorization || '';
  let token = h.startsWith('Bearer ') ? h.slice(7) : (req.cookies && req.cookies.itp_token);
  if (!token && req.method === 'GET' && req.query.t) { // short-lived file token (PDF/CSV opened outside the app)
    try { const f = jwt.verify(String(req.query.t), SECRET); if (f.file) token = jwt.sign({ id: f.id }, SECRET, { expiresIn: 60 }); } catch (e) { /* invalid */ }
  }
  if (!token) return res.status(401).json({ error: 'Login required' });
  try {
    const p = jwt.verify(token, SECRET);
    const u = await one('SELECT id,name,email,phone,role,active,categories,target FROM users WHERE id=$1', [p.id]);
    if (!u || !u.active) return res.status(401).json({ error: 'Account disabled' });
    req.user = u;
    next();
  } catch (e) { return res.status(401).json({ error: 'Session expired' }); }
}

// Same rules as authenticate, but returns the user (or null) — used for private media
async function userFromRequest(req) {
  let user = null; await authenticate(req, { status: () => ({ json: () => null }) }, () => { user = req.user; });
  return user;
}

// Backend role gate: allow(...roles)
const allow = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Not permitted for your role' });

async function audit(req, action, entity, entityId, detail) {
  try {
    await q('INSERT INTO audit_log(user_id,action,entity,entity_id,detail,ip) VALUES($1,$2,$3,$4,$5,$6)',
      [req.user ? req.user.id : null, action, entity, entityId == null ? null : String(entityId), detail || {}, req.ip]);
  } catch (e) { /* never block on audit */ }
}

module.exports = { userFromRequest, sign, login, authenticate, allow, audit, hash: (p) => bcrypt.hash(p, 10), SECRET };
