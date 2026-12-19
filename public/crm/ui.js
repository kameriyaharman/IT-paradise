// Shared UI kit for CRM (desktop) and staff app (mobile)
import { h, render } from 'preact';
import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import htm from 'htm';
export const html = htm.bind(h);
export { h, render, useState, useEffect, useCallback, useRef };

// ---- API ----
const TK = 'itp_token';
export const auth = {
  get token() { try { return localStorage.getItem(TK); } catch (e) { return null; } },
  set(t) { try { t ? localStorage.setItem(TK, t) : localStorage.removeItem(TK); } catch (e) { } },
  user: null,
};
export async function api(path, opts = {}) {
  const o = { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: {}, credentials: 'same-origin' };
  if (auth.token) o.headers.Authorization = 'Bearer ' + auth.token;
  if (opts.body instanceof FormData) o.body = opts.body;
  else if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
  const r = await fetch(path.startsWith('/') ? path : '/api/' + path, o);
  if (r.status === 401 && !path.includes('auth/login')) { auth.set(null); location.hash = '#/login'; throw new Error('Please login again'); }
  const ct = r.headers.get('content-type') || '';
  const j = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error((j && j.error) || 'Request failed');
  return j;
}
export const put = (p, b) => api(p, { method: 'PUT', body: b });
export const patch = (p, b) => api(p, { method: 'PATCH', body: b });
export const del = (p) => api(p, { method: 'DELETE' });
// Open a PDF / file with auth (fetch → blob)
export const native = () => window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
export function openExternal(url) {
  const B = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Browser;
  if (native() && B && /^https?:/.test(url)) return B.open({ url });
  window.open(url, '_blank');
}
// Share a PDF as a real file (WhatsApp etc.). Android app: native share sheet; phone browsers: Web Share.
// Returns false when the device can't share files (desktop) so the caller can fall back.
export async function sharePdf(path, filename, text, extra = [], opts = {}) {
  try {
    const r = await fetch(path, { headers: { Authorization: 'Bearer ' + auth.token } });
    if (!r.ok) return false;
    const all = [{ blob: await r.blob(), name: filename, mime: 'application/pdf' }];
    for (const x of extra) { try { const xr = await fetch(x.path); if (xr.ok) all.push({ blob: await xr.blob(), name: x.name, mime: x.mime }); } catch (e) { /* skip */ } }
    const P = window.Capacitor && window.Capacitor.Plugins;
    if (native() && P && P.Filesystem && (P.Share || P.WaShare)) {
      const uris = [];
      for (const f of all) {
        const b64 = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.onerror = no; fr.readAsDataURL(f.blob); });
        const w = await P.Filesystem.writeFile({ path: f.name, data: b64, directory: 'CACHE' }); uris.push(w.uri);
      }
      // Straight into the customer's WhatsApp chat with the files attached (app v1.0.8+), else the share sheet
      if (P.WaShare && opts.phone) { try { await P.WaShare.share({ phone: opts.phone, text, files: uris }); return true; } catch (e) { if (!P.Share) throw e; } }
      await P.Share.share({ title: filename, text, files: uris, dialogTitle: 'Send quotation' });
      return true;
    }
    const files = all.map(f => new File([f.blob], f.name, { type: f.mime || f.blob.type }));
    if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, text }); return true; }
    if (files.length > 1 && navigator.canShare && navigator.canShare({ files: [files[0]] })) { await navigator.share({ files: [files[0]], text }); return true; }
  } catch (e) { if (e && (e.name === 'AbortError' || /cancel/i.test(e.message || ''))) return true; }
  return false;
}
export const canWaDirect = () => !!(native() && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.WaShare);
// Photos from camera/gallery, shrunk on the phone before upload (fast on mobile data, no size errors)
export async function shrinkImage(file, max = 1600, q = 0.8) {
  if (file && file.lastModified === 1) return file; // already resized by the phone camera
  try {
    if (!/^image\/(jpe?g|png|webp|heic|heif)/i.test(file.type || 'image/jpeg') && !(file instanceof Blob)) return file;
    const url = URL.createObjectURL(file);
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q));
    return blob ? new File([blob], (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch (e) { return file; }
}
// source: 'camera' | 'gallery'. Android app uses the native camera (asks permission itself); browsers use the file picker.
// Android may close the app while the camera is open (low memory). We note what the photo was for, and when the
// app comes back (appRestoredResult) we upload it and reopen the same screen instead of landing on Home.
const PENDING = 'itp_cam_pending';
export function camPending(ctx) { try { if (ctx) localStorage.setItem(PENDING, JSON.stringify({ ...ctx, hash: location.hash, at: Date.now() })); else localStorage.removeItem(PENDING); } catch (e) { /* storage off */ } }
let camHooked = false;
export function hookCameraRestore(onUpload) {
  const P = native() && window.Capacitor && window.Capacitor.Plugins; if (!P || camHooked) return; camHooked = true;
  let pend = null; try { pend = JSON.parse(localStorage.getItem(PENDING) || 'null'); } catch (e) { pend = null; }
  if (pend && Date.now() - pend.at < 15 * 60e3 && pend.hash && location.hash !== pend.hash) location.hash = pend.hash; // back to the job screen
  if (P.App) P.App.addListener('appRestoredResult', async (d) => {
    let ctx = null; try { ctx = JSON.parse(localStorage.getItem(PENDING) || 'null'); } catch (e) { ctx = null; }
    if (!ctx || d.pluginId !== 'Camera' || !d.success || !d.data) return;
    const list = d.data.photos ? d.data.photos.map(x => x.webPath) : [d.data.webPath];
    try {
      const files = await Promise.all(list.filter(Boolean).map(async (w, i) => new File([await (await fetch(w)).blob()], `photo-${Date.now()}-${i}.jpg`, { type: 'image/jpeg' })));
      if (files.length) { await onUpload(ctx, files); toast('Photo saved ✓'); }
    } catch (e) { toast('Photo could not be saved — please take it again', 'err'); }
    camPending(null); if (ctx.hash) location.hash = ctx.hash;
  });
}
export async function pickPhotos(source = 'camera', multiple = true, ctx = null) {
  const P = native() && window.Capacitor && window.Capacitor.Plugins;
  if (P && P.Camera) {
    if (ctx) camPending(ctx);
    try {
      if (source === 'gallery' && multiple && P.Camera.pickImages) {
        const r = await P.Camera.pickImages({ quality: 75, width: 1600, limit: 10 });
        camPending(null);
        return Promise.all(r.photos.map(async (ph, i) => new File([await (await fetch(ph.webPath)).blob()], `photo-${Date.now()}-${i}.jpg`, { type: 'image/jpeg', lastModified: 1 })));
      }
      const ph = await P.Camera.getPhoto({ source: source === 'gallery' ? 'PHOTOS' : 'CAMERA', resultType: 'uri', quality: 75, width: 1600, correctOrientation: true, saveToGallery: false });
      camPending(null);
      return [new File([await (await fetch(ph.webPath)).blob()], `photo-${Date.now()}.jpg`, { type: 'image/jpeg', lastModified: 1 })];
    } catch (e) { camPending(null); if (/cancel/i.test(e.message || '')) return []; throw new Error(/denied|permission/i.test(e.message || '') ? 'Camera permission is off — allow it in phone Settings › Apps › IT Paradise › Permissions' : (e.message || 'Camera error')); }
  }
  return new Promise((ok) => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; if (multiple) inp.multiple = true; if (source === 'camera') inp.setAttribute('capture', 'environment');
    inp.style.display = 'none'; document.body.appendChild(inp);
    inp.onchange = () => { const f = [...(inp.files || [])]; inp.remove(); ok(f); };
    inp.click(); setTimeout(() => { if (document.body.contains(inp)) { /* still open */ } }, 1000);
  });
}
export function downloadBlob(blob, name) { const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
export async function openFile(path, name) {
  // Open the real file URL (short-lived token) so the browser shows the document title and saves it with its proper name
  if (!name) { const w = native() ? null : window.open('', '_blank'); try { const { t } = await api('auth/file-token'); const url = location.origin + path + (path.includes('?') ? '&' : '?') + 't=' + t; if (native()) return openExternal(url); if (w) { w.location = url; return; } location.href = url; return; } catch (e) { if (w) w.close(); } }
  if (native()) { const { t } = await api('auth/file-token'); return openExternal(location.origin + path + (path.includes('?') ? '&' : '?') + 't=' + t); }
  const r = await fetch(path, { headers: { Authorization: 'Bearer ' + auth.token } });
  if (!r.ok) return toast('Could not open file', 'err');
  const b = await r.blob(); const u = URL.createObjectURL(b);
  const a = document.createElement('a'); a.href = u; a.target = '_blank'; if (name) a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}

// ---- hooks ----
export function useApi(path, deps = []) {
  const [state, set] = useState({ data: null, loading: true, error: null });
  const load = useCallback(() => {
    if (!path) return;
    set(s => ({ ...s, loading: true }));
    api(path).then(d => set({ data: d, loading: false, error: null })).catch(e => set({ data: null, loading: false, error: e.message }));
  }, [path, ...deps]);
  useEffect(load, [load]);
  return { ...state, reload: load, setData: (d) => set(s => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}
export function useRoute() {
  const [r, setR] = useState(location.hash.slice(1) || '/');
  useEffect(() => { const f = () => setR(location.hash.slice(1) || '/'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return r;
}
export const go = (p) => { location.hash = '#' + p; };
export const qparam = (k) => new URLSearchParams((location.hash.split('?')[1]) || '').get(k);

// ---- format ----
export const inr = (n, short) => {
  n = Number(n || 0);
  if (short) { if (Math.abs(n) >= 1e7) return '₹' + (n / 1e7).toFixed(2) + ' Cr'; if (Math.abs(n) >= 1e5) return '₹' + (n / 1e5).toFixed(1) + ' L'; if (Math.abs(n) >= 1e3) return '₹' + (n / 1e3).toFixed(1) + 'k'; }
  return '₹' + Math.round(n).toLocaleString('en-IN');
};
export const dt = (d, withTime) => d ? new Date(d).toLocaleString('en-IN', withTime ? { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const tm = (d) => d ? new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '';
export const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h'; return Math.floor(s / 86400) + 'd'; };
export const initials = (n) => String(n || '?').split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase();
export const localInput = (d) => { const x = d ? new Date(d) : new Date(); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
// First reply to a new lead (WhatsApp)
export const leadReply = (L) => `We have received your requirement about “${(L && (L.need || L.category_name || L.category)) || 'your enquiry'}”.\nWe will get back to you shortly.\nThanks for your interest.\n\nThanks\nTeam IT PARADISE`;
export const waLink = (phone, text) => `https://wa.me/${String(phone || '').replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}${text ? '?text=' + encodeURIComponent(text) : ''}`;

export const STAGES = [['new', 'New'], ['contacted', 'Contacted'], ['demo', 'Demo / visit'], ['quotation', 'Quotation'], ['negotiation', 'Negotiation'], ['won', 'Won'], ['lost', 'Lost']];
export const STAGE = Object.fromEntries(STAGES);
export const SOURCES = { website: 'Website', whatsapp: 'WhatsApp', facebook: 'Facebook', instagram: 'Instagram', indiamart: 'IndiaMART', linkedin: 'LinkedIn', google: 'Google', email: 'Email', call: 'Calls', walkin: 'Walk-in', reference: 'Reference', manual: 'Manual', youtube: 'YouTube', twitter: 'X (Twitter)' };
export const CATS = { 'video-surveillance': 'CCTV', 'business-computing': 'Computing', 'enterprise-networking': 'Networking', 'access-attendance': 'Attendance', 'power-backup': 'Power', 'print-display': 'Print & display' };
export const LOST = ['Price high', 'Bought elsewhere', 'No budget', 'Not reachable', 'Later'];
const TONE = { new: 'blue', contacted: 'sky', demo: 'violet', quotation: 'amber', negotiation: 'violet', won: 'green', lost: 'grey', hot: 'red', warm: 'amber', cold: 'grey',
  draft: 'grey', pending_approval: 'red', approved: 'sky', sent: 'amber', accepted: 'green', rejected: 'grey', converted: 'green',
  waiting_payment: 'red', confirmed: 'blue', scheduled: 'sky', partially_delivered: 'amber', delivered: 'green', completed: 'green', cancelled: 'grey',
  open: 'red', assigned: 'blue', on_the_way: 'violet', in_progress: 'amber', closed: 'green', warranty: 'sky', amc: 'violet', paid: 'grey', free: 'green',
  ok: 'green', reorder: 'red', active: 'green', expired: 'grey', overdue: 'red', due: 'amber', notdue: 'grey' };
export const label = (s) => ({ pending_approval: 'Needs approval', waiting_payment: 'Waiting payment', partially_delivered: 'Partially delivered', on_the_way: 'On the way', in_progress: 'In progress', demo: 'Demo / visit' }[s] || String(s || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()));
export const Badge = ({ s, children }) => html`<span class="badge t-${TONE[s] || 'grey'}">${children || label(s)}</span>`;

// ---- icons ----
const I = {
  dash: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z', chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z', funnel: 'M22 3H2l8 9.5V19l4 2v-8.5z',
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z',
  doc: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5', cart: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0',
  rupee: 'M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10', box: 'M21 16V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.7zM3.3 7 12 12l8.7-5M12 22V12',
  tool: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z', users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 .01M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  chart: 'M3 3v18h18M7 16l4-6 4 4 5-7', zap: 'M13 2 3 14h9l-1 8 10-12h-9z', globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  bell: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3', plus: 'M12 5v14M5 12h14', x: 'M18 6 6 18M6 6l12 12',
  back: 'M15 18l-6-6 6-6', right: 'M9 18l6-6-6-6', check: 'M20 6 9 17l-5-5', cal: 'M3 5h18v16H3zM16 3v4M8 3v4M3 10h18', pin: 'M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  star: 'm12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z', wa: 'M3 21l1.6-4.7A8.5 8.5 0 1 1 8 19.6z', send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z', camera: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  scan: 'M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10', logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  edit: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z', trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6', download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2', home: 'M3 10l9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10', user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  ext: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3', copy: 'M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
};
export const Ic = ({ n, s = 18 }) => html`<svg class="ic" width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d=${I[n] || I.doc}/></svg>`;

// ---- toast ----
export function toast(msg, kind = 'ok') {
  const d = document.createElement('div'); d.className = 'toast ' + kind; d.textContent = msg; document.body.appendChild(d);
  setTimeout(() => d.classList.add('out'), 2600); setTimeout(() => d.remove(), 3000);
}
export const run = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message, 'err'); throw e; } };


// ---- live alerts: popup + sound + phone/desktop notification for every new CRM notification ----
const b64u = (s) => { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
export const pushSupported = () => !native() && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export async function pushStatus() {
  if (native()) { const P = window.Capacitor && window.Capacitor.Plugins; if (!P || !P.LocalNotifications) return 'old-app'; try { const r = await P.LocalNotifications.checkPermissions(); return r.display === 'granted' ? 'on' : 'off'; } catch (e) { return 'off'; } }
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  try { const reg = await navigator.serviceWorker.getRegistration('/'); const sub = reg && await reg.pushManager.getSubscription(); return sub && Notification.permission === 'granted' ? 'on' : 'off'; } catch (e) { return 'off'; }
}
export async function enablePush() {
  if (native()) { const P = window.Capacitor.Plugins; if (!P.LocalNotifications) throw new Error('Please install the latest app (Download app)'); const r = await P.LocalNotifications.requestPermissions(); if (r.display !== 'granted') throw new Error('Notifications not allowed in phone settings'); return true; }
  if (!pushSupported()) throw new Error('This browser does not support notifications. On iPhone: open in Safari › Share › Add to Home Screen, then open from there.');
  const perm = await Notification.requestPermission(); if (perm !== 'granted') throw new Error('Notifications were not allowed. Allow them from the lock icon in the address bar.');
  const reg = await navigator.serviceWorker.register('/push-sw.js', { scope: '/' }); await navigator.serviceWorker.ready;
  const { key } = await api('push/key'); if (!key) throw new Error('Push not available on server');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(key) });
  await api('push/subscribe', { body: { subscription: sub.toJSON() } });
  return true;
}
let actx = null;
function beep() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); const o = actx.createOscillator(), g = actx.createGain(); o.connect(g); g.connect(actx.destination); o.type = 'sine'; o.frequency.value = 880; g.gain.setValueAtTime(0.0001, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.25, actx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.35); o.start(); o.stop(actx.currentTime + 0.4); } catch (e) { /* no sound */ } }
function popup(n, onOpen) {
  let box = document.getElementById('alerts'); if (!box) { box = document.createElement('div'); box.id = 'alerts'; document.body.appendChild(box); }
  const d = document.createElement('a'); d.className = 'alert-card'; d.href = '#';
  d.innerHTML = '<i>🔔</i><span><b></b><small></small></span><button aria-label="Close">×</button>';
  d.querySelector('b').textContent = n.title; d.querySelector('small').textContent = n.body || '';
  d.onclick = (e) => { e.preventDefault(); if (e.target.tagName !== 'BUTTON') onOpen(n); d.remove(); };
  box.prepend(d); while (box.children.length > 4) box.lastChild.remove();
  setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 400); }, 9000);
}
const openLink = (n) => { const l = (n.link || '/crm#/'); const inApp = location.pathname.startsWith('/app'); if (l.startsWith('/admin')) { location.href = l; return; } location.hash = l.replace(/^\/(crm|app)/, '').replace(/^#?/, '#') || '#/'; if (inApp && l.startsWith('/crm')) location.hash = '#/'; };
let nativeHooked = false;
export function useAlerts(setUnread) {
  useEffect(() => {
    const KEY = 'itp_last_notif_' + ((auth.user && auth.user.id) || '');
    let last = +(localStorage.getItem(KEY) || 0); let first = !last;
    const P = native() && window.Capacitor && window.Capacitor.Plugins;
    if (P && P.LocalNotifications && !nativeHooked) { nativeHooked = true; P.LocalNotifications.addListener('localNotificationActionPerformed', (a) => openLink({ link: a.notification.extra && a.notification.extra.link })); P.LocalNotifications.checkPermissions().then(r => { if (r.display !== 'granted') P.LocalNotifications.requestPermissions(); }).catch(() => {}); }
    const tick = async () => {
      try {
        const d = await api('notifications'); setUnread && setUnread(d.unread);
        const fresh = d.items.filter(n => n.id > last && !n.read).reverse();
        if (d.items.length) { last = Math.max(last, d.items[0].id); localStorage.setItem(KEY, last); }
        if (first) { first = false; return; } // don't replay old ones on first load
        if (!fresh.length) return;
        beep();
        for (const n of fresh.slice(-3)) {
          if (!document.hidden) popup(n, openLink);
          if (P && P.LocalNotifications) P.LocalNotifications.schedule({ notifications: [{ id: n.id % 2147483647, title: n.title, body: n.body || '', extra: { link: n.link } }] }).catch(() => {});
          else if (document.hidden && 'Notification' in window && Notification.permission === 'granted' && !(await pushStatus().then(s => s === 'on'))) new Notification(n.title, { body: n.body || '' });
        }
      } catch (e) { /* offline */ }
    };
    tick(); const t = setInterval(tick, 20000);
    const vis = () => { if (!document.hidden) tick(); }; document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, []);
}
export function PushToggle() {
  const [st, setSt] = useState(null);
  useEffect(() => { pushStatus().then(setSt); }, []);
  if (!st || st === 'unsupported') return null;
  if (st === 'on') return html`<div class="push-row on"><span>🔔 Notifications on this device: <b>ON</b></span><button class="btn b-ghost sm" onClick=${async () => { await api('push/test', { body: {} }); toast('Test sent — check your notifications'); }}>Send test</button></div>`;
  return html`<div class="push-row"><span>${st === 'blocked' ? 'Notifications are blocked in this browser — allow them from the lock icon in the address bar.' : st === 'old-app' ? 'Install the latest app to get phone notifications.' : 'Get a pop-up on this device for new leads, tickets & status changes.'}</span>${st === 'off' && html`<button class="btn sm" onClick=${async () => { try { await enablePush(); setSt('on'); toast('Notifications turned on ✓'); api('push/test', { body: {} }); } catch (e) { toast(e.message, 'err'); } }}>Turn on</button>`}${st === 'old-app' && html`<a class="btn sm" href="/download/app">Download app</a>`}</div>`;
}

// ---- components ----
export const Spinner = () => html`<div class="spin"><span></span></div>`;
export const Err = ({ e }) => html`<div class="empty err">${e}</div>`;
export const Empty = ({ children }) => html`<div class="empty">${children || 'Nothing here yet'}</div>`;
export function Load({ q, children }) {
  if (q.loading && !q.data) return html`<${Spinner}/>`;
  if (q.error) return html`<${Err} e=${q.error}/>`;
  return children(q.data);
}
export function Modal({ title, onClose, children, wide, foot }) {
  useEffect(() => { const f = (e) => e.key === 'Escape' && onClose(); addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  return html`<div class="modal" onClick=${(e) => e.target.classList.contains('modal') && onClose()}>
    <div class=${'mbox' + (wide ? ' wide' : '')}><div class="mhead"><h3>${title}</h3><button class="icbtn" onClick=${onClose}><${Ic} n="x"/></button></div>
    <div class="mbody">${children}</div>${foot && html`<div class="mfoot">${foot}</div>`}</div></div>`;
}
// Simple controlled form state
export function useForm(init) {
  const [v, setV] = useState(init || {});
  const bind = (k, type) => type === 'check'
    ? { checked: !!v[k], onChange: (e) => setV(s => ({ ...s, [k]: e.target.checked })) }
    : { value: v[k] == null ? '' : v[k], onInput: (e) => setV(s => ({ ...s, [k]: e.target.value })) };
  return [v, bind, setV];
}
export const F = ({ l, children, full }) => html`<label class=${'fld' + (full ? ' full' : '')}><span>${l}</span>${children}</label>`;
export function Btn({ onClick, children, kind = 'pri', sm, icon, disabled, type, title }) {
  const [busy, setBusy] = useState(false);
  const click = async (e) => { if (!onClick) return; setBusy(true); try { await onClick(e); } catch (x) { } finally { setBusy(false); } };
  return html`<button type=${type || 'button'} title=${title} class=${`btn b-${kind}${sm ? ' sm' : ''}`} disabled=${disabled || busy} onClick=${click}>${icon && html`<${Ic} n=${icon} s=${sm ? 14 : 16}/>`}${busy ? '…' : children}</button>`;
}
export function Search({ value, onInput, ph }) { return html`<div class="srch"><${Ic} n="search" s=${16}/><input placeholder=${ph || 'Search…'} value=${value} onInput=${(e) => onInput(e.target.value)}/></div>`; }
export function Tabs({ tabs, cur, onChange }) { return html`<div class="tabs">${tabs.map(([k, l]) => html`<button class=${cur === k ? 'on' : ''} onClick=${() => onChange(k)}>${l}</button>`)}</div>`; }
export const Kpi = ({ l, v, sub, tone, onClick }) => html`<div class=${'kpi' + (onClick ? ' click' : '')} onClick=${onClick}><small>${l}</small><b>${v}</b>${sub && html`<span class=${'t-' + (tone || 'grey')}>${sub}</span>`}</div>`;

// Product picker with live stock
export function ProductPicker({ onPick, ph }) {
  const [q, setQ] = useState(''); const [list, setList] = useState([]); const [open, setOpen] = useState(false); const [saved, setSaved] = useState([]);
  useEffect(() => { const t = setTimeout(() => { api('products?q=' + encodeURIComponent(q)).then(setList).catch(() => { }); if (q.trim().length >= 2) api('quote-lines?q=' + encodeURIComponent(q)).then(r => setSaved(r.filter(x => x.kind === 'line'))).catch(() => setSaved([])); else setSaved([]); }, 200); return () => clearTimeout(t); }, [q]);
  return html`<div class="picker"><div class="srch"><${Ic} n="plus" s=${16}/><input placeholder=${ph || 'Add product…'} value=${q} onFocus=${() => setOpen(true)} onBlur=${() => setTimeout(() => setOpen(false), 200)} onInput=${(e) => setQ(e.target.value)}/></div>
    ${open && html`<div class="pick-list">${saved.map(l => html`<button onMouseDown=${() => { onPick({ saved: true, description: l.description, rate: +l.rate, gst_rate: +l.gst_rate }); setQ(''); }}><span>↺ ${l.description}<small>Saved line · used ${l.uses}×</small></span><span class="r"><b>${+l.rate ? inr(l.rate) : '—'}</b></span></button>`)}${list.slice(0, 12).map(p => html`<button onMouseDown=${() => { onPick(p); setQ(''); }}><span>${p.name}<small>${p.sku || ''}</small></span><span class="r"><b>${+p.price ? inr(p.price) : '—'}</b><small class=${p.stock - p.reserved > 0 ? 't-green' : 't-red'}>Stock ${p.stock - p.reserved}</small></span></button>`)}
      <button onMouseDown=${() => { onPick({ custom: true, name: q }); setQ(''); }}><span>+ Custom line: “${q || 'service / item'}”</span></button></div>`}</div>`;
}

// Barcode / QR scanner (BarcodeDetector → html5-qrcode fallback)
export function Scanner({ onResult, onClose }) {
  const ref = useRef(); const [err, setErr] = useState('');
  useEffect(() => {
    let stop = () => { }, done = false;
    (async () => {
      try {
        if ('BarcodeDetector' in window) {
          const det = new window.BarcodeDetector();
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
          const v = document.createElement('video'); v.srcObject = stream; v.setAttribute('playsinline', ''); v.muted = true; await v.play(); ref.current.appendChild(v);
          stop = () => stream.getTracks().forEach(t => t.stop());
          const tick = async () => { if (done) return; try { const r = await det.detect(v); if (r[0]) { done = true; stop(); onResult(r[0].rawValue); return; } } catch (e) { } requestAnimationFrame(tick); };
          tick();
        } else {
          await new Promise((ok, no) => { if (window.Html5Qrcode) return ok(); const s = document.createElement('script'); s.src = '/vendor/qr/html5-qrcode.min.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
          const id = 'qr' + Date.now(); ref.current.id = id;
          const sc = new window.Html5Qrcode(id);
          await sc.start({ facingMode: 'environment' }, { fps: 10, qrbox: 240 }, (txt) => { if (done) return; done = true; sc.stop().catch(() => { }); onResult(txt); });
          stop = () => sc.stop().catch(() => { });
        }
      } catch (e) { setErr('Camera not available — type the serial number instead.'); }
    })();
    return () => { done = true; stop(); };
  }, []);
  return html`<${Modal} title="Scan serial / barcode" onClose=${onClose}><div class="scanbox" ref=${ref}></div>${err && html`<p class="t-red">${err}</p>`}<//>`;
}

// Signature pad
export function SignPad({ onSave }) {
  const c = useRef(); let drawing = false;
  useEffect(() => { const x = c.current.getContext('2d'); x.lineWidth = 2.2; x.lineCap = 'round'; x.strokeStyle = '#0B1F44'; }, []);
  const pos = (e) => { const r = c.current.getBoundingClientRect(); const t = e.touches ? e.touches[0] : e; return [(t.clientX - r.left) * (c.current.width / r.width), (t.clientY - r.top) * (c.current.height / r.height)]; };
  const start = (e) => { drawing = true; const x = c.current.getContext('2d'); x.beginPath(); x.moveTo(...pos(e)); e.preventDefault(); };
  const move = (e) => { if (!drawing) return; const x = c.current.getContext('2d'); x.lineTo(...pos(e)); x.stroke(); e.preventDefault(); };
  const end = () => { drawing = false; };
  return html`<div><canvas ref=${c} width="600" height="220" class="sign" onMouseDown=${start} onMouseMove=${move} onMouseUp=${end} onTouchStart=${start} onTouchMove=${move} onTouchEnd=${end}></canvas>
    <div class="row gap"><${Btn} kind="ghost" sm onClick=${() => c.current.getContext('2d').clearRect(0, 0, 600, 220)}>Clear</${Btn}><${Btn} sm onClick=${() => new Promise(ok => c.current.toBlob(b => { onSave(b); ok(); }, 'image/png'))}>Save signature</${Btn}></div></div>`;
}

// Mini bar chart (SVG)
export function Bars({ data, h: hh = 180 }) { // data: [{label, parts:[{v,c,n}]}]
  const max = Math.max(1, ...data.map(d => d.parts.reduce((a, p) => a + p.v, 0)));
  const w = 100 / Math.max(1, data.length);
  return html`<div class="bars" style=${{ height: hh + 'px' }}>${data.map(d => html`<div class="bar" style=${{ width: w + '%' }}>
    <div class="stack" title=${d.parts.map(p => `${p.n}: ${inr(p.v)}`).join('\n')}>${d.parts.map(p => html`<i style=${{ height: (p.v / max * (hh - 26)) + 'px', background: p.c }}></i>`)}</div><small>${d.label}</small></div>`)}</div>`;
}

// ---- Company (party) master picker — used in quotation, order, invoice, lead, ticket ----
// value = { customer, site } ; onChange({ customer, site })
export const STATES_IN = ['Rajasthan', 'Gujarat', 'Madhya Pradesh', 'Maharashtra', 'Delhi', 'Haryana', 'Uttar Pradesh', 'Punjab', 'Karnataka', 'Tamil Nadu', 'Telangana', 'Andhra Pradesh', 'West Bengal', 'Bihar', 'Odisha', 'Kerala', 'Chhattisgarh', 'Jharkhand', 'Uttarakhand', 'Himachal Pradesh', 'Goa', 'Assam', 'Jammu & Kashmir', 'Chandigarh'];
export function PartyForm({ init, onSaved, onClose }) {
  const [v, bind] = useForm({ state: 'Rajasthan', ...init });
  const save = async () => {
    if (!v.company && !v.name) return toast('Company or contact name required', 'err');
    const c = await run(() => api('customers', { body: { ...v, name: v.contact_person || v.name || v.company } }));
    if (c.existing) toast('Company already exists — selected it', 'warn'); else toast('Company master created');
    onSaved(c);
  };
  return html`<${Modal} title="New company / party master" onClose=${onClose} foot=${html`<${Btn} kind="ghost" onClick=${onClose}>Cancel</${Btn}><${Btn} onClick=${save}>Save master</${Btn}>`}>
    <div class="form2"><${F} l="Company / party name *" full><input ...${bind('company')} placeholder="ABC Textiles Pvt Ltd"/></${F}>
    <${F} l="Contact person"><input ...${bind('contact_person')}/></${F}><${F} l="Mobile"><input ...${bind('phone')} inputmode="tel"/></${F}>
    <${F} l="Email"><input ...${bind('email')}/></${F}><${F} l="GSTIN"><input ...${bind('gstin')} onInput=${(e) => bind('gstin').onInput({ target: { value: e.target.value.toUpperCase() } })}/></${F}>
    <${F} l="Billing address" full><input ...${bind('address')}/></${F}><${F} l="City"><input ...${bind('city')}/></${F}>
    <${F} l="State"><select ...${bind('state')}>${STATES_IN.map(s => html`<option>${s}</option>`)}</select></${F}><${F} l="PIN"><input ...${bind('pincode')}/></${F}>
    <${F} l="Type"><select ...${bind('type')}><option value="business">Business</option><option value="retail">Retail</option><option value="school">School</option><option value="factory">Factory</option><option value="hospital">Hospital</option><option value="government">Government</option><option value="dealer">Dealer</option></select></${F}></div><//>`;
}
export function SiteForm({ customerId, onSaved, onClose }) {
  const [v, bind] = useForm({});
  return html`<${Modal} title="Add location / branch" onClose=${onClose} foot=${html`<${Btn} onClick=${async () => { if (!v.name) return toast('Location name required', 'err'); const s = await run(() => api(`customers/${customerId}/sites`, { body: v }), 'Location added'); onSaved(s); }}>Save location</${Btn}>`}>
    <div class="form2"><${F} l="Location name *"><input ...${bind('name')} placeholder="Unit 2 / Head office / Branch"/></${F}><${F} l="City"><input ...${bind('city')}/></${F}>
    <${F} l="Address" full><input ...${bind('address')}/></${F}><${F} l="Contact person"><input ...${bind('contact')}/></${F}><${F} l="Mobile"><input ...${bind('phone')}/></${F}>
    <${F} l="GSTIN (if different)"><input ...${bind('gstin')}/></${F}><${F} l="State"><select ...${bind('state')}><option value="">Same as company</option>${STATES_IN.map(s => html`<option>${s}</option>`)}</select></${F}></div><//>`;
}
export function CustomerPicker({ value, onChange, disabled, label = 'Company / party' }) {
  const cust = value && value.customer; const site = value && value.site;
  const [q, setQ] = useState(''); const [list, setList] = useState([]); const [open, setOpen] = useState(false);
  const [nw, setNw] = useState(false); const [ns, setNs] = useState(false); const [sites, setSites] = useState([]);
  useEffect(() => { if (!open) return; const t = setTimeout(() => api('customers/lookup?q=' + encodeURIComponent(q)).then(setList).catch(() => { }), 200); return () => clearTimeout(t); }, [q, open]);
  useEffect(() => { if (cust && cust.id) { if (cust.sites) setSites(cust.sites); else api(`customers/${cust.id}/sites`).then(setSites).catch(() => { }); } else setSites([]); }, [cust && cust.id]);
  const pick = (c) => { onChange({ customer: c, site: null }); setOpen(false); setQ(''); };
  if (cust && cust.id) return html`<div class="ppick sel-ed"><div class="cp-main"><small class="muted">${label}</small><b>${cust.company || cust.name}</b>
      <small>${[cust.company && cust.name !== cust.company ? cust.name : cust.contact_person, cust.phone && '+' + cust.phone, cust.city, cust.gstin && 'GSTIN ' + cust.gstin].filter(Boolean).join(' · ')}</small></div>
    <div class="cp-site"><small class="muted">Location</small><select disabled=${disabled} value=${site ? site.id : ''} onChange=${(e) => { if (e.target.value === '__new') return setNs(true); onChange({ customer: cust, site: sites.find(s => s.id === +e.target.value) || null }); }}>
      <option value="">Main / billing address</option>${sites.map(s => html`<option value=${s.id}>${s.name}${s.city ? ' — ' + s.city : ''}</option>`)}<option value="__new">+ Add location…</option></select></div>
    ${!disabled && html`<button class="btn b-ghost sm" onClick=${() => onChange({ customer: null, site: null })}>Change</button>`}
    ${ns && html`<${SiteForm} customerId=${cust.id} onClose=${() => setNs(false)} onSaved=${(s) => { setSites([...sites, s]); setNs(false); onChange({ customer: cust, site: s }); }}/>`}</div>`;
  return html`<div class="ppick"><div class="picker grow"><div class="srch"><${Ic} n="search" s=${16}/><input placeholder="Search company / party master (name, mobile, GSTIN)…" value=${q} onFocus=${() => setOpen(true)} onBlur=${() => setTimeout(() => setOpen(false), 200)} onInput=${(e) => setQ(e.target.value)}/></div>
    ${open && html`<div class="pick-list">${list.map(c => html`<button onMouseDown=${() => pick(c)}><span>${c.company || c.name}<small>${[c.company && c.name !== c.company ? c.name : c.contact_person, c.city, c.phone && '+' + c.phone].filter(Boolean).join(' · ')}</small></span>${c.sites && c.sites.length ? html`<span class="r"><small>${c.sites.length} location${c.sites.length > 1 ? 's' : ''}</small></span>` : ''}</button>`)}
      <button onMouseDown=${() => { setNw(true); setOpen(false); }}><span class="t-blue">+ Create new company master${q ? ' “' + q + '”' : ''}</span></button></div>`}</div>
    <${Btn} kind="ghost" icon="plus" onClick=${() => setNw(true)}>New master</${Btn}>
    ${nw && html`<${PartyForm} init=${{ company: q }} onClose=${() => setNw(false)} onSaved=${(c) => { setNw(false); pick(c); }}/>`}</div>`;
}

// Line description with suggestions: saved custom lines (auto-saved from earlier quotations) + catalogue products
export function LineInput({ value, onInput, onPick, disabled }) {
  const [list, setList] = useState([]); const [open, setOpen] = useState(false); const [typed, setTyped] = useState(false);
  useEffect(() => { if (!typed) return; const v = String(value || '').trim(); if (v.length < 2) { setList([]); return; } const t = setTimeout(() => api('quote-lines?q=' + encodeURIComponent(v)).then(setList).catch(() => { }), 220); return () => clearTimeout(t); }, [value, typed]);
  return html`<div class="picker linein"><input value=${value} disabled=${disabled} onInput=${(e) => { setTyped(true); setOpen(true); onInput(e.target.value); }} onFocus=${() => setOpen(true)} onBlur=${() => setTimeout(() => setOpen(false), 200)}/>
    ${open && list.length > 0 && html`<div class="pick-list">${list.map(x => html`<button onMouseDown=${() => { onPick(x); setOpen(false); setTyped(false); }}><span>${x.kind === 'line' ? '↺ ' : ''}${x.description}<small>${x.kind === 'line' ? 'Saved line · used ' + x.uses + '×' : 'Product' + (x.sku ? ' · ' + x.sku : '')}</small></span><span class="r"><b>${+x.rate ? inr(x.rate) : '—'}</b></span></button>`)}</div>`}</div>`;
}

// Employee policy: staff must read & accept the current version (shown once per new version)
export function PolicyGate({ onDone }) {
  const [p, setP] = useState(null); const [ok, setOk] = useState(false);
  useEffect(() => { api('/api/hr/policy').then(x => { if (x.accepted || !x.text) onDone(); else setP(x); }).catch(() => onDone()); }, []);
  if (!p) return null;
  return html`<div class="modal policy-bg"><div class="mbox wide policy"><div class="mhead"><h3>Employee policy · v${p.version}</h3></div>
    <div class="mbody policy-text">${p.text.split('\n').map(l => html`<p>${l}</p>`)}</div>
    <div class="mfoot"><label class="chk"><input type="checkbox" checked=${ok} onChange=${(e) => setOk(e.target.checked)}/> I have read and accept the employee policy</label>
      <${Btn} disabled=${!ok} onClick=${async () => { await run(() => api('/api/hr/policy/accept', { body: {} }), 'Policy accepted'); if (auth.me) auth.me.policy_pending = false; onDone(); }}>Accept</${Btn}></div></div></div>`;
}
