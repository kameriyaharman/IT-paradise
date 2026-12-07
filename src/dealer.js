// Dealer portal: registration, login (cookie), dealer prices, cart → order in CRM
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { q, one, getSettings } = require('./db');
const { SECRET } = require('./auth');

const COOKIE = 'itp_dealer';
async function getDealer(req) {
  const t = req.cookies && req.cookies[COOKIE];
  if (!t) return null;
  try {
    const p = jwt.verify(t, SECRET);
    if (!p.dealer) return null;
    const d = await one('SELECT id,firm,name,phone,email,gstin,city,address,status,customer_id,payment_terms FROM dealers WHERE id=$1', [p.dealer]);
    return d && d.status === 'approved' ? d : (d ? { ...d, pending: true } : null);
  } catch (e) { return null; }
}
function setCookie(res, id) {
  res.cookie(COOKIE, jwt.sign({ dealer: id }, SECRET, { expiresIn: '30d' }), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 30 * 864e5 });
}
async function login(email, password) {
  const d = await one('SELECT * FROM dealers WHERE lower(email)=lower($1) OR right(regexp_replace(coalesce(phone,\'\'),\'\\D\',\'\',\'g\'),10)=right(regexp_replace($1,\'\\D\',\'\',\'g\'),10)', [String(email || '').trim()]);
  if (!d || !(await bcrypt.compare(String(password || ''), d.password_hash))) return null;
  await q('UPDATE dealers SET last_login=now() WHERE id=$1', [d.id]);
  return d;
}

// Place order from the dealer cart → quotation (dealer prices) → sales order + invoice in CRM
async function placeOrder(dealer, items, note) {
  const W = require('./workflows');
  const { notifyRole } = require('./notify');
  const s = await getSettings();
  const ids = items.map(i => +i.id).filter(Boolean);
  const prods = await q('SELECT id,name,price,dealer_price,gst_rate FROM products WHERE id = ANY($1) AND published', [ids]);
  const lines = items.map(i => { const p = prods.find(x => x.id === +i.id); if (!p) return null; const rate = +p.dealer_price > 0 ? +p.dealer_price : +p.price; return { product_id: p.id, description: p.name, qty: Math.max(1, parseInt(i.qty) || 1), rate, gst_rate: +p.gst_rate }; }).filter(Boolean);
  if (!lines.length) throw Object.assign(new Error('Cart is empty'), { status: 400 });
  const system = { id: null, role: 'owner', name: 'Dealer portal' };
  const qt = await W.saveQuotation({ customer_id: dealer.customer_id, items: lines, payment_terms: dealer.payment_terms || s.dealer_payment_terms || '100% advance', notes: `Dealer order — ${dealer.firm}${note ? ' · ' + note : ''}`, reference: 'Dealer portal' }, system);
  await q('UPDATE quotations SET dealer_id=$2 WHERE id=$1', [qt.id, dealer.id]);
  const order = await W.convertToOrder(qt.id, system);
  await q(`UPDATE orders SET dealer_id=$2, source='dealer', notes=$3 WHERE id=$1`, [order.id, dealer.id, note || null]);
  await notifyRole('owner', `Dealer order ${order.number}`, `${dealer.firm} · ${W.inr(order.total)}`, `/crm#/orders/${order.id}`);
  await notifyRole('sales', `Dealer order ${order.number}`, `${dealer.firm} · ${W.inr(order.total)}`, `/crm#/orders/${order.id}`).catch(() => {});
  return order;
}

module.exports = { getDealer, setCookie, login, placeOrder, COOKIE };
