// Notifies the owner (and the person handling the record) whenever a voucher's status changes
// or a new lead / ticket / voucher is created from the CRM or app — without touching every route.
const { q, one } = require('./db');
const { notifyUser } = require('./notify');

const E = {
  quotations: { t: 'quotations', f: 'status', label: 'Quotation', who: ['user_id'], link: (r) => `/crm#/quotations/${r.id}` },
  orders: { t: 'orders', f: 'status', label: 'Order', who: ['user_id', 'technician_id'], link: (r) => `/crm#/orders/${r.id}` },
  jobs: { t: 'jobs', f: 'status', label: 'Ticket', who: ['technician_id'], link: () => '/crm#/service', title: (r) => r.title },
  'purchase-orders': { t: 'purchase_orders', f: 'status', label: 'Purchase order', who: [], link: () => '/crm#/purchase' },
  amcs: { t: 'amcs', f: 'status', label: 'AMC', who: [], link: () => '/crm#/amc', title: (r) => r.title },
  leads: { t: 'leads', f: 'stage', label: 'Lead', who: ['owner_id'], link: (r) => `/crm#/leads/${r.id}`, title: (r) => r.name },
};
const CREATE = { // POST /api/<path> that creates a record
  jobs: 'New ticket', 'jobs/carry-in': 'New carry-in ticket', quotations: 'New quotation', invoices: 'New invoice', 'purchase-orders': 'New purchase order',
};
const nice = (s) => String(s || '').replace(/_/g, ' ');

async function recipients(cfg, row, actorId) {
  const ids = new Set((await q(`SELECT id FROM users WHERE role='owner' AND active`)).map(u => u.id));
  for (const k of cfg ? cfg.who : []) if (row[k]) ids.add(row[k]);
  ids.delete(actorId);
  return [...ids];
}

function watch(req, res, next) {
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
  const path = req.path.replace(/^\/+|\/+$/g, '');
  const m = path.match(/^([a-z-]+)\/(\d+)(?:\/.*)?$/);
  const cfg = m && E[m[1]];
  const createLabel = !m && CREATE[path];
  if (!cfg && !createLabel) return next();
  (async () => {
    let before = null;
    if (cfg) before = await one(`SELECT ${cfg.f} AS st FROM ${cfg.t} WHERE id=$1`, [m[2]]).catch(() => null);
    res.on('finish', () => {
      if (res.statusCode >= 300 || !req.user) return;
      (async () => {
        const actor = req.user;
        if (cfg && before) {
          const row = await one(`SELECT * FROM ${cfg.t} WHERE id=$1`, [m[2]]);
          if (!row || row[cfg.f] === before.st) return;
          const c = row.customer_id ? await one('SELECT name FROM customers WHERE id=$1', [row.customer_id]) : null;
          const name = row.number || (cfg.title && cfg.title(row)) || '#' + row.id;
          const title = `${cfg.label} ${name}: ${nice(before.st)} → ${nice(row[cfg.f])}`;
          const body = [c && c.name, cfg.title && row.number ? cfg.title(row) : '', `by ${actor.name}`].filter(Boolean).join(' · ');
          for (const id of await recipients(cfg, row, actor.id)) await notifyUser(id, title, body, cfg.link(row));
        } else if (createLabel && res.locals.created) {
          const r = res.locals.created;
          const title = `${createLabel}${r.number ? ' ' + r.number : ''}${r.name ? ': ' + r.name : ''}`;
          const body = [r.customer, r.title || r.need || r.issue, r.total ? '₹' + Math.round(r.total).toLocaleString('en-IN') : '', `by ${actor.name}`].filter(Boolean).join(' · ');
          for (const id of await recipients(null, r, actor.id)) await notifyUser(id, title, body, r.link || '/crm#/');
        }
      })().catch((e) => console.error('watch notify', e.message));
    });
    next();
  })().catch(() => next());
}

// Routes that create something can't tell us the new row in a generic way, so capture the JSON body.
function captureCreated(req, res, next) {
  const path = req.path.replace(/^\/+|\/+$/g, '');
  if (req.method !== 'POST' || !CREATE[path]) return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    try {
      const r = body && (body.lead || body.job || body.quotation || body.order || body.invoice || body.payment || body);
      if (r && r.id && res.statusCode < 300) {
        const link = { leads: `/crm#/leads/${r.id}`, quotations: `/crm#/quotations/${r.id}`, orders: `/crm#/orders/${r.id}` }[path] || (path.startsWith('jobs') ? '/crm#/service' : path === 'invoices' || path === 'payments' ? '/crm#/payments' : '/crm#/purchase');
        res.locals.created = { id: r.id, number: r.number, name: path === 'leads' ? r.name : '', title: r.title, need: r.need, issue: r.issue, total: r.total || r.amount, link,
          customer: r.customer_name || r.cname };
      }
    } catch (e) { /* ignore */ }
    return json(body);
  };
  next();
}

module.exports = { watch, captureCreated };
