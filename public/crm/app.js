import { html, render, useState, useEffect, api, auth, useRoute, go, Ic, initials, toast, Btn, useForm, F, ago, PolicyGate , useAlerts, PushToggle } from './ui.js';
import * as S from './p-sales.js';
import * as MK from './p-mkt.js';
import * as AI from './p-ai.js';
import * as Q from './p-quote.js';
import * as O from './p-ops.js';
import * as A from './p-admin.js';
import * as A2 from './p-admin2.js';

const MOBILE = location.pathname.startsWith('/app');
const ADMIN = location.pathname.startsWith('/admin');

export function Login({ onDone }) {
  const [v, bind] = useForm({ email: '', password: '' });
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e && e.preventDefault(); setErr('');
    try { const r = await api('auth/login', { body: { email: v.email, password: v.password } }); auth.set(r.token); onDone(r.user); }
    catch (x) { setErr(x.message); }
  };
  return html`<div class="login"><form class="lbox" onSubmit=${submit}>
    <div class="lbrand"><img src="/logo" width="46"/><div><b>IT PARADISE</b><small>${MOBILE ? 'STAFF APP' : ADMIN ? 'WEBSITE ADMIN' : 'BUSINESS CRM'}</small></div></div>
    ${MOBILE && html`<p class="muted small center">Owner, Sales and Technician — one login, the app opens your role automatically.</p>`}
    <${F} l="Email or mobile"><input ...${bind('email')} autocomplete="username" required/></${F}>
    <${F} l="Password"><input type="password" ...${bind('password')} autocomplete="current-password" required/></${F}>
    ${err && html`<p class="t-red small">${err}</p>`}
    <button class="btn b-pri big">Login</button>
    <p class="muted small center">Forgot password? Ask the owner to reset it from Team.</p>
    ${!ADMIN && !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) && /Android/.test(navigator.userAgent) && html`<a class="dealer-entry" href="/download/app"><b>⬇ Download the Android app</b><span>Staff app — notifications, camera, WhatsApp PDF sending</span></a>`}
    ${!ADMIN && html`<a class="dealer-entry" href="/dealer/login?app=1"><b>Dealer / reseller?</b><span>Login to dealer portal — dealer prices, cart & orders →</span></a>`}
    ${MOBILE && /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone && html`<p class="ios-tip">iPhone: tap <b>Share</b> → <b>Add to Home Screen</b> to install the IT Paradise app.</p>`}${!MOBILE && html`<p class="small center"><a class="t-blue" href="/download/app">Download staff Android app</a></p>`}
  </form></div>`;
}

function Notifs({ onClose }) {
  const [d, setD] = useState(null);
  useEffect(() => { api('notifications').then(setD); api('notifications/read', { body: {} }); }, []);
  return html`<div class="drop notif" onClick=${(e) => e.stopPropagation()}>
    <div class="drop-h"><b>Notifications</b><button class="icbtn" onClick=${onClose}><${Ic} n="x" s=${16}/></button></div><${PushToggle}/>
    ${!d ? html`<div class="spin"><span></span></div>` : !d.items.length ? html`<div class="empty">No notifications</div>` :
      d.items.map(n => html`<a class=${'nrow' + (n.read ? '' : ' unread')} href=${(n.link || '').replace(/^\/crm/, '').replace(/^\/app/, '') || '#/'} onClick=${onClose}><b>${n.title}</b><span>${n.body}</span><small>${ago(n.created_at)}</small></a>`)}
  </div>`;
}

function GlobalSearch() {
  const [q, setQ] = useState(''); const [res, setRes] = useState([]);
  useEffect(() => { if (q.length < 2) return setRes([]); const t = setTimeout(() => api('search?q=' + encodeURIComponent(q)).then(setRes).catch(() => { }), 250); return () => clearTimeout(t); }, [q]);
  return html`<div class="gsearch"><div class="srch"><${Ic} n="search" s=${16}/><input placeholder="Search lead, customer, invoice, serial…" value=${q} onInput=${(e) => setQ(e.target.value)}/></div>
    ${res.length > 0 && html`<div class="pick-list">${res.map(r => html`<a href=${r.link} onClick=${() => setQ('')}><span><small class="t-blue">${r.type}</small> ${r.label}</span><small>${r.sub || ''}</small></a>`)}</div>`}</div>`;
}

