/* IT Paradise — "Ask AI" chat: customers ask in their own language and can request a quotation */
(function () {
  var cfg = null, msgs = [], busy = false, box, list, input;
  function el(t, c, h) { var e = document.createElement(t); if (c) e.className = c; if (h != null) e.innerHTML = h; return e; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function md(s) { // [text](/link), **bold**, line breaks
    return esc(s).replace(/\[([^\]]+)\]\((\/[^)\s]*|https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  }
  function add(role, text) {
    var m = el('div', 'ask-msg ' + role, role === 'assistant' ? md(text) : esc(text)); list.appendChild(m); list.scrollTop = list.scrollHeight;
  }
  function save() { try { sessionStorage.setItem('itp_ask', JSON.stringify(msgs.slice(-20))); } catch (e) {} }
  function send(text) {
    text = (text || '').trim(); if (!text || busy) return;
    msgs.push({ role: 'user', content: text }); add('user', text); input.value = ''; save();
    busy = true; var t = el('div', 'ask-msg assistant typing', '<i></i><i></i><i></i>'); list.appendChild(t); list.scrollTop = list.scrollHeight;
    var src = window.ITP_SRC ? window.ITP_SRC() : {};
    fetch('/api/public/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: msgs, utm: src.utm, page_url: location.href, referrer: src.referrer }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        t.remove(); busy = false;
        if (j.error) { add('assistant', j.error); return; }
        msgs.push({ role: 'assistant', content: j.reply }); add('assistant', j.reply); save();
        if (j.lead_created) { var ok = el('div', 'ask-ok', '✅ Quotation request sent to our team — we will contact you shortly.'); list.appendChild(ok); list.scrollTop = list.scrollHeight; }
      }).catch(function () { t.remove(); busy = false; add('assistant', 'Network problem — please try again.'); });
  }
  function open() {
    box.classList.add('open'); document.documentElement.classList.add('ask-open');
    if (!list.children.length) { add('assistant', cfg.hello); (msgs || []).forEach(function (m) { add(m.role, m.content); }); }
    setTimeout(function () { input.focus(); }, 100);
  }
  function build() {
    var btn = el('button', 'ask-fab', '<span class="ask-spark">✦</span><span>' + esc(cfg.title) + '</span>'); btn.type = 'button'; btn.setAttribute('aria-label', cfg.title);
    box = el('div', 'ask-box'); box.setAttribute('role', 'dialog');
    box.innerHTML = '<div class="ask-h"><div><b>✦ ' + esc(cfg.title) + '</b><small>Hindi · English · apni bhasha mein poochiye</small></div><button type="button" class="ask-x" aria-label="Close">×</button></div>' +
      '<div class="ask-list"></div><div class="ask-sug"></div><form class="ask-f"><input placeholder="Type your requirement…" maxlength="1200"><button aria-label="Send">➤</button></form><div class="ask-foot">AI can make mistakes — final price is confirmed in the quotation.</div>';
    document.body.appendChild(btn); document.body.appendChild(box);
    list = box.querySelector('.ask-list'); input = box.querySelector('input');
    var sug = box.querySelector('.ask-sug');
    ['Ghar ke liye 4 CCTV camera chahiye', 'Office ke liye laptop suggest karo', 'Biometric attendance machine price?', 'I need a quotation'].forEach(function (s) {
      var b = el('button', '', esc(s)); b.type = 'button'; b.onclick = function () { send(s); sug.remove(); }; sug.appendChild(b);
    });
    btn.onclick = open;
    box.querySelector('.ask-x').onclick = function () { box.classList.remove('open'); document.documentElement.classList.remove('ask-open'); };
    box.querySelector('form').onsubmit = function (e) { e.preventDefault(); send(input.value); var s2 = box.querySelector('.ask-sug'); if (s2) s2.remove(); };
    document.addEventListener('click', function (e) { var a = e.target.closest('[data-ask]'); if (a) { e.preventDefault(); open(); } });
    try { msgs = JSON.parse(sessionStorage.getItem('itp_ask') || '[]'); } catch (e) { msgs = []; }
    if (msgs.length) { var s3 = box.querySelector('.ask-sug'); if (s3) s3.remove(); }
  }
  fetch('/api/public/ask/config').then(function (r) { return r.json(); }).then(function (c) { cfg = c; if (c.on) build(); }).catch(function () {});
})();
