// Browser push (laptop Chrome/Edge, Android Chrome, iPhone home-screen app) — VAPID keys are generated once and kept in settings.
const { q, one, getSettings, setSetting } = require('./db');
let wp = null; try { wp = require('web-push'); } catch (e) { wp = null; }
let ready = null;
async function keys() {
  if (!wp) return null;
  if (ready) return ready;
  const s = await getSettings();
  let pub = s.vapid_public, priv = s.vapid_private;
  if (!pub || !priv) { const k = wp.generateVAPIDKeys(); pub = k.publicKey; priv = k.privateKey; await setSetting('vapid_public', pub); await setSetting('vapid_private', priv); }
  wp.setVapidDetails('mailto:' + (s.email_from || s.email || 'admin@itparadise.in').replace(/^.*<|>.*$/g, ''), pub, priv);
  ready = { pub }; return ready;
}
async function pushTo(userId, payload) {
  if (!wp) return;
  const subs = await q('SELECT * FROM push_subs WHERE user_id=$1', [userId]);
  if (!subs.length) return;
  await keys();
  const st = await getSettings(); const ic = st.logo_icon_id || st.logo_id; payload.icon = ic ? `/media/${ic}?w=192` : '/static/img/logo.svg';
  for (const sub of subs) {
    try { await wp.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 86400 }); }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await q('DELETE FROM push_subs WHERE id=$1', [sub.id]); }
  }
}
module.exports = { keys, pushTo, available: () => !!wp };