const NAV = [
  ['SALES', [['/', 'Dashboard', 'dash'], ['/inbox', 'WhatsApp inbox', 'chat'], ['/leads', 'Leads & pipeline', 'funnel'], ['/followups', 'Follow-ups', 'phone'], ['/templates', 'WhatsApp templates', 'wa'], ['/marketing', 'Marketing (social & email)', 'send'], ['/quotations', 'Quotations', 'doc'], ['/quote-templates', 'Quotation templates', 'list'], ['/orders', 'Orders & invoices', 'cart'], ['/payments', 'Payments & dues', 'rupee'], ['/customers', 'Customers', 'user']]],
  ['OPERATIONS', [['/stock', 'Stock & purchase', 'box'], ['/service', 'Service & AMC', 'tool'], ['/team', 'Team & tasks', 'users', 'owner']]],
  ['INSIGHTS', [['/insights', 'AI insights', 'star', 'owner'], ['/reports', 'Reports', 'chart', 'owner'], ['/automations', 'Automations', 'zap', 'owner']]],
  ['SETUP', [['/settings', 'Settings & integrations', 'gear', 'owner']]],
];

function Shell({ user, route, children, onLogout }) {
  const [menu, setMenu] = useState(false); const [notif, setNotif] = useState(false); const [unread, setUnread] = useState(0); const [pol, setPol] = useState(!!(auth.me && auth.me.policy_pending));
  useEffect(() => { const t = setTimeout(() => { if (auth.me && auth.me.policy_pending) setPol(true); }, 1500); return () => clearTimeout(t); }, []);
  useAlerts(setUnread);
  const base = '/' + (route.split(/[/?]/)[1] || '');
  return html`<div class=${'shell' + (menu ? ' menu-open' : '')} onClick=${() => notif && setNotif(false)}>${pol && html`<${PolicyGate} onDone=${() => setPol(false)}/>`}
    <aside class="side">
      <a class="brand" href="#/"><img src="/logo" width="34"/><div><b>IT PARADISE</b><small>TECHNOLOGY. INTEGRATED.</small></div></a>
      <div class="side-tag">BUSINESS CRM</div>
      ${NAV.map(([g, items]) => { const vis = items.filter(i => !i[3] || i[3] === user.role); return vis.length > 0 && html`<div class="ngroup"><div class="nlabel">${g}</div>${vis.map(([p, l, ic]) => html`<a href=${'#' + p} class=${base === p || (p === '/' && base === '/') ? 'on' : ''} onClick=${() => setMenu(false)}><${Ic} n=${ic}/>${l}</a>`)}</div>`; })}
      <div class="side-foot">${user.role === 'owner' && html`<a href="/admin"><${Ic} n="globe" s=${15}/> Website admin</a>`}<a href="/" target="_blank"><${Ic} n="ext" s=${15}/> View website</a><a href="/app"><${Ic} n="phone" s=${15}/> Mobile app view</a><a href="/download/app"><${Ic} n="download" s=${15}/> Download Android app</a></div>
    </aside>
    <div class="main">
      <header class="top">
        <button class="icbtn burger" onClick=${() => setMenu(!menu)}><${Ic} n="list"/></button>
        <${GlobalSearch}/>
        <div class="top-r">
          ${user.role !== 'tech' && html`<a class="btn b-pri" href="#/leads?new=1"><${Ic} n="plus" s=${16}/> New</a>`}
          <button class="icbtn bell" onClick=${(e) => { e.stopPropagation(); setNotif(!notif); setUnread(0); }}><${Ic} n="bell"/>${unread > 0 && html`<i>${unread}</i>`}</button>
          ${notif && html`<${Notifs} onClose=${() => setNotif(false)}/>`}
          <div class="me" title=${user.name + ' · ' + user.role}><span class="av">${initials(user.name)}</span><div><b>${user.name}</b><small>${{ owner: 'Owner / Admin', sales: 'Sales executive', tech: 'Technician' }[user.role]}</small></div>
            <button class="icbtn" title="Logout" onClick=${onLogout}><${Ic} n="logout" s=${16}/></button></div>
        </div>
      </header>
      <div class="page">${children}</div>
    </div>
  </div>`;
}

