// Outbound communication: WhatsApp Cloud API, email (SMTP), in-app notifications.
const { q, one, getSettings } = require('./db');

function normPhone(p) {
  if (!p) return '';
  let d = String(p).replace(/\D/g, '');
  if (d.length === 10) d = '91' + d;
  if (d.length === 11 && d.startsWith('0')) d = '91' + d.slice(1);
  return d;
}
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);

async function waConfigured() {
  const s = await getSettings();
  return !!(s.wa_token && s.wa_phone_id);
}

async function graph(pathname, body) {
  const s = await getSettings();
  const r = await fetch(`https://graph.facebook.com/v21.0/${pathname}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${s.wa_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || `WhatsApp API ${r.status}`);
  return j;
}

/**
 * Send a WhatsApp message. opts: { text } | { template, lang, params } | { document: url, filename, caption }
 * Logs into messages table (inbox history). If API isn't configured, the message is stored with
 * status 'not_configured' so nothing is silently lost.
 */
async function sendWhatsApp(phone, opts, ctx = {}) {
  const to = normPhone(phone);
  if (!to) return { ok: false, error: 'No phone' };
  const s = await getSettings();
  let body = opts.text || opts.caption || (opts.template ? `[template:${opts.template}] ${(opts.params || []).join(' | ')}` : '');
  if (opts.document) body = `${opts.caption || ''}\n📎 ${opts.filename || 'document'}: ${opts.document}`.trim();
  if (opts.image) body = `${opts.caption || ''}\n🖼 ${opts.image}`.trim();
  let status = 'not_configured', waId = null, error = null;
  if (s.wa_token && s.wa_phone_id) {
    try {
      let payload;
      if (opts.template) {
        payload = { messaging_product: 'whatsapp', to, type: 'template', template: { name: opts.template, language: { code: opts.lang || 'en' },
          components: opts.params && opts.params.length ? [{ type: 'body', parameters: opts.params.map(t => ({ type: 'text', text: String(t) })) }] : [] } };
      } else if (opts.image) {
        payload = { messaging_product: 'whatsapp', to, type: 'image', image: { link: opts.image, caption: opts.caption } };
      } else if (opts.document) {
        payload = { messaging_product: 'whatsapp', to, type: 'document', document: { link: opts.document, filename: opts.filename, caption: opts.caption } };
      } else {
        payload = { messaging_product: 'whatsapp', to, type: 'text', text: { body: opts.text, preview_url: true } };
      }
      const j = await graph(`${s.wa_phone_id}/messages`, payload);
      waId = j.messages && j.messages[0] && j.messages[0].id; status = 'sent';
    } catch (e) { status = 'failed'; error = e.message; }
  }
  await q(`INSERT INTO messages(channel,lead_id,phone,direction,body,wa_id,status,user_id,is_bot) VALUES('whatsapp',$1,$2,'out',$3,$4,$5,$6,$7)`,
    [ctx.leadId || null, to, body, waId, status, ctx.userId || null, !!ctx.bot]);
  if (status !== 'sent') await q('INSERT INTO outbox(channel,to_addr,template,body,status,error) VALUES($1,$2,$3,$4,$5,$6)', ['whatsapp', to, opts.template || null, body, status, error]);
  return { ok: status === 'sent', status, error, waLink: `https://wa.me/${to}?text=${encodeURIComponent(body.slice(0, 1500))}` };
}

let transporter = null;
// Branded HTML version of a plain-text email (links become clickable, line breaks kept)
function emailHtml(s, text, opts = {}) {
  const esc = (x) => String(x || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#1373C9">$1</a>').replace(/\n/g, '<br>');
  const base = String(s.public_url || '').replace(/\/$/, '');
  const logo = s.logo_id && base ? `<img src="${base}/media/${s.logo_id}?w=240" alt="" style="height:38px;max-width:200px;object-fit:contain">` : `<b style="font-size:18px;color:#0B1F44">${esc(s.company_name || 'IT PARADISE')}</b>`;
  const btn = opts.button ? `<p style="margin:22px 0 4px"><a href="${opts.button.url}" style="background:#1373C9;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;display:inline-block">${esc(opts.button.label)}</a></p>` : '';
  const unsub = opts.unsubscribe ? `<br><a href="${opts.unsubscribe}" style="color:#8A97AA">Unsubscribe</a>` : '';
  return `<!doctype html><html><body style="margin:0;background:#F2F5F9;font-family:Segoe UI,Arial,sans-serif;color:#22324A"><div style="max-width:600px;margin:0 auto;padding:24px 14px">
<div style="background:#fff;border-radius:14px;overflow:hidden;border:1px solid #E3E9F2"><div style="padding:18px 24px;border-bottom:3px solid #1E9BE0">${logo}</div>
<div style="padding:24px;font-size:14.5px;line-height:1.6">${opts.html || body}${btn}</div></div>
<p style="text-align:center;font-size:12px;color:#8A97AA;margin:14px 0">${esc(s.company_name || 'IT PARADISE')}${s.address ? ' · ' + esc(s.address) : ''}${s.phone_sales ? ' · ' + esc(s.phone_sales) : ''}${base ? ` · <a href="${base}" style="color:#8A97AA">${base.replace(/^https?:\/\//, '')}</a>` : ''}${unsub}</p></div></body></html>`;
}
// Email: Resend (API key) or any SMTP server. attachments: [{ filename, content: Buffer, contentType }]
async function sendEmail(to, subject, text, attachments, opts = {}) {
  const s = await getSettings();
  const provider = s.email_provider || (s.resend_api_key ? 'resend' : s.smtp_host ? 'smtp' : '');
  const toList = (Array.isArray(to) ? to : String(to || '').split(/[,;]\s*/)).map(x => String(x).trim()).filter(x => /@/.test(x));
  if (!provider || !toList.length) {
    await q('INSERT INTO outbox(channel,to_addr,body,status) VALUES($1,$2,$3,$4)', ['email', toList.join(','), subject + '\n' + text, toList.length ? 'not_configured' : 'no_address']);
    return { ok: false, status: toList.length ? 'not_configured' : 'no_address' };
  }
  const from = s.email_from || s.smtp_from || `${s.company_name || 'IT Paradise'} <${s.smtp_user || 'noreply@itparadise.in'}>`;
  const replyTo = opts.replyTo || s.email_reply_to || undefined;
  const html = opts.noHtml ? undefined : emailHtml(s, text, opts);
  try {
    if (provider === 'resend') {
      if (!s.resend_api_key) throw new Error('Resend API key missing (Settings › Email)');
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + s.resend_api_key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: toList, subject, text, html, reply_to: replyTo, headers: opts.headers,
          attachments: (attachments || []).map(a => ({ filename: a.filename, content: Buffer.isBuffer(a.content) ? a.content.toString('base64') : Buffer.from(a.content || '').toString('base64') })) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || j.error || ('Resend error ' + r.status));
      await q('INSERT INTO outbox(channel,to_addr,body,status) VALUES($1,$2,$3,$4)', ['email', toList.join(','), subject, 'sent']).catch(() => {});
      return { ok: true, id: j.id };
    }
    const nodemailer = require('nodemailer');
    if (!transporter || transporter._host !== s.smtp_host) {
      transporter = nodemailer.createTransport({ host: s.smtp_host, port: +s.smtp_port || 587, secure: +s.smtp_port === 465, auth: { user: s.smtp_user, pass: s.smtp_pass } });
      transporter._host = s.smtp_host;
    }
    await transporter.sendMail({ from, to: toList, subject, text, html, replyTo, attachments, headers: opts.headers });
    return { ok: true };
  } catch (e) {
    await q('INSERT INTO outbox(channel,to_addr,body,status,error) VALUES($1,$2,$3,$4,$5)', ['email', toList.join(','), subject, 'failed', e.message]);
    return { ok: false, error: e.message };
  }
}
// Team alert emails (new lead, new ticket, dealer request…) go to the address(es) in Settings › Email › Alerts
async function alertEmail(kind, subject, text, opts) {
  const s = await getSettings();
  if (s['email_alert_' + kind] === '0') return { ok: false, status: 'off' };
  const to = s.email_alerts_to || s.email; if (!to) return { ok: false, status: 'no_address' };
  return sendEmail(to, subject, text, null, opts);
}
// Customer emails can be switched off one by one in Settings › Email
async function customerEmail(kind, to, subject, text, attachments, opts) {
  const s = await getSettings();
  if (s['email_cust_' + kind] === '0' || !to) return { ok: false, status: 'off' };
  return sendEmail(to, subject, text, attachments, opts);
}

async function notifyUser(userId, title, body, link) {
  if (!userId) return;
  // same alert for the same record twice within a few seconds (two code paths) → keep one
  const dup = await one(`SELECT id FROM notifications WHERE user_id=$1 AND link=$2 AND created_at > now() - interval '15 seconds' LIMIT 1`, [userId, link || '']).catch(() => null);
  if (dup && link) return;
  const n = await one('INSERT INTO notifications(user_id,title,body,link) VALUES($1,$2,$3,$4) RETURNING id', [userId, title, body || '', link || '']);
  require('./push').pushTo(userId, { id: n && n.id, title, body: body || '', link: link || '/crm#/' }).catch(() => {});
  // Optional: WhatsApp alert to staff member if enabled
  const s = await getSettings();
  if (s.staff_wa_alerts === '1') {
    const u = await one('SELECT phone FROM users WHERE id=$1', [userId]);
    if (u && u.phone) sendWhatsApp(u.phone, { text: `🔔 ${title}\n${body || ''}` }).catch(() => {});
  }
}
async function notifyRole(role, title, body, link) {
  const users = await q('SELECT id FROM users WHERE role=$1 AND active', [role]);
  for (const u of users) await notifyUser(u.id, title, body, link);
}

module.exports = { alertEmail, customerEmail, emailHtml, sendWhatsApp, sendEmail, notifyUser, notifyRole, normPhone, last10, waConfigured };
