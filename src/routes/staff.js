// Staff: geofenced attendance (office radius) + field attendance approval, HR records, employee policy, leave
const express = require('express');
const { q, one, getSettings, setSetting } = require('../db');
const { authenticate, allow, audit } = require('../auth');
const { notifyRole, notifyUser, normPhone } = require('../notify');
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const r = express.Router();
r.use(authenticate);
const OWNER = allow('owner');

const dist = (a, b, c, d) => { const R = 6371000, t = Math.PI / 180; const x = Math.sin((c - a) * t / 2) ** 2 + Math.cos(a * t) * Math.cos(c * t) * Math.sin((d - b) * t / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(x))); };
const parseLoc = (loc) => (loc && /^-?[\d.]+,-?[\d.]+$/.test(loc)) ? loc.split(',').map(Number) : null;

// ---------- attendance ----------
// Check-in: inside an office radius → present. Outside (field work / site) → sent to admin for approval with a note.
r.post('/attendance/check', h(async (req, res) => {
  const act = req.body.act === 'out' ? 'out' : 'in';
  const loc = req.body.location || null; const ll = parseLoc(loc);
  const offices = await q('SELECT * FROM office_locations WHERE active');
  let near = null;
  if (ll && offices.length) for (const o of offices) { const d = dist(ll[0], ll[1], o.lat, o.lng); if (!near || d < near.d) near = { ...o, d }; }
  const inside = !offices.length || (near && near.d <= near.radius_m);
  if (act === 'in') {
    const cur = await one('SELECT * FROM attendance WHERE user_id=$1 AND day=CURRENT_DATE', [req.user.id]);
    if (cur) return res.json({ attendance: cur, already: true });
    if (!inside && !req.body.note) return res.json({ need_note: true, distance_m: near ? near.d : null, office: near ? near.name : null, located: !!ll,
      error: ll ? `You are ${near ? (near.d > 1000 ? (near.d / 1000).toFixed(1) + ' km' : near.d + ' m') : 'far'} from ${near ? near.name : 'office'}. If you are on field work, add a note — admin will approve your attendance.` : 'Location not available. Turn on GPS, or add a note for field attendance (admin approval).' });
    const a = await one(`INSERT INTO attendance(user_id,day,check_in,location,status,mode,office_id,distance_m,note) VALUES($1,CURRENT_DATE,now(),$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.user.id, loc, inside ? 'present' : 'pending', inside ? 'office' : 'field', near ? near.id : null, near ? near.d : null, req.body.note || null]);
    if (!inside) await notifyRole('owner', `Field attendance: ${req.user.name}`, `${req.body.note}${near ? ' · ' + (near.d > 1000 ? (near.d / 1000).toFixed(1) + ' km' : near.d + ' m') + ' from ' + near.name : ''} — approve in Team → Attendance`, '/crm#/team?tab=attendance');
    if (ll) await q('INSERT INTO locations(user_id,lat,lng,kind) VALUES($1,$2,$3,$4)', [req.user.id, ll[0], ll[1], 'check_in']);
    return res.json({ attendance: a });
  }
  const a = await one('UPDATE attendance SET check_out=now(), out_location=$2 WHERE user_id=$1 AND day=CURRENT_DATE RETURNING *', [req.user.id, loc]);
  if (ll) await q('INSERT INTO locations(user_id,lat,lng,kind) VALUES($1,$2,$3,$4)', [req.user.id, ll[0], ll[1], 'check_out']);
  res.json({ attendance: a });
}));
r.get('/attendance/pending', OWNER, h(async (req, res) => res.json(await q(`SELECT a.*, u.name, u.role, o.name office FROM attendance a JOIN users u ON u.id=a.user_id LEFT JOIN office_locations o ON o.id=a.office_id WHERE a.status='pending' ORDER BY a.day DESC, a.check_in DESC`))));
r.post('/attendance/:id/decide', OWNER, h(async (req, res) => {
  const ok = !!req.body.approve;
  const a = await one(`UPDATE attendance SET status=$2, decided_by=$3, decided_at=now(), decision_note=$4 WHERE id=$1 RETURNING *`, [req.params.id, ok ? 'approved' : 'rejected', req.user.id, req.body.note || null]);
  if (a) await notifyUser(a.user_id, `Attendance ${ok ? 'approved' : 'rejected'}`, `${new Date(a.day).toLocaleDateString('en-IN')}${req.body.note ? ' · ' + req.body.note : ''}`, '/app#/me');
  await audit(req, ok ? 'approve' : 'reject', 'attendance', req.params.id);
  res.json(a);
}));
r.get('/offices', h(async (req, res) => res.json(await q('SELECT * FROM office_locations ORDER BY id'))));
r.post('/offices', OWNER, h(async (req, res) => { const d = req.body; if (!d.name || d.lat == null || d.lng == null) return res.status(400).json({ error: 'Name and location required' });
  res.json(await one('INSERT INTO office_locations(name,lat,lng,radius_m,active) VALUES($1,$2,$3,$4,true) RETURNING *', [d.name, +d.lat, +d.lng, Math.max(30, +d.radius_m || 150)])); }));
r.put('/offices/:id', OWNER, h(async (req, res) => { const d = req.body; res.json(await one('UPDATE office_locations SET name=coalesce($2,name), lat=coalesce($3,lat), lng=coalesce($4,lng), radius_m=coalesce($5,radius_m), active=coalesce($6,active) WHERE id=$1 RETURNING *', [req.params.id, d.name || null, d.lat == null ? null : +d.lat, d.lng == null ? null : +d.lng, d.radius_m ? Math.max(30, +d.radius_m) : null, d.active == null ? null : !!d.active])); }));
r.delete('/offices/:id', OWNER, h(async (req, res) => { await q('DELETE FROM office_locations WHERE id=$1', [req.params.id]); res.json({ ok: true }); }));

// ---------- staff records (owner only; documents are private files) ----------
const PROFILE = ['designation', 'dob', 'joining_date', 'address', 'emergency_name', 'emergency_phone', 'blood_group', 'hr_notes', 'photo_id', 'field_staff'];
r.get('/staff/:id', OWNER, h(async (req, res) => {
  const u = await one(`SELECT id,name,email,phone,role,active,${PROFILE.join(',')} FROM users WHERE id=$1`, [req.params.id]);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const s = await getSettings();
  const ver = +s.policy_version || 0;
  res.json({ user: u, docs: await q('SELECT * FROM staff_docs WHERE user_id=$1 ORDER BY id DESC', [u.id]), refs: await q('SELECT * FROM staff_refs WHERE user_id=$1 ORDER BY id', [u.id]),
    policy: { version: ver, accepted: ver ? await one('SELECT accepted_at, ip FROM policy_acceptances WHERE user_id=$1 AND version=$2', [u.id, ver]) : null, history: await q('SELECT version, accepted_at FROM policy_acceptances WHERE user_id=$1 ORDER BY version DESC', [u.id]) },
    leaves: await q('SELECT * FROM leaves WHERE user_id=$1 ORDER BY from_date DESC LIMIT 50', [u.id]),
    att: await one(`SELECT count(*) FILTER (WHERE status IN ('present','approved'))::int present, count(*) FILTER (WHERE status='pending')::int pending, count(*) FILTER (WHERE status='rejected')::int rejected FROM attendance WHERE user_id=$1 AND day >= date_trunc('month', CURRENT_DATE)`, [u.id]) });
}));
r.put('/staff/:id', OWNER, h(async (req, res) => {
  const d = req.body; const set = [], p = [req.params.id];
  for (const k of PROFILE) if (k in d) { p.push(d[k] === '' ? null : k === 'field_staff' ? !!d[k] : d[k]); set.push(`${k}=$${p.length}`); }
  if (set.length) await q(`UPDATE users SET ${set.join(',')} WHERE id=$1`, p);
  if (d.photo_id) await q('UPDATE media SET private=true WHERE id=$1', [d.photo_id]);
  await audit(req, 'update', 'staff', req.params.id); res.json({ ok: true });
}));
r.post('/staff/:id/docs', OWNER, h(async (req, res) => { const d = req.body; await q('UPDATE media SET private=true WHERE id=$1', [d.media_id]);
  res.json(await one('INSERT INTO staff_docs(user_id,kind,title,media_id) VALUES($1,$2,$3,$4) RETURNING *', [req.params.id, d.kind || 'other', d.title || null, d.media_id])); }));
r.delete('/staff/:id/docs/:did', OWNER, h(async (req, res) => { const x = await one('DELETE FROM staff_docs WHERE id=$1 AND user_id=$2 RETURNING media_id', [req.params.did, req.params.id]); if (x) await q('DELETE FROM media WHERE id=$1', [x.media_id]); res.json({ ok: true }); }));
r.post('/staff/:id/refs', OWNER, h(async (req, res) => { const d = req.body; res.json(await one('INSERT INTO staff_refs(user_id,name,relation,phone,note) VALUES($1,$2,$3,$4,$5) RETURNING *', [req.params.id, d.name, d.relation || null, normPhone(d.phone) || d.phone || null, d.note || null])); }));
r.delete('/staff/:id/refs/:rid', OWNER, h(async (req, res) => { await q('DELETE FROM staff_refs WHERE id=$1 AND user_id=$2', [req.params.rid, req.params.id]); res.json({ ok: true }); }));

// ---------- employee policy ----------
r.get('/policy', h(async (req, res) => { const s = await getSettings(); const v = +s.policy_version || 0;
  res.json({ version: v, text: s.employee_policy || '', accepted: v ? !!(await one('SELECT 1 FROM policy_acceptances WHERE user_id=$1 AND version=$2', [req.user.id, v])) : true }); }));
r.post('/policy/accept', h(async (req, res) => { const s = await getSettings(); const v = +s.policy_version || 0; if (!v) return res.json({ ok: true });
  await q('INSERT INTO policy_acceptances(user_id,version,ip) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [req.user.id, v, req.ip]); await audit(req, 'accept', 'policy', v); res.json({ ok: true }); }));
r.put('/policy', OWNER, h(async (req, res) => { const s = await getSettings(true); const text = String(req.body.text || ''); const v = (+s.policy_version || 0) + (text.trim() !== (s.employee_policy || '').trim() ? 1 : 0);
  await setSetting('employee_policy', text); await setSetting('policy_version', String(v));
  const st = await q(`SELECT u.id, u.name, u.role, pa.accepted_at FROM users u LEFT JOIN policy_acceptances pa ON pa.user_id=u.id AND pa.version=$1 WHERE u.active AND u.role<>'owner' ORDER BY u.name`, [v]);
  res.json({ version: v, staff: st }); }));
r.get('/policy/status', OWNER, h(async (req, res) => { const s = await getSettings(); const v = +s.policy_version || 0;
  res.json({ version: v, text: s.employee_policy || '', staff: await q(`SELECT u.id, u.name, u.role, pa.accepted_at FROM users u LEFT JOIN policy_acceptances pa ON pa.user_id=u.id AND pa.version=$1 WHERE u.active AND u.role<>'owner' ORDER BY u.name`, [v]) }); }));

// ---------- leave ----------
r.get('/leaves', h(async (req, res) => {
  const own = req.user.role !== 'owner' || req.query.mine === '1';
  res.json(await q(`SELECT l.*, u.name, u.role, d.name decided_by_name, (l.to_date - l.from_date + 1) days FROM leaves l JOIN users u ON u.id=l.user_id LEFT JOIN users d ON d.id=l.decided_by
    WHERE ${own ? 'l.user_id=$1' : '($1::int IS NOT NULL OR true)'} ${req.query.status ? "AND l.status=" + "'" + String(req.query.status).replace(/[^a-z]/g, '') + "'" : ''} ORDER BY (l.status='pending') DESC, l.from_date DESC LIMIT 300`, [req.user.id]));
}));
r.post('/leaves', h(async (req, res) => {
  const d = req.body; if (!d.from_date || !d.to_date || d.to_date < d.from_date) return res.status(400).json({ error: 'Select valid dates' });
  if (!d.reason) return res.status(400).json({ error: 'Please write the reason' });
  const l = await one('INSERT INTO leaves(user_id,from_date,to_date,type,half_day,reason) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [req.user.id, d.from_date, d.to_date, d.type || 'casual', !!d.half_day, d.reason]);
  await notifyRole('owner', `Leave request: ${req.user.name}`, `${d.type || 'casual'} · ${d.from_date}${d.to_date !== d.from_date ? ' → ' + d.to_date : ''} · ${d.reason}`, '/crm#/team?tab=leaves');
  res.json(l);
}));
r.post('/leaves/:id/cancel', h(async (req, res) => res.json(await one(`UPDATE leaves SET status='cancelled' WHERE id=$1 AND user_id=$2 AND status='pending' RETURNING *`, [req.params.id, req.user.id]) || { error: 'Cannot cancel' })));
r.post('/leaves/:id/decide', OWNER, h(async (req, res) => {
  const ok = !!req.body.approve;
  const l = await one(`UPDATE leaves SET status=$2, decided_by=$3, decided_at=now(), decision_note=$4 WHERE id=$1 RETURNING *`, [req.params.id, ok ? 'approved' : 'rejected', req.user.id, req.body.note || null]);
  if (l) await notifyUser(l.user_id, `Leave ${ok ? 'approved ✓' : 'rejected'}`, `${new Date(l.from_date).toLocaleDateString('en-IN')}${l.to_date > l.from_date ? ' → ' + new Date(l.to_date).toLocaleDateString('en-IN') : ''}${req.body.note ? ' · ' + req.body.note : ''}`, '/app#/me');
  await audit(req, ok ? 'approve' : 'reject', 'leave', req.params.id); res.json(l);
}));

module.exports = r;