function Router({ route, user }) {
  const [path] = route.split('?'); const p = path.split('/').filter(Boolean);
  const own = user.role === 'owner';
  switch (p[0] || '') {
    case '': return html`<${S.Dashboard} user=${user}/>`;
    case 'inbox': return html`<${S.Inbox} phone=${p[1]} user=${user}/>`;
    case 'leads': return p[1] ? html`<${S.LeadDetail} id=${p[1]} user=${user}/>` : html`<${S.Leads} user=${user}/>`;
    case 'followups': return html`<${S.Followups} user=${user}/>`;
    case 'templates': return html`<${S.Templates} user=${user}/>`;
    case 'marketing': return html`<${MK.Marketing} user=${user}/>`;
    case 'insights': return html`<${AI.Insights}/>`;
    case 'customers': return p[1] ? html`<${S.CustomerDetail} id=${p[1]} user=${user}/>` : html`<${S.Customers}/>`;
    case 'quote-templates': return html`<${Q.QuoteTemplates} user=${user}/>`;
    case 'quotations': return p[1] ? html`<${Q.QuoteEditor} id=${p[1]} user=${user}/>` : html`<${Q.Quotations} user=${user}/>`;
    case 'orders': return p[1] ? html`<${Q.OrderDetail} id=${p[1]} user=${user}/>` : html`<${Q.Orders} user=${user}/>`;
    case 'payments': return html`<${Q.Payments} user=${user}/>`;
    case 'stock': return html`<${O.Stock} user=${user}/>`;
    case 'service': return html`<${O.Service} user=${user}/>`;
    case 'jobs': return html`<${O.JobDetail} id=${p[1]} user=${user}/>`;
    case 'serial': return html`<${O.SerialView} serial=${decodeURIComponent(p[1] || '')}/>`;
    case 'team': return own ? html`<${O.Team}/>` : null;
    case 'reports': return own ? html`<${O.Reports}/>` : null;
    case 'automations': return own ? html`<${O.Automations}/>` : null;
    case 'website': location.href = '/admin'; return null;
    case 'settings': return own ? html`<${A.Settings} user=${user}/>` : null;
    default: return html`<div class="empty">Page not found</div>`;
  }
}

const ANAV = [['WEBSITE', [['/', 'Overview', 'dash'], ['/guide', 'What is edited where', 'search'], ['/products', 'Products', 'box'], ['/categories', 'Categories', 'list'], ['/brands', 'Brands', 'doc'], ['/sectors', 'Solutions by sector', 'users'], ['/banners', 'Home banners & videos', 'camera'], ['/testimonials', 'Testimonials', 'star'], ['/pages', 'Pages', 'doc'], ['/gallery', 'Photo gallery', 'camera'], ['/catalogue', 'PDF catalogue', 'download']]],
  ['SALES', [['/enquiries', 'Website enquiries', 'chat'], ['/dealers', 'Dealers', 'users']]], ['SETTINGS', [['/appearance', 'Appearance & layout', 'edit'], ['/menu', 'Menu & page positions', 'list'], ['/texts', 'Website text (word to word)', 'doc'], ['/settings', 'Contact, about & SEO', 'gear'], ['/account', 'My account', 'user']]]];
function AdminShell({ user, route, onLogout }) {
  const [menu, setMenu] = useState(false);
  const [path] = route.split('?'); const p = path.split('/').filter(Boolean); const base = '/' + (p[0] || '');
  if (user.role !== 'owner') return html`<div class="login"><div class="lbox"><h3>Website admin is for the owner / admin account only.</h3><a class="btn b-pri" href="/crm">Go to CRM</a><button class="btn b-ghost" onClick=${onLogout}>Logout</button></div></div>`;
  const page = (() => { switch (p[0] || '') {
    case '': return html`<${A.AdminHome}/>`;
    case 'products': return p[1] ? html`<${A.ProductEdit} id=${p[1]}/>` : html`<div><div class="ph"><h1>Products</h1></div><${A.ProductList}/></div>`;
    case 'categories': return p[1] ? html`<${A2.CategoryEdit} id=${p[1]}/>` : html`<${A2.Categories}/>`;
    case 'brands': case 'sectors': case 'banners': case 'gallery': return html`<div><div class="ph"><h1>${{ brands: 'Brands', sectors: 'Solutions by sector', banners: 'Home banners & videos', gallery: 'Photo gallery' }[p[0]]}</h1></div>${p[0] === 'banners' && html`<p class="muted">The home page slider. Link each banner to a category and add a short video (or YouTube link) — clicking the banner opens that category page.</p>`}<${A.Simple} t=${p[0]}/></div>`;
    case 'reviews': return html`<${A2.Reviews}/>`;
    case 'testimonials': return html`<${A2.Testimonials}/>`;
    case 'dealers': return html`<${A2.Dealers}/>`;
    case 'menu': return html`<${A2.MenuEditor}/>`;
    case 'texts': return html`<${A2.WebsiteTexts}/>`;
    case 'catalogue': return html`<${A2.Catalogue}/>`;
    case 'guide': return html`<${A2.Guide}/>`;
    case 'pages': return html`<div><div class="ph"><h1>Pages</h1></div><${A.Pages}/></div>`;
    case 'enquiries': return html`<${A.Enquiries}/>`;
    case 'settings': return html`<${A.WebsiteSettings}/>`;
    case 'appearance': return html`<${A.Appearance}/>`;
    case 'account': return html`<div><div class="ph"><h1>My account</h1></div><${A.Account}/></div>`;
    default: return html`<div class="empty">Page not found</div>`; } })();
  return html`<div class=${'shell admin' + (menu ? ' menu-open' : '')}>
    <aside class="side"><a class="brand" href="#/"><img src="/logo" width="34"/><div><b>IT PARADISE</b><small>TECHNOLOGY. INTEGRATED.</small></div></a><div class="side-tag">WEBSITE ADMIN</div>
      ${ANAV.map(([g, items]) => html`<div class="ngroup"><div class="nlabel">${g}</div>${items.map(([h, l, ic]) => html`<a href=${'#' + h} class=${base === h ? 'on' : ''} onClick=${() => setMenu(false)}><${Ic} n=${ic}/>${l}</a>`)}</div>`)}
      <div class="side-foot"><a href="/" target="_blank"><${Ic} n="ext" s=${15}/> View website</a><a href="/crm"><${Ic} n="dash" s=${15}/> Open CRM</a></div></aside>
    <div class="main"><header class="top"><button class="icbtn burger" onClick=${() => setMenu(!menu)}><${Ic} n="list"/></button><div class="gsearch"></div>
      <div class="top-r"><a class="btn b-pri" href="#/products/new"><${Ic} n="plus" s=${16}/> Add product</a><div class="me"><span class="av">${initials(user.name)}</span><div><b>${user.name}</b><small>Website admin</small></div><button class="icbtn" title="Logout" onClick=${onLogout}><${Ic} n="logout" s=${16}/></button></div></div></header>
      <div class="page">${page}</div></div></div>`;
}

function App() {
  const route = useRoute();
  const [user, setUser] = useState(undefined);
  useEffect(() => { if (!auth.token) return setUser(null); api('me').then(d => { auth.user = d.user; auth.me = d; setUser(d.user); }).catch(() => setUser(null)); }, []);
  const logout = async () => { await api('auth/logout', { body: {} }).catch(() => { }); auth.set(null); setUser(null); };
  if (user === undefined) return html`<div class="boot"><img src="/logo" width="56"/></div>`;
  if (!user) return html`<${Login} onDone=${(u) => { auth.user = u; setUser(u); api('me').then(d => auth.me = d); go('/'); }}/>`;
  if (ADMIN) return html`<${AdminShell} user=${user} route=${route} onLogout=${logout}/>`;
  if (MOBILE) return html`<${MobileApp} user=${user} route=${route} onLogout=${logout}/>`;
  if (user.role === 'tech') { location.href = '/app'; return null; }
  return html`<${Shell} user=${user} route=${route} onLogout=${logout}><${Router} route=${route} user=${user}/><//>`;
}

// Inside the Android app: open external / new-tab links in the system browser or the right app (WhatsApp, dialer, maps)
import { native, openExternal } from './ui.js';
if (native()) document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]'); if (!a) return;
  const href = a.getAttribute('href');
  if (/^https?:/.test(href) && (a.target === '_blank' || new URL(href).host !== location.host)) { e.preventDefault(); openExternal(href); }
}, true);
let MobileApp = () => null;
if (MOBILE) { document.body.classList.add('mobile'); MobileApp = (await import('./mobile.js')).MobileApp; }
render(html`<${App}/>`, document.getElementById('app'));
