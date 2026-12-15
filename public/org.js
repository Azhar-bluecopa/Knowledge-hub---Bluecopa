/* Organization Details — owner-only workforce intelligence module (UI).
   This file holds no employee data. Data is fetched from /api/org/* only after the server has verified a Google ID token
   belonging to an authorised owner; hiding this tab in the UI is cosmetic — the server is the gate. */
(function () {
  'use strict';
  var TOK_KEY = 'kb_org_tok', IDLE_MS = 15 * 60 * 1000;
  var PAL = ['#6cb6ff', '#5ee0a0', '#f5b95c', '#ff7a90', '#b794f6', '#4fd1c5', '#f6ad55', '#90cdf4', '#a3e635'];
  var LVL_COL = { 0: '#8d93a8', 1: '#cdc3ff', 2: '#6cb6ff', 3: '#5ee0a0', 4: '#f5b95c' };
  var STATUSES = ['Active', 'Serving Notice', 'Exited', 'Moved Internally', 'Not Joined'];
  var DIMS = [['status', 'Status'], ['designation', 'Designation'], ['team', 'Team / POD'], ['customer', 'Customer'], ['manager', 'Reporting manager'], ['otc', 'OTC manager'], ['level', 'Level'], ['location', 'Location']];
  var HOT = [['team', 'Team'], ['customer', 'Customer'], ['designation', 'Designation'], ['level', 'Level'], ['manager', 'Reporting manager'], ['otc', 'OTC manager'], ['location', 'Location']];
  var E = null;                                   // OrgEngine, loaded after verification
  var root, S = fresh(), idleT, tipEl, inited = false;

  function fresh() {
    return { raw: [], people: [], settings: null, asOf: '', serverDate: '', view: 'overview', loaded: false,
      f: { status: [], designation: [], team: [], customer: [], manager: [], otc: [], level: [], location: [], dojFrom: '', dojTo: '', exitFrom: '', exitTo: '' },
      preset: 'tracked', cFrom: '', cTo: '', moves: false, hot: 'customer', treeLine: 'manager', open: {}, sort: { k: 'name', d: 1 }, page: 0, q: '',
      mxRow: 'team', mxCol: 'designation', audit: null, access: null, role: 'viewer', anim: true };
  }

  /* ───────────── tiny helpers ───────────── */
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var $ = function (sel, el) { return (el || root).querySelector(sel); };
  var fmt = function (n) { return n == null ? '—' : Number(n).toLocaleString('en-IN'); };
  var pct = function (n, d) { return n == null ? '—' : n.toFixed(d == null ? 1 : d) + '%'; };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var fdate = function (s) { return s ? s.slice(8, 10) + ' ' + MON[+s.slice(5, 7) - 1] + ' ’' + s.slice(2, 4) : '—'; };
  var initials = function (n) { return String(n).trim().split(/\s+/).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase() || '?'; };
  var today = function () { return new Date().toISOString().slice(0, 10); };
  function toast(msg) { var t = $('#orgToast'); if (!t) return; t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(function () { t.classList.remove('on'); }, 3200); }
  function loadScript(src) { return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = function () { rej(new Error('Could not load ' + src)); }; document.head.appendChild(s); }); }

  /* ───────────── auth (Google ID token, verified by the server) ───────────── */
  function getTok() { try { var t = JSON.parse(sessionStorage.getItem(TOK_KEY) || 'null'); if (t && t.jwt && t.exp * 1000 > Date.now() + 60000) return t.jwt; } catch (e) {} return null; }
  function setTok(jwt) { try { var p = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); sessionStorage.setItem(TOK_KEY, JSON.stringify({ jwt: jwt, exp: p.exp, email: p.email })); return p; } catch (e) { return null; } }
  function clearTok() { sessionStorage.removeItem(TOK_KEY); }
  function tokEmail() { try { return String((JSON.parse(sessionStorage.getItem(TOK_KEY) || 'null') || {}).email || '').toLowerCase(); } catch (e) { return ''; } }
  function isOwner() { return S.role === 'owner'; }
  function canWrite() { return S.role === 'owner' || S.role === 'editor'; }
  /* Remember (in this browser only) that this account has been let in, so the entry point shows for people the owner shared it with. Cosmetic: the server is the gate. */
  function rememberAccess(on) { try { if (on) localStorage.setItem('kb_org_ok', tokEmail()); else localStorage.removeItem('kb_org_ok'); if (window.orgRefreshEntry) window.orgRefreshEntry(); } catch (e) {} }
  function api(path, opt) {
    opt = opt || {}; var tok = getTok();
    if (!tok) return Promise.reject({ status: 401 });
    return fetch('/api/org' + path, { method: opt.method || 'GET', headers: Object.assign({ 'Authorization': 'Bearer ' + tok }, opt.body ? { 'Content-Type': 'application/json' } : {}), body: opt.body ? JSON.stringify(opt.body) : undefined, cache: 'no-store' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || 'Request failed'); e.status = r.status; e.body = j; throw e; } return j; }); });
  }

  /* ───────────── open / close ───────────── */
  var isOpen = false;
  function build() {
    if (inited) return; inited = true;
    root = document.getElementById('dwOrgOverlay'); root.className = 'org-ov org-hidden';
    root.innerHTML = '<div id="orgShell" style="display:flex;flex-direction:column;flex:1;min-height:0"></div><div class="org-tip" id="orgTip"></div><div class="org-toast" id="orgToast"></div>' +
      '<div class="org-scrim" id="orgScrim" data-act="closeLayers"></div><aside class="org-drawer" id="orgDrawer" aria-label="Employee details"></aside><div class="org-modal" id="orgModal" role="dialog" aria-modal="true"></div>';
    tipEl = $('#orgTip');
    root.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.id === 'accEmail') { e.preventDefault(); addAccess(); } });
    root.addEventListener('click', onClick); root.addEventListener('change', onChange); root.addEventListener('input', onInput);
    root.addEventListener('mouseover', onTip); root.addEventListener('mousemove', moveTip); root.addEventListener('mouseout', function (e) { if (e.target.closest && e.target.closest('[data-tip]')) tipEl.style.display = 'none'; });
    ['mousemove', 'keydown', 'click', 'touchstart'].forEach(function (ev) { root.addEventListener(ev, bumpIdle, { passive: true }); });
    document.addEventListener('click', function (e) { if (isOpen && !e.target.closest('.org-ms')) root.querySelectorAll('.org-ms.open').forEach(function (m) { m.classList.remove('open'); }); });
  }
  function bumpIdle() { clearTimeout(idleT); if (isOpen) idleT = setTimeout(function () { toastAfterLock('Locked after 15 minutes of inactivity.'); }, IDLE_MS); }
  function toastAfterLock(msg) { lockNow(); var t = document.createElement('div'); t.textContent = msg; t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:500;background:#1b1f30;color:#fff;border:1px solid rgba(255,255,255,.15);border-radius:10px;padding:10px 16px;font:13px DM Sans,sans-serif'; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 4000); }
  function lockNow() { clearTok(); if (isOpen) history.back(); else wipe(); }
  function scrub() { ['orgDrawer', 'orgModal', 'orgTip'].forEach(function (i) { var e = root && root.querySelector('#' + i); if (e) { e.innerHTML = ''; e.classList.remove('on'); } }); window.__orgImportRows = null; D = null; }
  function wipe() { S = fresh(); scrub(); }

  window.dwOpenOrg = function () {
    build(); if (!root) return;
    root.classList.remove('org-hidden'); isOpen = true; bumpIdle();
    try { if (typeof dwStopLoop === 'function') dwStopLoop(); } catch (e) {}
    history.pushState({ screen: 'comingsoon', name: 'Org' }, '');
    start();
  };
  window.dwCloseOrg = function () { if (isOpen) history.back(); };
  function hide(skipBack) {
    if (!root || !isOpen) return;
    isOpen = false; clearTimeout(idleT); root.classList.add('org-hidden'); closeLayers(); wipe(); $('#orgShell').innerHTML = '';
    try { var l = document.getElementById('dwLanding'); if (l && !l.classList.contains('dw-hidden') && typeof dwStartLoop === 'function') dwStartLoop(); } catch (e) {}
  }
  window.addEventListener('popstate', function () { hide(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && isOpen) { if ($('#orgDrawer').classList.contains('on') || $('#orgModal').classList.contains('on')) closeLayers(); else window.dwCloseOrg(); } });

  /* ───────────── bootstrap: gate → data → render ───────────── */
  function shell(html) { $('#orgShell').innerHTML = html; }
  function barHTML(minimal) {
    return '<div class="org-bar"><button class="org-btn" data-act="back">← Back to Home</button>' +
      '<div class="org-title">Organization Details <span class="org-lock">🔒 Private · Restricted access</span>' + (!minimal && S.role === 'viewer' ? '<span class="org-lock" style="margin-left:6px">👁 View only</span>' : '') + '</div>' +
      (minimal ? '' : '<div class="org-tabs" role="tablist">' + [['overview', 'Overview'], ['analytics', 'Analytics'], ['structure', 'Structure'], ['people', 'People'], ['data', 'Data & Methodology']].concat(isOwner() ? [['access', 'Access']] : []).map(function (t) { return '<button class="org-tab' + (S.view === t[0] ? ' on' : '') + '" role="tab" data-act="tab" data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>') +
      '<div class="org-sp"></div>' +
      (minimal ? '' : '<label class="org-asof">As of <input type="date" class="org-date" id="orgAsOf" value="' + esc(S.asOf) + '" max="2100-01-01"></label>' + (canWrite() ? '<button class="org-btn" data-act="export">⬇ Export CSV</button>' : '') + '<button class="org-btn" data-act="lock" title="Clear data from this browser tab">🔒 Lock</button>') + '</div>';
  }
  function gateScreen(kind, msg) {
    var inner; wipe();
    if (kind === 'restricted') inner = '<div class="ic">⛔</div><h2>This area is restricted</h2><p>' + esc(msg || 'Organization Details is private. Your account has not been given access — ask the owner to add you.') + '</p><button class="org-btn" data-act="back">← Back to Home</button>';
    else if (kind === 'error') inner = '<div class="ic">⚠️</div><h2>Could not load</h2><p>' + esc(msg || 'Something went wrong.') + '</p><button class="org-btn pri" data-act="retry">Try again</button>';
    else inner = '<div class="ic">🔐</div><h2>Confirm it’s you</h2><p>This workspace holds confidential employee information. Verify with your Bluecopa Google account to continue — the server checks your identity every time.</p><div id="orgGsi" style="min-height:44px"></div><div class="org-err" id="orgGateErr">' + esc(msg || '') + '</div>';
    shell(barHTML(true) + '<div class="org-gate"><div class="org-gatebox">' + inner + '</div></div>');
    if (kind === 'verify') mountGoogle();
  }
  function mountGoogle() {
    var box = $('#orgGsi'); if (!box) return;
    if (typeof google === 'undefined' || !google.accounts || !google.accounts.id) { $('#orgGateErr').textContent = 'Google sign-in is still loading — retrying…'; setTimeout(function () { if (isOpen && $('#orgGsi')) mountGoogle(); }, 600); return; }
    try {
      google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: onCredential, hd: 'bluecopa.com', auto_select: false });
      google.accounts.id.renderButton(box, { theme: 'filled_black', size: 'large', text: 'continue_with', shape: 'rectangular', width: 280 });
    } catch (e) { $('#orgGateErr').textContent = 'Could not start Google verification.'; }
  }
  function onCredential(resp) {
    var p = resp && resp.credential ? setTok(resp.credential) : null;
    if (!p) return gateScreen('verify', 'Verification failed. Please try again.');
    start();
  }
  function start() {
    if (!getTok()) return gateScreen('verify');
    shell(barHTML(true) + '<div class="org-loading"><div class="org-spin"></div></div>');
    Promise.resolve(E || loadScript('/org-engine.js?v=1').then(function () { E = window.OrgEngine; }))
      .then(function () { E = E || window.OrgEngine; return api('/data'); })
      .then(function (d) { setData(d); rememberAccess(true); renderAll(); })
      .catch(function (e) {
        if (e && e.status === 401) { clearTok(); return gateScreen('verify', 'Your verification expired. Please verify again.'); }
        if (e && e.status === 403) { rememberAccess(false); return gateScreen('restricted'); }
        gateScreen('error', (e && e.message) || 'Could not load data.');
      });
  }
  function setData(d) {
    S.role = d.role || 'viewer'; S.raw = d.people || []; S.settings = d.settings; S.serverDate = d.serverDate || today();
    if (!S.asOf) S.asOf = S.serverDate;
    S.people = E.prepare(S.raw, S.settings); S.loaded = true;
  }
  function reload() { return api('/data').then(function (d) { setData(d); S.audit = null; renderAll(); }); }

  /* ───────────── derived analytics (recomputed on every change; data set is small) ───────────── */
  var D = null;
  function derive() {
    var asOf = S.asOf, all = S.people, f = E.applyFilters(all, S.f, asOf), cov = E.coverage(all).exitHistoryFrom, cur = E.ymOf(asOf);
    var win = S.preset === 'custom' ? { from: S.cFrom || cur, to: S.cTo || cur } : E.windowFor(S.preset, asOf, all);
    if (win.to > cur) win.to = cur; if (win.from > win.to) win.from = win.to;
    var tFrom = cov && win.from < cov ? (cov <= win.to ? cov : win.to) : win.from;
    var opts = { includeMoves: S.moves };
    var months = E.monthly(f, win.from, win.to, asOf, opts), tmonths = E.monthly(f, tFrom, win.to, asOf, opts);
    D = { f: f, cov: cov, win: win, tFrom: tFrom, clipped: tFrom !== win.from, opts: opts, months: months, tmonths: tmonths,
      sum: E.period(f, win.from, win.to, asOf, opts), tsum: E.period(f, tFrom, win.to, asOf, opts), _g: {}, noCov: !cov };
    return D;
  }
  function grp(dim) { return D._g[dim] || (D._g[dim] = E.groupStats(D.f, dim, D.tFrom, D.win.to, S.asOf, D.opts)); }

  /* ───────────── render shell ───────────── */
  function renderAll() {
    if (!S.people.length) {
      var setup = canWrite()
        ? '<h2>One-time setup</h2><p class="org-note" style="max-width:540px">Your organisation records start from the Resource Movement Tracker. Load it once and the whole module fills in — after that you add joiners, record exits and edit people right here, and the file is never needed again. It is read inside your browser; only the cleaned rows go to the private store.</p><button class="org-btn pri" data-act="import">Load Resource Movement Tracker (.xlsx)</button>'
        : '<h2>No data yet</h2><p class="org-note" style="max-width:540px">The workforce data has not been loaded yet. Please check back later.</p>';
      return shell(barHTML(true) + '<div class="org-main"><div class="org-wrap"><div class="org-empty"><div class="org-gatebox"><div class="ic">👥</div></div>' + setup + '</div></div></div>');
    }
    derive();
    shell(barHTML(false) + slicersHTML() + '<div class="org-main" id="orgMain"><div class="org-wrap" id="orgWrap"></div></div>');
    renderView();
  }
  function renderView() {
    derive();
    var v = S.view, w = $('#orgWrap'); if (!w) return;
    w.innerHTML = '<div class="org-view">' + ({ overview: viewOverview, analytics: viewAnalytics, structure: viewStructure, people: viewPeople, data: viewData, access: viewAccess }[v] || viewOverview)() + '</div>';
    root.querySelectorAll('.org-tab').forEach(function (t) { t.classList.toggle('on', t.dataset.v === v); });
    var c = $('#orgCount'); if (c) c.textContent = fmt(D.f.length) + ' of ' + fmt(S.people.length) + ' people';
    updateChips(); countUps(); S.anim = false;
    if (v === 'data' && !S.audit && isOwner()) loadAudit();
    if (v === 'access' && !S.access && isOwner()) loadAccess();
  }
  function countUps() {
    root.querySelectorAll('[data-to]').forEach(function (el) {
      var to = +el.dataset.to, dec = +(el.dataset.dec || 0), t0 = performance.now(), d = 700;
      if (!S.anim || matchMedia('(prefers-reduced-motion:reduce)').matches) { el.textContent = to.toFixed(dec); return; }
      (function step(t) { var k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3); el.textContent = (to * e).toFixed(dec); if (k < 1) requestAnimationFrame(step); })(t0);
    });
  }

  /* ───────────── slicers ───────────── */
  function optionsFor(dim) {
    if (dim === 'status') return STATUSES.map(function (s) { return { key: s, n: S.people.filter(function (p) { return E.statusOf(p, S.asOf) === s; }).length }; });
    return E.countBy(S.people, dim).sort(function (a, b) { return String(a.key).localeCompare(String(b.key)); });
  }
  function slicersHTML() {
    var presets = [['tracked', 'Since tracking began'], ['fytd', 'FY to date'], ['l3', 'Last 3 months'], ['l6', 'Last 6 months'], ['l12', 'Last 12 months'], ['cytd', 'Calendar YTD'], ['all', 'All time'], ['custom', 'Custom…']];
    var ms = DIMS.map(function (d) {
      var opts = optionsFor(d[0]);
      return '<div class="org-ms" data-dim="' + d[0] + '"><button class="org-chip" data-act="ms">' + d[1] + '</button><div class="org-pop">' + (opts.length > 8 ? '<input type="search" placeholder="Search ' + d[1].toLowerCase() + '…" data-act="optsearch">' : '') +
        '<div class="org-opts">' + opts.map(function (o) { return '<label class="org-opt"><input type="checkbox" value="' + esc(o.key) + '"' + (S.f[d[0]].indexOf(o.key) >= 0 ? ' checked' : '') + '><span>' + esc(o.key) + '</span><span class="n">' + o.n + '</span></label>'; }).join('') + '</div>' +
        '<div class="org-foot"><button class="org-link" data-act="msclear">Clear</button><button class="org-link" data-act="msclose">Done</button></div></div></div>';
    }).join('');
    return '<div class="org-slicers"><select class="org-select" id="orgPreset" aria-label="Period">' + presets.map(function (p) { return '<option value="' + p[0] + '"' + (S.preset === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select>' +
      '<span id="orgCustom" style="display:' + (S.preset === 'custom' ? 'inline-flex' : 'none') + ';gap:6px"><input type="month" class="org-date" id="orgCFrom" value="' + esc(S.cFrom) + '"><input type="month" class="org-date" id="orgCTo" value="' + esc(S.cTo) + '"></span>' + ms +
      '<div class="org-ms" data-dim="dates"><button class="org-chip" data-act="ms">Join / exit dates</button><div class="org-pop" style="min-width:290px"><div class="org-fld" style="gap:8px"><label>Date of joining</label><div class="org-row2"><input type="date" id="orgDojFrom" value="' + esc(S.f.dojFrom) + '"><input type="date" id="orgDojTo" value="' + esc(S.f.dojTo) + '"></div><label>Date of exit</label><div class="org-row2"><input type="date" id="orgExitFrom" value="' + esc(S.f.exitFrom) + '"><input type="date" id="orgExitTo" value="' + esc(S.f.exitTo) + '"></div></div><div class="org-foot"><button class="org-link" data-act="dateclear">Clear</button><button class="org-link" data-act="msclose">Done</button></div></div></div>' +
      '<label class="org-switch' + (S.moves ? ' on' : '') + '" data-act="moves" title="Count people who moved to another team inside Bluecopa as exits"><i></i>Count internal moves as exits</label>' +
      '<button class="org-link" data-act="reset">Reset filters</button><span class="org-count org-mono" id="orgCount"></span></div>';
  }
  function updateChips() {
    root.querySelectorAll('.org-ms').forEach(function (m) {
      var d = m.dataset.dim, btn = m.querySelector('.org-chip'), n = d === 'dates' ? ['dojFrom', 'dojTo', 'exitFrom', 'exitTo'].filter(function (k) { return S.f[k]; }).length : (S.f[d] || []).length;
      var label = d === 'dates' ? 'Join / exit dates' : (DIMS.filter(function (x) { return x[0] === d; })[0] || [0, d])[1];
      btn.classList.toggle('has', n > 0); btn.innerHTML = esc(label) + (n ? ' <b>' + n + '</b>' : '');
    });
  }

  /* ───────────── SVG / HTML chart kit ───────────── */
  function niceMax(v) { if (v <= 5) return Math.max(2, Math.ceil(v)); var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
  function tip(h) { return ' data-tip="' + esc(h) + '"'; }
  function onTip(e) { var t = e.target.closest && e.target.closest('[data-tip]'); if (!t) return; tipEl.innerHTML = t.getAttribute('data-tip'); tipEl.style.display = 'block'; moveTip(e); }
  function moveTip(e) { if (tipEl.style.display !== 'block') return; var x = e.clientX + 14, y = e.clientY + 14, w = tipEl.offsetWidth, h = tipEl.offsetHeight; if (x + w > innerWidth - 8) x = e.clientX - w - 14; if (y + h > innerHeight - 8) y = e.clientY - h - 14; tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px'; }
  function xlabels(items, W, L, R, y) { var n = items.length, bw = (W - L - R) / n, k = Math.max(1, Math.ceil(n / Math.floor((W - L - R) / 44))); return items.map(function (m, i) { return i % k === 0 || i === n - 1 ? '<text x="' + (L + i * bw + bw / 2) + '" y="' + y + '" text-anchor="middle">' + esc(m.label) + '</text>' : ''; }).join(''); }
  function empty(msg) { return '<div class="org-note" style="padding:30px 0;text-align:center">' + esc(msg || 'No data for this selection.') + '</div>'; }

  function chartFlow(ms) {
    if (!ms.length) return empty();
    var W = 680, H = 250, L = 34, R = 8, T = 14, B = 30, n = ms.length, ph = H - T - B;
    var up = niceMax(Math.max.apply(null, ms.map(function (m) { return m.joins; }).concat([1]))), dn = niceMax(Math.max.apply(null, ms.map(function (m) { return m.exits + m.moves; }).concat([1])));
    var zero = T + ph * up / (up + dn), sc = ph / (up + dn), bw = (W - L - R) / n, bar = Math.min(26, bw * .62), g = '';
    [up, up / 2].forEach(function (v) { var y = zero - v * sc; g += '<line class="gl" x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '"/><text x="' + (L - 6) + '" y="' + (y + 3) + '" text-anchor="end">' + Math.round(v) + '</text>'; });
    [dn, dn / 2].forEach(function (v) { var y = zero + v * sc; g += '<line class="gl" x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '"/><text x="' + (L - 6) + '" y="' + (y + 3) + '" text-anchor="end">−' + Math.round(v) + '</text>'; });
    g += '<line class="axis" x1="' + L + '" x2="' + (W - R) + '" y1="' + zero + '" y2="' + zero + '"/>';
    ms.forEach(function (m, i) {
      var x = L + i * bw + (bw - bar) / 2, hj = m.joins * sc, he = m.exits * sc, hm = m.moves * sc;
      var t = '<b>' + esc(m.label) + '</b>' + (m.partial ? ' (to date)' : '') + '<br>Opening <b>' + m.opening + '</b> · Closing <b>' + m.closing + '</b><br>Joined <b>' + m.joins + '</b> · Left <b>' + m.exits + '</b> · Moved <b>' + m.moves + '</b>';
      if (hj) g += '<rect class="org-rise" x="' + x + '" y="' + (zero - hj) + '" width="' + bar + '" height="' + hj + '" rx="3" fill="#5ee0a0" style="animation-delay:' + i * 30 + 'ms"/>';
      if (he) g += '<rect class="org-rise dn" x="' + x + '" y="' + zero + '" width="' + bar + '" height="' + he + '" rx="3" fill="#ff6b7f" style="animation-delay:' + i * 30 + 'ms"/>';
      if (hm) g += '<rect class="org-rise dn" x="' + x + '" y="' + (zero + he) + '" width="' + bar + '" height="' + hm + '" rx="3" fill="#f5b95c" style="animation-delay:' + i * 30 + 'ms"/>';
      g += '<rect x="' + (L + i * bw) + '" y="' + T + '" width="' + bw + '" height="' + ph + '" fill="transparent"' + tip(t) + '/>';
    });
    return '<svg class="org-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Joiners and leavers by month">' + g + xlabels(ms, W, L, R, H - 8) + '</svg>' +
      '<div class="org-leg"><span><i style="background:#5ee0a0"></i>Joined</span><span><i style="background:#ff6b7f"></i>Left</span><span><i style="background:#f5b95c"></i>Moved internally</span></div>';
  }

  function lineChart(series, labels, o) {
    o = o || {}; var W = 680, H = o.h || 230, L = 36, R = 14, T = 16, B = 30, n = labels.length; if (!n) return empty();
    var all = [].concat.apply([], series.map(function (s) { return s.v.filter(function (x) { return x != null; }); })); if (!all.length) return empty();
    var mn = Math.min.apply(null, all), mxv = Math.max.apply(null, all), rough = ((o.zero ? mxv : mxv * 1.06 - mn * .88) / 4) || 1, pw = Math.pow(10, Math.floor(Math.log10(rough))), step = Math.max(1, (rough / pw <= 1 ? 1 : rough / pw <= 2 ? 2 : rough / pw <= 5 ? 5 : 10) * pw), lo = o.zero ? 0 : Math.floor(mn * .88 / step) * step, hi = lo + 4 * step, bw = (W - L - R) / n, ph = H - T - B;
    var X = function (i) { return L + i * bw + bw / 2; }, Y = function (v) { return T + ph * (1 - (v - lo) / (hi - lo)); }, g = '';
    for (var k = 0; k <= 4; k++) { var v = lo + step * k, y = Y(v); g += '<line class="gl" x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '"/><text x="' + (L - 6) + '" y="' + (y + 3) + '" text-anchor="end">' + Math.round(v) + '</text>'; }
    if (o.hatchBefore != null && o.hatchBefore > 0) g += '<rect x="' + L + '" y="' + T + '" width="' + (o.hatchBefore * bw) + '" height="' + ph + '" fill="rgba(245,185,92,.06)" stroke="rgba(245,185,92,.25)" stroke-dasharray="3 4"/><text x="' + (L + 6) + '" y="' + (T + 12) + '" style="fill:#f5b95c">history incomplete</text>';
    series.forEach(function (s, si) {
      var pts = s.v.map(function (v, i) { return v == null ? null : [X(i), Y(v)]; }).filter(Boolean); if (!pts.length) return;
      var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
      if (si === 0 && o.area) g += '<path d="' + d + ' L' + pts[pts.length - 1][0] + ' ' + (T + ph) + ' L' + pts[0][0] + ' ' + (T + ph) + 'Z" fill="' + s.c + '" opacity=".13" class="org-fade"/>';
      g += '<path d="' + d + '" fill="none" stroke="' + s.c + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" class="org-draw" style="--len:' + (pts.length * 140 + 200) + '"/>';
      var lp = pts[pts.length - 1]; g += '<circle cx="' + lp[0] + '" cy="' + lp[1] + '" r="4" fill="' + s.c + '" class="org-fade"/><text x="' + lp[0] + '" y="' + (lp[1] - 9) + '" text-anchor="middle" style="fill:' + s.c + ';font-weight:600">' + (o.fmt ? o.fmt(s.v[s.v.length - 1]) : s.v[s.v.length - 1]) + '</text>';
    });
    labels.forEach(function (l, i) { g += '<rect x="' + (L + i * bw) + '" y="' + T + '" width="' + bw + '" height="' + ph + '" fill="transparent"' + tip('<b>' + esc(l) + '</b><br>' + series.map(function (s) { return esc(s.name) + ': <b>' + (s.v[i] == null ? '—' : (o.fmt ? o.fmt(s.v[i]) : s.v[i])) + '</b>'; }).join('<br>')) + '/>'; });
    var items = labels.map(function (l) { return { label: l }; });
    return '<svg class="org-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.aria || 'Trend') + '">' + g + xlabels(items, W, L, R, H - 8) + '</svg>' + (series.length > 1 ? '<div class="org-leg">' + series.map(function (s) { return '<span><i style="background:' + s.c + '"></i>' + esc(s.name) + '</span>'; }).join('') + '</div>' : '');
  }

  function chartAttr(ms, cov) {
    if (!ms.length) return empty(); var W = 680, H = 230, L = 36, R = 8, T = 22, B = 30, n = ms.length, bw = (W - L - R) / n, bar = Math.min(30, bw * .6), ph = H - T - B;
    var vals = ms.map(function (m) { return m.attrition != null && (!cov || m.ym >= cov) ? m.attrition : null; }), mx = niceMax(Math.max.apply(null, vals.filter(function (v) { return v != null; }).concat([1]))), g = '', mi = vals.indexOf(Math.max.apply(null, vals.filter(function (v) { return v != null; })));
    for (var k = 0; k <= 4; k++) { var v = mx * k / 4, y = T + ph * (1 - v / mx); g += '<line class="gl" x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '"/><text x="' + (L - 6) + '" y="' + (y + 3) + '" text-anchor="end">' + (Math.round(v * 10) / 10) + '%</text>'; }
    ms.forEach(function (m, i) {
      var v = vals[i], x = L + i * bw + (bw - bar) / 2;
      if (v == null) { g += '<text x="' + (x + bar / 2) + '" y="' + (T + ph - 6) + '" text-anchor="middle" style="fill:#4d546a">n/a</text>'; return; }
      var h = v / mx * ph;
      g += '<rect class="org-rise" x="' + x + '" y="' + (T + ph - h) + '" width="' + bar + '" height="' + Math.max(h, 1) + '" rx="3" fill="' + (i === mi && v > 0 ? '#ff6b7f' : '#9b87f5') + '" style="animation-delay:' + i * 30 + 'ms"/>' + (v > 0 ? '<text x="' + (x + bar / 2) + '" y="' + (T + ph - h - 6) + '" text-anchor="middle" style="fill:#e9ebf3">' + v.toFixed(1) + '</text>' : '');
      g += '<rect x="' + (L + i * bw) + '" y="' + T + '" width="' + bw + '" height="' + ph + '" fill="transparent"' + tip('<b>' + esc(m.label) + '</b>' + (m.partial ? ' (to date)' : '') + '<br>Attrition <b>' + v.toFixed(1) + '%</b><br>' + m.counted + ' left ÷ avg headcount ' + m.avgHC.toFixed(1)) + '/>';
    });
    return '<svg class="org-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Monthly attrition">' + g + xlabels(ms, W, L, R, H - 8) + '</svg>';
  }

  function chartBridge(s) {
    var W = 520, H = 240, L = 10, R = 10, T = 26, B = 40, ph = H - T - B;
    var steps = [{ l: 'Opening', v: s.opening, from: 0, to: s.opening, c: '#6cb6ff' }, { l: 'Joined', v: s.joins, from: s.opening, to: s.opening + s.joins, c: '#5ee0a0', sg: '+' }, { l: 'Left', v: s.exits, from: s.opening + s.joins, to: s.opening + s.joins - s.exits, c: '#ff6b7f', sg: '−' }, { l: 'Moved', v: s.moves, from: s.opening + s.joins - s.exits, to: s.opening + s.joins - s.exits - s.moves, c: '#f5b95c', sg: '−' }, { l: 'Closing', v: s.closing, from: 0, to: s.closing, c: '#6cb6ff' }];
    var mx = niceMax(Math.max.apply(null, steps.map(function (x) { return Math.max(x.from, x.to); }).concat([1]))), bw = (W - L - R) / steps.length, bar = Math.min(54, bw * .6), Y = function (v) { return T + ph * (1 - v / mx); }, g = '<line class="axis" x1="' + L + '" x2="' + (W - R) + '" y1="' + (T + ph) + '" y2="' + (T + ph) + '"/>';
    steps.forEach(function (st, i) {
      var top = Math.max(st.from, st.to), bot = Math.min(st.from, st.to), x = L + i * bw + (bw - bar) / 2;
      g += '<rect class="org-rise" x="' + x + '" y="' + Y(top) + '" width="' + bar + '" height="' + Math.max(Y(bot) - Y(top), 1.5) + '" rx="4" fill="' + st.c + '" style="animation-delay:' + i * 80 + 'ms"/><text x="' + (x + bar / 2) + '" y="' + (Y(top) - 7) + '" text-anchor="middle" style="fill:#e9ebf3;font-size:11px">' + (st.sg || '') + st.v + '</text><text x="' + (x + bar / 2) + '" y="' + (H - 18) + '" text-anchor="middle">' + st.l + '</text>';
    });
    return '<svg class="org-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Headcount bridge">' + g + '</svg>';
  }

  function donut(items, o) {
    o = o || {}; items = items.filter(function (i) { return i.n > 0; }); if (!items.length) return empty();
    var top = items.slice(0, 6), rest = items.slice(6).reduce(function (a, i) { return a + i.n; }, 0); if (rest) top.push({ key: 'Other', n: rest });
    var tot = top.reduce(function (a, i) { return a + i.n; }, 0), C = 2 * Math.PI * 52, off = 0, g = '';
    top.forEach(function (it, i) { var len = it.n / tot * C; g += '<circle cx="75" cy="75" r="52" fill="none" stroke="' + (o.colors ? o.colors[i % o.colors.length] : PAL[i % PAL.length]) + '" stroke-width="20" stroke-dasharray="' + Math.max(len - 1.5, .5) + ' ' + (C - Math.max(len - 1.5, .5)) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 75 75)"' + tip('<b>' + esc(it.key) + '</b><br>' + it.n + ' · ' + Math.round(it.n / tot * 100) + '%') + '/>'; off += len; });
    return '<div class="org-donutwrap"><svg viewBox="0 0 150 150" role="img" aria-label="' + esc(o.aria || 'Distribution') + '">' + g + '<text x="75" y="76" text-anchor="middle" style="font:600 24px \'Playfair Display\',serif;fill:#fff">' + tot + '</text><text x="75" y="92" text-anchor="middle">' + esc(o.center || 'total') + '</text></svg><div class="org-dl">' +
      top.map(function (it, i) { return '<div><i style="background:' + (o.colors ? o.colors[i % o.colors.length] : PAL[i % PAL.length]) + '"></i>' + esc(it.key) + '<span class="n">' + it.n + '</span></div>'; }).join('') + '</div></div>';
  }

  function hbars(items, o) {
    o = o || {}; if (!items.length) return empty(); var mx = o.max || Math.max.apply(null, items.map(function (i) { return i.n; }).concat([1])), tot = o.total;
    return '<div class="org-bars">' + items.map(function (it, i) { return '<div class="org-bar-row"' + (it.tip ? tip(it.tip) : '') + '><span class="nm" title="' + esc(it.key) + '">' + esc(it.key) + '</span><span class="tr"><span class="fl" style="width:' + (it.n / mx * 100) + '%;background:' + (it.c || o.color || 'var(--head)') + ';animation-delay:' + i * 40 + 'ms"></span></span><span class="v">' + (o.fmt ? o.fmt(it.n) : it.n) + (tot ? '<em>' + Math.round(it.n / tot * 100) + '%</em>' : '') + '</span></div>'; }).join('') + '</div>';
  }

  function spark(vals, c) {
    if (vals.length < 2) return ''; var W = 130, H = 44, lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), r = hi - lo || 1;
    var pts = vals.map(function (v, i) { return [i / (vals.length - 1) * W, H - 6 - (v - lo) / r * (H - 12)]; }), d = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    return '<svg class="spark" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true"><path d="' + d + ' L' + W + ' ' + H + ' L0 ' + H + 'Z" fill="' + c + '" opacity=".14"/><path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="2" stroke-linecap="round" class="org-draw" style="--len:260"/><circle cx="' + pts[pts.length - 1][0] + '" cy="' + pts[pts.length - 1][1] + '" r="3.5" fill="' + c + '"/></svg>';
  }
  function deltaChip(d, unit, dec) {
    if (!d || d.abs == null) return '<span class="org-delta na">n/a</span>';
    var a = d.abs, n = Math.abs(a).toFixed(unit === 'pp' ? 1 : (dec || 0)), arrow = a > 0 ? '▲ +' : a < 0 ? '▼ −' : '● ';
    return '<span class="org-delta ' + (d.good == null ? 'flat' : d.good ? 'good' : 'bad') + '">' + arrow + n + (unit === 'pp' ? ' pp' : '') + '</span>';
  }
  function kpi(cls, label, valHTML, sub, extra) { return '<div class="org-panel org-kpi ' + cls + '"><div class="lab">' + label + '</div><div class="val">' + valHTML + '</div><div class="sub">' + (sub || '') + '</div>' + (extra || '') + '</div>'; }
  function panel(cls, title, small, body) { return '<div class="org-panel ' + cls + '"><div class="org-ph"><h3>' + title + '</h3>' + (small ? '<small>' + small + '</small>' : '') + '</div>' + body + '</div>'; }
  function covBanner() {
    if (!D.cov) return '';
    var parts = [];
    if (D.clipped) parts.push('Attrition is measured from <b>' + E.monLabel(D.tFrom) + '</b>, when exit records begin. Months before that are shown for headcount and joiners only.');
    parts.push('Exit records in the file start <b>' + E.monLabel(D.cov) + '</b>; people who left earlier are not included, so earlier headcount is understated.');
    return '<div class="org-banner info"><span>ℹ️</span><span>' + parts.join(' ') + '</span></div>';
  }

  /* ───────────── view: overview ───────────── */
  function viewOverview() {
    var f = D.f, asOf = S.asOf, onRoll = E.headcountAt(f, asOf), sum = D.sum, ts = D.tsum, ms = D.months;
    var ten = E.avgTenure(f, asOf, 'onroll'), notice = f.filter(function (p) { return E.statusOf(p, asOf) === 'Serving Notice'; });
    var nextLast = notice.map(function (p) { return p.exitDate; }).sort()[0];
    var designations = E.countBy(f, 'designation', function (p) { return E.onRollAt(p, asOf); }).map(function (x) { return { key: x.key, n: x.n }; });
    var levels = E.countBy(f, 'level', function (p) { return E.onRollAt(p, asOf); }).sort(function (a, b) { return a.key.localeCompare(b.key); });
    var teams = E.countBy(f, 'team', function (p) { return E.onRollAt(p, asOf); }), custs = E.countBy(f, 'customer', function (p) { return E.onRollAt(p, asOf); }).slice(0, 9);
    var mgrs = E.countBy(f, 'manager', function (p) { return E.onRollAt(p, asOf); }).slice(0, 8), locs = E.countBy(f, 'location', function (p) { return E.onRollAt(p, asOf); });
    var sigs = E.signals(f, D.tmonths, ts, { customer: grp('customer'), manager: grp('manager') }, asOf);
    var covIdx = D.cov ? ms.filter(function (m) { return m.ym < D.cov; }).length : 0;
    return covBanner() +
      '<div class="org-grid">' +
      kpi('hero head c6', 'On roll · as of ' + fdate(asOf), '<span data-to="' + onRoll + '">0</span><small>people</small>', fmt(sum.opening) + ' at start of window → ' + fmt(sum.closing) + ' now', spark(ms.map(function (m) { return m.closing; }), '#6cb6ff')) +
      kpi('join c3', 'Joined · window', '<span data-to="' + sum.joins + '">0</span>', 'New joiners between ' + E.monLabel(D.win.from) + ' and ' + E.monLabel(D.win.to)) +
      kpi('exit c3', 'Left · window', '<span data-to="' + sum.counted + '">0</span>', (S.moves ? 'Including ' + sum.moves + ' internal move' + (sum.moves === 1 ? '' : 's') : 'Resignations & exits' + (sum.moves ? ' · +' + sum.moves + ' moved internally (not counted)' : ''))) +
      kpi('c3', 'Attrition · ' + (D.clipped ? 'tracked months' : 'window'), '<span data-to="' + (ts.attrition || 0) + '" data-dec="1">0</span><small>%</small>', ts.attrition == null ? 'Not enough data' : fmt(ts.counted) + ' exits ÷ avg headcount ' + ts.avgHC.toFixed(1) + (ts.annualised != null ? '<br>Annualised run-rate ' + pct(ts.annualised, 0) : '')) +
      kpi('c3 ' + (sum.net >= 0 ? 'join' : 'exit'), 'Net headcount growth', '<span>' + (sum.net > 0 ? '+' : sum.net < 0 ? '−' : '') + '<span data-to="' + Math.abs(sum.net) + '">0</span></span>', 'Joiners − leavers − moves (' + fmt(sum.opening) + ' → ' + fmt(sum.closing) + ')') +
      kpi('c3', 'Average tenure · on roll', ten == null ? '—' : '<span data-to="' + (ten / 12) + '" data-dec="1">0</span><small>years</small>', ten == null ? '' : Math.round(ten) + ' months on average') +
      kpi('move c3', 'Serving notice', '<span data-to="' + notice.length + '">0</span>', notice.length ? 'Next last day ' + fdate(nextLast) : 'Nobody currently on notice') + '</div>' +
      '<div class="org-sec">Movement</div>' +
      '<div class="org-grid">' + panel('c7', 'Joiners & leavers by month', E.monLabel(D.win.from) + ' – ' + E.monLabel(D.win.to), chartFlow(ms)) +
      panel('c5', 'Headcount trend', 'closing, month-end', lineChart([{ name: 'Closing headcount', v: ms.map(function (m) { return m.closing; }), c: '#6cb6ff' }], ms.map(function (m) { return m.label; }), { area: true, hatchBefore: covIdx, aria: 'Headcount trend' })) +
      panel('c7', 'Monthly attrition rate', 'exits ÷ average headcount', chartAttr(ms, D.cov)) +
      panel('c5', 'Signals', 'auto-generated', sigs.length ? '<div class="org-sig">' + sigs.map(function (s) { return '<div class="' + s.tone + '"><i></i><span>' + esc(s.text) + '</span></div>'; }).join('') + '</div>' : empty('Not enough movement in this window to surface signals.')) + '</div>' +
      '<div class="org-sec">Composition today</div>' +
      '<div class="org-grid">' + panel('c4', 'By designation', 'standardised', hbars(designations, { total: onRoll, color: 'linear-gradient(90deg,#6cb6ff,#9b87f5)' })) +
      panel('c4', 'By organisational level', 'derived from designation', donut(levels, { colors: [LVL_COL[1], LVL_COL[2], LVL_COL[3], LVL_COL[4], '#8d93a8'], center: 'on roll', aria: 'By level' })) +
      panel('c4', 'By team / POD', '', hbars(teams, { total: onRoll, color: '#5ee0a0' })) +
      panel('c4', 'By customer', 'top 9', hbars(custs, { total: onRoll, color: '#f5b95c' })) +
      panel('c4', 'Reporting manager · team size', 'direct reports on roll', hbars(mgrs, { total: onRoll, color: '#b794f6' })) +
      panel('c4', 'By location', '', donut(locs, { center: 'on roll', aria: 'By location' })) + '</div>';
  }

  /* ───────────── view: analytics ───────────── */
  function viewAnalytics() {
    var f = D.f, asOf = S.asOf, cmp = E.comparisons(f, asOf, D.opts), ms = D.months, tm = D.tmonths;
    var cumJ = 0, cumX = 0, cj = ms.map(function (m) { return cumJ += m.joins; }), cx = ms.map(function (m) { return cumX += m.counted; });
    var rows = ms.map(function (m) {
      var tracked = !D.cov || m.ym >= D.cov;
      return '<tr><td>' + esc(m.label) + (m.partial ? ' <span class="org-badge">to date</span>' : '') + '</td><td class="num">' + m.opening + '</td><td class="num" style="color:var(--join)">+' + m.joins + '</td><td class="num" style="color:var(--exit)">' + (m.exits ? '−' + m.exits : '0') + '</td><td class="num" style="color:var(--move)">' + (m.moves ? '−' + m.moves : '0') + '</td><td class="num">' + (m.net > 0 ? '+' : '') + m.net + '</td><td class="num"><b>' + m.closing + '</b></td><td class="num">' + m.avgHC.toFixed(1) + '</td><td class="num">' + (tracked && m.attrition != null ? pct(m.attrition) + '<span class="org-in" style="width:' + Math.min(70, m.attrition * 4) + 'px"></span>' : '<span style="color:var(--mu2)">n/a</span>') + '</td></tr>';
    }).join('');
    var dim = S.hot, g = grp(dim).slice().sort(function (a, b) { return (b.attrition || -1) - (a.attrition || -1) || b.headcount - a.headcount; }), gmax = Math.max.apply(null, g.map(function (x) { return x.attrition || 0; }).concat([1]));
    var hot = '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">' + HOT.map(function (h) { return '<button class="org-chip' + (dim === h[0] ? ' has' : '') + '" data-act="hot" data-d="' + h[0] + '">' + h[1] + '</button>'; }).join('') + '</div>' +
      '<div class="org-tw"><table class="org-t"><thead><tr><th>' + (HOT.filter(function (h) { return h[0] === dim; })[0] || [0, ''])[1] + '</th><th class="num">Opening</th><th class="num">Closing</th><th class="num">Net</th><th class="num">Joined</th><th class="num">Left</th><th class="num">Avg HC</th><th class="num">Attrition</th></tr></thead><tbody>' +
      g.map(function (x) { return '<tr><td>' + esc(x.key) + (x.avgHC < 5 && x.counted ? ' <span class="org-badge" title="Fewer than 5 people on average — percentages swing widely">small base</span>' : '') + '</td><td class="num">' + x.opening + '</td><td class="num">' + x.closing + '</td><td class="num" style="color:' + (x.net > 0 ? 'var(--join)' : x.net < 0 ? 'var(--exit)' : 'var(--mu)') + '">' + (x.net > 0 ? '+' : '') + x.net + '</td><td class="num">' + x.joins + '</td><td class="num">' + x.counted + '</td><td class="num">' + x.avgHC.toFixed(1) + '</td><td class="num">' + (x.attrition != null ? pct(x.attrition) + '<span class="org-in" style="width:' + (x.attrition / gmax * 70) + 'px;background:' + (x.attrition > 0 ? 'var(--exit)' : 'var(--mu2)') + '"></span>' : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>';
    var exitedIn = f.filter(function (p) { return p.exitDate && p.exitDate <= asOf && p.doj && !p.notJoined && E.ymOf(p.exitDate) >= D.tFrom && E.ymOf(p.exitDate) <= D.win.to; });
    var reasons = E.countBy(exitedIn, function (p) { return p.exitType === 'Internal Movement' ? 'Moved internally' : (p.exitReason || 'Reason not recorded'); });
    var early = exitedIn.filter(function (p) { return E.daysBetween(p.doj, p.exitDate) <= 90; });
    var tOn = E.tenureBuckets(f, asOf, 'onroll'), tEx = E.tenureBuckets(f.filter(function (p) { return exitedIn.indexOf(p) >= 0; }), asOf, 'exited');
    var onRoll = E.headcountAt(f, asOf), over12 = f.filter(function (p) { return E.onRollAt(p, asOf) && E.tenureMonths(p, asOf) >= 12; }).length, newbies = f.filter(function (p) { return E.onRollAt(p, asOf) && E.tenureMonths(p, asOf) < 6; }).length;
    var ts = D.tsum, aEx = E.avgTenure(f.filter(function (p) { return exitedIn.indexOf(p) >= 0; }), asOf, 'exited'), aOn = E.avgTenure(f, asOf, 'onroll');
    var stable = [['Retention rate', ts.attrition == null ? '—' : pct(Math.max(0, 100 - ts.attrition)), 'share of average headcount retained in the window'], ['On roll > 12 months', onRoll ? pct(over12 / onRoll * 100, 0) : '—', over12 + ' of ' + onRoll + ' people'], ['New joiners < 6 months', onRoll ? pct(newbies / onRoll * 100, 0) : '—', newbies + ' of ' + onRoll + ' people'], ['Early exits (≤ 90 days)', exitedIn.length ? pct(early.length / exitedIn.length * 100, 0) : '—', early.length + ' of ' + exitedIn.length + ' leavers'], ['Avg tenure · leavers vs on roll', (aEx == null ? '—' : (aEx / 12).toFixed(1) + 'y') + ' vs ' + (aOn == null ? '—' : (aOn / 12).toFixed(1) + 'y'), 'tenure at exit vs tenure today']];
    return covBanner() + '<div class="org-sec">Period comparison</div><div class="org-grid">' + cmp.map(function (c) {
      var rowsC = [['Closing headcount', c.closing, '', 0, c.A.closing, c.B.closing], ['Joined', c.joins, '', 0, c.A.joins, c.B.joins], ['Left', c.exits, '', 0, c.A.counted, c.B.counted], ['Attrition', c.attrition, 'pp', 1, c.A.attrition, c.B.attrition]];
      return panel('c4', c.title, c.labelA + ' vs ' + c.labelB, '<div style="display:flex;flex-direction:column;gap:9px">' + rowsC.map(function (r) { var na = r[1] == null; return '<div style="display:flex;align-items:baseline;gap:10px;font-size:13px"><span style="color:var(--mu);flex:1">' + r[0] + '</span><span class="org-mono" style="color:#fff">' + (na ? '—' : (r[3] ? pct(r[4]) : fmt(r[4]))) + '</span><span class="org-mono" style="color:var(--mu2)">' + (na ? '—' : (r[3] ? pct(r[5]) : fmt(r[5]))) + '</span>' + deltaChip(r[1], r[2], r[3]) + '</div>'; }).join('') + (c.exitComparable ? '' : '<div class="org-note" style="margin-top:4px">Exit counts and attrition are not comparable: ' + esc(c.labelB) + ' is before exit records begin' + (D.cov ? ' (' + E.monLabel(D.cov) + ')' : '') + '. Headcount and joiners compare on survivors only.</div>') + '</div>');
    }).join('') + '</div>' +
      '<div class="org-sec">Headcount movement</div><div class="org-grid">' + panel('c5', 'Opening → closing bridge', E.monLabel(D.win.from) + ' – ' + E.monLabel(D.win.to), chartBridge(D.sum)) +
      panel('c7', 'Hiring vs attrition', 'cumulative', lineChart([{ name: 'Joined', v: cj, c: '#5ee0a0' }, { name: 'Left', v: cx, c: '#ff6b7f' }], ms.map(function (m) { return m.label; }), { zero: true, aria: 'Cumulative hiring and attrition' })) +
      panel('c12', 'Monthly ledger', 'opening + joined − left − moved = closing', '<div class="org-tw"><table class="org-t"><thead><tr><th>Month</th><th class="num">Opening</th><th class="num">Joined</th><th class="num">Left</th><th class="num">Moved</th><th class="num">Net</th><th class="num">Closing</th><th class="num">Avg HC</th><th class="num">Attrition</th></tr></thead><tbody>' + (rows || '<tr><td colspan="9">No months in range</td></tr>') + '</tbody></table></div><div class="org-note" style="margin-top:10px">Attrition % = exits in the month ÷ average headcount ((opening + closing) ÷ 2) × 100.</div>') + '</div>' +
      '<div class="org-sec">Hotspots & team growth</div><div class="org-grid">' + panel('c12', 'Attrition and growth by ' + (HOT.filter(function (h) { return h[0] === dim; })[0] || [0, ''])[1].toLowerCase(), E.monLabel(D.tFrom) + ' – ' + E.monLabel(D.win.to), hot) + '</div>' +
      '<div class="org-sec">Tenure & stability</div><div class="org-grid">' + panel('c4', 'Tenure · people on roll', 'today', hbars(tOn.map(function (b) { return { key: b.label, n: b.n }; }), { total: onRoll, color: '#6cb6ff' })) +
      panel('c4', 'Tenure at exit · leavers', 'in window', hbars(tEx.map(function (b) { return { key: b.label, n: b.n }; }), { total: exitedIn.length, color: '#ff6b7f' })) +
      panel('c4', 'Workforce stability', '', '<div style="display:flex;flex-direction:column;gap:12px">' + stable.map(function (s) { return '<div><div style="display:flex;justify-content:space-between;gap:10px;align-items:baseline"><span style="font-size:12.5px;color:var(--mu)">' + s[0] + '</span><span class="org-mono" style="color:#fff;font-size:15px">' + s[1] + '</span></div><div class="org-note">' + s[2] + '</div></div>'; }).join('') + '</div>') +
      panel('c6', 'Why people left', 'window', reasons.length ? donut(reasons.map(function (r) { return { key: r.key, n: r.n }; }), { center: 'left', aria: 'Exit reasons' }) : empty('No exits in this window.')) +
      panel('c6', 'Early exits (≤ 90 days)', 'window', early.length ? '<div class="org-tw"><table class="org-t" style="min-width:420px"><thead><tr><th>Name</th><th>Designation</th><th>Joined</th><th>Left</th><th class="num">Days</th></tr></thead><tbody>' + early.map(function (p) { return '<tr class="clk" data-act="open" data-id="' + esc(p.id) + '"><td>' + esc(p.name) + '</td><td>' + esc(p.designation) + '</td><td>' + fdate(p.doj) + '</td><td>' + fdate(p.exitDate) + '</td><td class="num">' + E.daysBetween(p.doj, p.exitDate) + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty('No early exits in this window.')) + '</div>';
  }

  /* ───────────── view: structure ───────────── */
  function nodeHTML(n, depth) {
    var kids = n.children, nonLeaf = kids.filter(function (c) { return c.children.length; }), leaf = kids.filter(function (c) { return !c.children.length; });
    var open = S.open[n.id] != null ? S.open[n.id] : depth < 2, has = kids.length > 0, lvl = n.person ? (S.people.filter(function (p) { return p.id === n.person.id; })[0] || {}).levelRank || 0 : 0;
    var gone = n.status && n.status !== 'Active' && n.status !== 'Serving Notice';
    var h = '<div class="org-node' + (n.external ? ' ext' : '') + '" data-id="' + esc(n.id) + '"><button class="org-car' + (open ? ' open' : '') + (has ? '' : ' none') + '" data-act="node" data-id="' + esc(n.id) + '" aria-label="Toggle">▶</button>' +
      '<span class="org-av" style="background:' + (n.external ? '#3b4157' : LVL_COL[lvl] || LVL_COL[0]) + '">' + esc(n.external ? '?' : initials(n.name)) + '</span><span><span class="nm">' + esc(n.name) + '</span> <span class="ds">' + esc(n.designation || '') + (gone ? ' · ' + esc(n.status) : '') + '</span></span>' +
      '<span class="cnt">' + (has ? kids.length + ' direct · ' + n.total + ' in team' : '') + '</span></div>';
    if (has && open) h += '<div class="org-kids">' + nonLeaf.map(function (c) { return nodeHTML(c, depth + 1); }).join('') + (leaf.length ? '<div class="org-cloud">' + leaf.map(function (c) { return '<span class="' + (c.status && c.status !== 'Active' && c.status !== 'Serving Notice' ? 'gone' : '') + '" title="' + esc(c.designation) + '">' + esc(c.name) + '</span>'; }).join('') + '</div>' : '') + '</div>';
    return h;
  }
  function viewStructure() {
    var f = D.f, asOf = S.asOf, onRollP = f.filter(function (p) { return E.onRollAt(p, asOf); }), lv = S.settings.levels || [];
    var tot = onRollP.length, tree = E.buildTree(f.filter(function (p) { return E.onRollAt(p, asOf) || E.statusOf(p, asOf) === 'Serving Notice'; }), S.people, S.treeLine, asOf);
    var ladder = lv.map(function (l) {
      var ps = onRollP.filter(function (p) { return p.levelRank === l.rank; }), des = E.countBy(ps, 'designation');
      return '<div class="org-lvl"><span class="rk" style="background:' + LVL_COL[l.rank] + '">' + l.rank + '</span><div><div class="nm">' + esc(l.name) + '</div><div class="ds">' + (des.map(function (d) { return esc(d.key) + ' ' + d.n; }).join(' · ') || 'No one on roll') + '</div></div><div class="ct">' + ps.length + '<small>' + (tot ? Math.round(ps.length / tot * 100) : 0) + '% of org</small></div></div>';
    }).join('') + (function () { var u = onRollP.filter(function (p) { return !p.levelRank; }); return u.length ? '<div class="org-lvl"><span class="rk" style="background:' + LVL_COL[0] + '">?</span><div><div class="nm">Unmapped</div><div class="ds">' + esc(E.countBy(u, 'designation').map(function (d) { return d.key + ' ' + d.n; }).join(' · ')) + '</div></div><div class="ct">' + u.length + '</div></div>' : ''; })();
    var dims = DIMS.filter(function (d) { return d[0] !== 'status'; }), rowD = S.mxRow, colD = S.mxCol;
    var rowsK = E.countBy(onRollP, rowD).map(function (x) { return x.key; }), colsK = E.countBy(onRollP, colD).map(function (x) { return x.key; }), cell = {}, mx = 1;
    onRollP.forEach(function (p) { var k = p[rowD] + '||' + p[colD]; cell[k] = (cell[k] || 0) + 1; mx = Math.max(mx, cell[k]); });
    var sel = function (id, val) { return '<select class="org-select" id="' + id + '">' + dims.map(function (d) { return '<option value="' + d[0] + '"' + (val === d[0] ? ' selected' : '') + '>' + d[1] + '</option>'; }).join('') + '</select>'; };
    var heat = '<div class="org-tw" style="padding:6px"><table class="org-heat"><thead><tr><th></th>' + colsK.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '<th>Total</th></tr></thead><tbody>' + rowsK.map(function (r) {
      var rt = 0; return '<tr><th class="r">' + esc(r) + '</th>' + colsK.map(function (c) { var v = cell[r + '||' + c] || 0; rt += v; return '<td style="' + (v ? 'background:rgba(155,135,245,' + (.14 + .7 * v / mx).toFixed(2) + ')' : '') + '"' + (v ? tip('<b>' + esc(r) + '</b> × ' + esc(c) + '<br>' + v + ' people') : '') + '>' + (v || '') + '</td>'; }).join('') + '<td style="background:rgba(255,255,255,.07)">' + rt + '</td></tr>';
    }).join('') + '</tbody></table></div>';
    return '<div class="org-grid">' + panel('c5', 'Levels & headcount', 'on roll · levels derived from designation', '<div>' + ladder + '</div><div class="org-note" style="margin-top:8px">The tracker has no “level” column, so levels come from the standardised designation. Edit the mapping in Data &amp; Methodology.</div>') +
      panel('c7', 'Reporting structure', tot + ' on roll', '<div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap"><button class="org-chip' + (S.treeLine === 'manager' ? ' has' : '') + '" data-act="line" data-l="manager">Reporting manager</button><button class="org-chip' + (S.treeLine === 'otc' ? ' has' : '') + '" data-act="line" data-l="otc">OTC manager</button><span class="org-sp"></span><button class="org-link" data-act="expand">Expand all</button><button class="org-link" data-act="collapse">Collapse all</button></div><div class="org-tree" style="max-height:560px;overflow:auto">' + (tree.length ? tree.map(function (r) { return nodeHTML(r, 0); }).join('') : empty()) + '</div><div class="org-note" style="margin-top:10px">Names in italics are managers who are not on the register. Struck-through names have left or moved.</div>') +
      panel('c12', 'Team composition matrix', 'who sits where · on roll', '<div style="display:flex;gap:10px;align-items:center;margin-bottom:12px;flex-wrap:wrap"><span class="org-note">Rows</span>' + sel('orgMxRow', rowD) + '<span class="org-note">Columns</span>' + sel('orgMxCol', colD) + '</div>' + heat) + '</div>';
  }

  /* ───────────── view: people ───────────── */
  function statusPill(s) { var c = s === 'Active' ? 'Active' : s === 'Exited' ? 'Exited' : s === 'Serving Notice' ? 'Serving' : s === 'Moved Internally' ? 'Moved' : 'Other'; return '<span class="org-pill ' + c + '">' + esc(s) + '</span>'; }
  function viewPeople() {
    var asOf = S.asOf, rows = D.f.slice(); if (S.q) { var q = S.q.toLowerCase(); rows = rows.filter(function (p) { return (p.name + ' ' + p.empId + ' ' + p.email + ' ' + p.designation).toLowerCase().indexOf(q) >= 0; }); }
    var k = S.sort.k, d = S.sort.d, val = function (p) { if (k === 'status') return E.statusOf(p, asOf); if (k === 'tenure') return E.tenureMonths(p, asOf) || 0; return p[k] == null ? '' : p[k]; };
    rows.sort(function (a, b) { var x = val(a), y = val(b); return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * d; });
    var per = 50, pages = Math.max(1, Math.ceil(rows.length / per)); if (S.page >= pages) S.page = pages - 1;
    var cols = [['name', 'Employee'], ['designation', 'Designation'], ['level', 'Level'], ['team', 'Team'], ['customer', 'Customer'], ['manager', 'Reports to'], ['otc', 'OTC manager'], ['location', 'Location'], ['doj', 'Joined'], ['tenure', 'Tenure'], ['status', 'Status'], ['exitDate', 'Exit']];
    var th = cols.map(function (c) { return '<th class="s" data-act="sort" data-k="' + c[0] + '">' + c[1] + (S.sort.k === c[0] ? (S.sort.d > 0 ? ' ▲' : ' ▼') : '') + '</th>'; }).join('');
    var body = rows.slice(S.page * per, S.page * per + per).map(function (p) {
      var st = E.statusOf(p, asOf), gone = st === 'Exited' || st === 'Moved Internally', t = E.tenureMonths(p, asOf);
      return '<tr class="clk' + (gone ? ' gone' : '') + '" data-act="open" data-id="' + esc(p.id) + '"><td><div class="nmcell"><span class="org-av" style="background:' + (gone ? '#3b4157' : LVL_COL[p.levelRank] || LVL_COL[0]) + '">' + esc(initials(p.name)) + '</span><div>' + esc(p.name) + '<small>' + esc(p.empId || 'no ID') + '</small></div></div></td><td' + (p.roleOriginal && p.roleOriginal !== p.designation ? ' title="Original: ' + esc(p.roleOriginal) + '"' : '') + '>' + esc(p.designation) + '</td><td>' + esc(p.level) + '</td><td>' + esc(p.team) + '</td><td>' + esc(p.customer) + '</td><td>' + esc(p.manager) + '</td><td>' + esc(p.otc) + '</td><td>' + esc(p.location) + '</td><td>' + fdate(p.doj) + '</td><td class="num">' + (t == null ? '—' : t < 12 ? Math.round(t) + ' mo' : (t / 12).toFixed(1) + ' y') + '</td><td>' + statusPill(st) + '</td><td>' + fdate(p.exitDate) + '</td></tr>';
    }).join('');
    return '<div class="org-panel"><div class="org-ph" style="flex-wrap:wrap"><h3>People register <small style="margin-left:8px">history is kept — nobody is ever deleted</small></h3><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><input type="search" class="org-select" id="orgQ" placeholder="Search name, ID, email…" value="' + esc(S.q) + '" style="min-width:230px">' + (canWrite() ? '<button class="org-btn pri" data-act="add">＋ Add employee</button><button class="org-btn dng" data-act="exitnew">Record an exit</button>' : '') + '</div></div>' +
      '<div class="org-tw" style="max-height:calc(100vh - 330px)"><table class="org-t" style="min-width:1250px"><thead><tr>' + th + '</tr></thead><tbody>' + (body || '<tr><td colspan="12" style="text-align:center;color:var(--mu);padding:30px">No people match these filters.</td></tr>') + '</tbody></table></div>' +
      '<div class="org-pager"><span>' + fmt(rows.length) + ' people</span><button class="org-btn" data-act="pg" data-d="-1"' + (S.page ? '' : ' disabled') + '>‹ Prev</button><span>Page ' + (S.page + 1) + ' / ' + pages + '</span><button class="org-btn" data-act="pg" data-d="1"' + (S.page + 1 < pages ? '' : ' disabled') + '>Next ›</button></div></div>';
  }

  /* ───────────── view: data & methodology ───────────── */
  function viewData() {
    var issues = E.dataQuality(S.raw, S.people, S.asOf), std = {}, des = {};
    S.people.forEach(function (p) { var k = (p.roleOriginal || '(blank)') + '→' + p.designation; std[k] = std[k] || { o: p.roleOriginal || '(blank)', s: p.designation, n: 0 }; std[k].n++; des[p.designation] = p.levelRank; });
    var stdRows = Object.keys(std).map(function (k) { return std[k]; }).sort(function (a, b) { return a.s.localeCompare(b.s) || b.n - a.n; });
    var lv = S.settings.levels || [];
    var map = Object.keys(des).sort().map(function (d) { return '<tr><td>' + esc(d) + '</td><td><select class="org-select" data-lm="' + esc(d) + '"' + (canWrite() ? '' : ' disabled') + '><option value="0"' + (!des[d] ? ' selected' : '') + '>Unmapped</option>' + lv.map(function (l) { return '<option value="' + l.rank + '"' + (des[d] === l.rank ? ' selected' : '') + '>' + l.rank + ' · ' + esc(l.name) + '</option>'; }).join('') + '</select></td></tr>'; }).join('');
    var aud = S.audit ? '<div class="org-tw" style="max-height:300px"><table class="org-t" style="min-width:520px"><thead><tr><th>When</th><th>Action</th><th>Who</th><th>Detail</th></tr></thead><tbody>' + S.audit.map(function (a) { return '<tr><td class="org-mono">' + esc((a.ts || '').replace('T', ' ').slice(0, 16)) + '</td><td>' + esc(a.action) + '</td><td>' + esc(a.actor || '') + '</td><td>' + esc(a.name || (a.rows ? a.rows + ' rows (' + a.inserted + ' new, ' + a.updated + ' updated)' : '') || '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="org-note">Loading…</div>';
    return '<div class="org-grid">' + panel('c7', 'Data gaps that need your input', issues.filter(function (i) { return i.sev === 'input'; }).length + ' to resolve', '<div class="org-dq">' + issues.map(function (i) { return '<details class="org-dqi"><summary><span class="tag ' + i.sev + '">' + (i.sev === 'input' ? 'Needs input' : 'FYI') + '</span>' + esc(i.title) + '</summary><p>' + esc(i.detail) + '</p>' + (i.list.length ? '<div class="org-cloud" style="padding:0">' + i.list.map(function (n) { return '<span>' + esc(n) + '</span>'; }).join('') + '</div>' : '') + '</details>'; }).join('') + '</div>') +
      panel('c5', 'Methodology', '', '<div class="org-note" style="display:flex;flex-direction:column;gap:9px"><div><b style="color:#fff">Attrition %</b> = exits during the period ÷ average headcount × 100. Average headcount is the mean of each month’s (opening + closing) ÷ 2.</div><div><b style="color:#fff">Exit date</b> is the actual left date (asset return) when earlier than the official last working day, matching the tracker. Internal moves are shown separately and only count as exits if you switch them on.</div><div><b style="color:#fff">Headcount</b> on any date = joined on/before it and not yet left. Not-joined records are excluded.</div><div><b style="color:#fff">MoM / QoQ / YoY</b> compare the latest <i>complete</i> month / fiscal quarter (Apr–Mar) / same month last year with its predecessor. Comparisons that reach before exit records begin are marked n/a rather than guessed.</div><div><b style="color:#fff">Annualised</b> = period attrition × 12 ÷ months covered — a run-rate, not a forecast.</div><div><b style="color:#fff">Designations</b> have numeric suffixes and bracketed abbreviations removed (e.g. “Delivery Lead 2” → “Delivery Lead”); the original is kept on each record.</div></div>') +
      panel('c6', 'Designation standardisation', stdRows.filter(function (r) { return r.o !== r.s; }).length + ' variants merged', '<div class="org-tw" style="max-height:320px"><table class="org-t" style="min-width:420px"><thead><tr><th>As entered</th><th>Standardised</th><th class="num">People</th></tr></thead><tbody>' + stdRows.map(function (r) { return '<tr><td>' + esc(r.o) + '</td><td>' + (r.o !== r.s ? '<span style="color:var(--acc2)">' + esc(r.s) + '</span>' : esc(r.s)) + '</td><td class="num">' + r.n + '</td></tr>'; }).join('') + '</tbody></table></div>') +
      panel('c6', 'Level mapping', 'editable', '<div class="org-tw" style="max-height:260px"><table class="org-t" style="min-width:360px"><thead><tr><th>Designation</th><th>Organisational level</th></tr></thead><tbody>' + map + '</tbody></table></div><div style="margin-top:10px;display:flex;gap:10px;align-items:center">' + (canWrite() ? '<button class="org-btn pri" data-act="savelevels">Save level mapping</button><span class="org-note">Applies to every view immediately.</span>' : '<span class="org-note">Read-only for your access level.</span>') + '</div>') +
      panel('c12', 'Data source', 'optional', '<div class="org-note" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap"><span style="flex:1;min-width:260px">People are managed in the <b style="color:#fff">People</b> tab. Only use this to bulk-update from a newer Resource Movement Tracker — existing people are updated, new ones added, nobody is deleted.</span>' + (canWrite() ? '<button class="org-btn" data-act="import">⬆ Bulk update from Excel</button>' : '') + '</div>') +
      (isOwner() ? panel('c12', 'Access & change log', 'who looked, who changed what', aud) : '') + '</div>';
  }
  function loadAudit() { api('/audit?limit=60').then(function (r) { S.audit = r.entries || []; if (S.view === 'data') renderView(); }).catch(function () { S.audit = []; }); }

  /* ───────────── view: access (owner only — who else may open this module) ───────────── */
  var SHARE_LINK = function () { return location.origin + '/#org-details'; };
  function roleSelect(attrs, val) {
    return '<select class="org-select" ' + attrs + '><option value="viewer"' + (val === 'viewer' ? ' selected' : '') + '>Viewer — read only</option><option value="editor"' + (val === 'editor' ? ' selected' : '') + '>Editor — can add &amp; edit people</option></select>';
  }
  function viewAccess() {
    var a = S.access, me = tokEmail();
    var form = '<div style="display:flex;flex-direction:column;gap:12px">' +
      '<div class="org-note">Only people you add here can open Organization Details. They must sign in with their <b style="color:#fff">@bluecopa.com</b> Google account, and they can never give access to anyone else — only you can.</div>' +
      '<div class="org-fld"><label for="accEmail">Email address</label><input id="accEmail" type="email" placeholder="name@bluecopa.com" autocomplete="off" spellcheck="false"></div>' +
      '<div class="org-fld"><label for="accRole">Access level</label>' + roleSelect('id="accRole"', 'viewer') + '<span class="hint"><b>Viewer</b> sees every dashboard and employee record but cannot change or export anything. <b>Editor</b> can also add people, record exits, import and export.</span></div>' +
      '<div><button class="org-btn pri" data-act="accadd">Give access</button></div><div class="org-err" id="accErr"></div>' +
      '<div class="org-note" style="border-top:1px solid var(--line);padding-top:12px">After adding someone, send them this link. It opens the module only for people on this list — anyone else sees “restricted”.<div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap"><code class="org-mono" style="background:var(--panel2);border:1px solid var(--line2);border-radius:8px;padding:6px 9px;color:var(--acc2);word-break:break-all">' + esc(SHARE_LINK()) + '</code><button class="org-btn" data-act="acccopy">Copy link</button></div></div>' +
      '</div>';
    var owners = (a ? a.owners : [me]).map(function (e) { return '<tr><td>' + esc(e) + (e === me ? ' <span class="org-note">(you)</span>' : '') + '</td><td><span class="org-pill Active">Owner</span></td><td class="org-note">Full access · the only role that can manage this list</td><td></td></tr>'; }).join('');
    var members = !a ? '<tr><td colspan="4" class="org-note" style="padding:18px">Loading…</td></tr>'
      : a.members.length ? a.members.slice().sort(function (x, y) { return x.email.localeCompare(y.email); }).map(function (m) {
          return '<tr><td>' + esc(m.email) + '</td><td>' + roleSelect('data-accrole="' + esc(m.email) + '"', m.role) + '</td><td class="org-note">Added by ' + esc(m.addedBy || '—') + ' · ' + esc(fdate((m.addedAt || '').slice(0, 10))) + '</td><td style="text-align:right"><button class="org-btn dng" data-act="accrm" data-e="' + esc(m.email) + '">Remove</button></td></tr>';
        }).join('')
      : '<tr><td colspan="4" class="org-note" style="padding:18px">Nobody else has access yet.</td></tr>';
    var list = '<div class="org-tw" style="max-height:calc(100vh - 300px)"><table class="org-t" style="min-width:640px"><thead><tr><th>Person</th><th>Access level</th><th>Details</th><th></th></tr></thead><tbody>' + owners + members + '</tbody></table></div>' +
      '<div class="org-note" style="margin-top:10px">Removing someone or changing their level applies on their very next action. Every change here is recorded in the change log under Data &amp; Methodology.</div>';
    return '<div class="org-grid">' + panel('c5', 'Give access', 'owner only', form) + panel('c7', 'Who can open this', a ? (1 + a.members.length) + ' people' : '', list) + '</div>';
  }
  function loadAccess() {
    api('/access').then(function (r) { S.access = r; if (S.view === 'access') renderView(); })
      .catch(function (e) { toast((e && e.message) || 'Could not load the access list'); });
  }
  function refreshAccess() { S.access = null; S.audit = null; loadAccess(); }
  function addAccess() {
    var em = $('#accEmail'), err = $('#accErr'); if (!em) return;
    var email = em.value.trim().toLowerCase(), role = $('#accRole').value;
    err.textContent = '';
    if (!email) { err.textContent = 'Enter an email address.'; em.focus(); return; }
    api('/access', { method: 'POST', body: { email: email, role: role } })
      .then(function () { toast('Access given to ' + email); refreshAccess(); })
      .catch(function (e) { err.textContent = (e && e.message) || 'Could not add this person.'; });
  }
  function setAccessRole(email, role) {
    api('/access/' + encodeURIComponent(email), { method: 'PATCH', body: { role: role } })
      .then(function () { toast(email + ' is now ' + (role === 'editor' ? 'an editor' : 'a viewer')); refreshAccess(); })
      .catch(function (e) { toast((e && e.message) || 'Could not change access'); refreshAccess(); });
  }
  function removeAccess(btn) {
    // two-click confirm (no native dialog): first click arms the button, second click removes
    if (!btn.dataset.armed) {
      btn.dataset.armed = '1'; btn.textContent = 'Click again to remove';
      clearTimeout(btn._t); btn._t = setTimeout(function () { delete btn.dataset.armed; btn.textContent = 'Remove'; }, 4000); return;
    }
    var email = btn.dataset.e; btn.disabled = true;
    api('/access/' + encodeURIComponent(email), { method: 'DELETE' })
      .then(function () { toast('Access removed for ' + email); refreshAccess(); })
      .catch(function (e) { toast((e && e.message) || 'Could not remove'); refreshAccess(); });
  }
  function copyLink() {
    var l = SHARE_LINK();
    (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(l) : Promise.reject()).then(function () { toast('Link copied'); }, function () { toast(l); });
  }

  /* ───────────── drawer: detail / add / edit / exit ───────────── */
  function layer(on) { $('#orgScrim').classList.toggle('on', on); }
  function closeLayers() { var d = $('#orgDrawer'), m = $('#orgModal'); if (d) d.classList.remove('on'); if (m) m.classList.remove('on'); layer(false); }
  function openDrawer(html) { var d = $('#orgDrawer'); d.innerHTML = html; d.classList.add('on'); layer(true); }
  function person(id) { return S.people.filter(function (p) { return p.id === id; })[0]; }
  function rawPerson(id) { return S.raw.filter(function (p) { return p.id === id; })[0]; }
  function drawerHead(t, sub) { return '<div class="org-dh"><h3>' + t + '</h3>' + (sub || '') + '<button class="org-btn" data-act="closeLayers" aria-label="Close">✕</button></div>'; }
  function showPerson(id) {
    var p = person(id); if (!p) return; var st = E.statusOf(p, S.asOf), t = E.tenureMonths(p, S.asOf);
    var X = esc, kv = [['Employee ID', X(p.empId || '—')], ['Email', X(p.email || '—')], ['Designation', X(p.designation) + (p.roleOriginal && p.roleOriginal !== p.designation ? ' <span class="org-note">(entered as “' + X(p.roleOriginal) + '”)</span>' : '')], ['Level', X(p.level)], ['Team / POD', X(p.team)], ['Customer', X(p.customer) + (p.project ? ' · ' + X(p.project) : '')], ['Reports to', X(p.manager)], ['OTC manager', X(p.otc)], ['Location', X(p.location)], ['Skillset', X(p.skillset || '—')], ['Experience', p.totalExp == null ? '—' : X(p.totalExp + ' yrs' + (p.seniority ? ' · ' + p.seniority : ''))], ['Joined', X(fdate(p.doj))], ['Tenure', t == null ? '—' : X((t / 12).toFixed(1) + ' years (' + Math.round(t) + ' mo)')]];
    if (p.exitDate) kv = kv.concat([['Exit date', X(fdate(p.exitDate))], ['Official LWD', X(fdate(p.effectiveLwd))], ['Exit type', X(p.exitType || '—')], ['Reason', X(p.exitReason || '—')], ['Last designation', X(p.lastDesignation || p.designation)], ['Last team', X(p.lastTeam || p.team)]]);
    if (p.comments) kv.push(['Comments', X(p.comments)]);
    openDrawer(drawerHead(esc(p.name), statusPill(st)) + '<div class="org-db"><dl class="org-kv">' + kv.map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + x[1] + '</dd>'; }).join('') + '</dl></div>' + (canWrite() ? '<div class="org-df"><button class="org-btn" data-act="edit" data-id="' + esc(id) + '">Edit details</button>' + (p.exitDate ? '<button class="org-btn" data-act="reinstate" data-id="' + esc(id) + '">Undo exit</button>' : '<button class="org-btn dng" data-act="exitnew" data-id="' + esc(id) + '">Record exit</button>') + '</div>' : ''));
  }
  function dl(id, vals) { return '<datalist id="' + id + '">' + vals.map(function (v) { return '<option value="' + esc(v) + '">'; }).join('') + '</datalist>'; }
  function uniq(dim, raw) { var seen = {}; return S.raw.map(function (r) { return r[raw]; }).filter(function (v) { return v && !seen[v] && (seen[v] = 1); }).sort(); }
  function fld(id, label, val, o) { o = o || {}; return '<div class="org-fld"><label for="' + id + '">' + label + (o.req ? ' *' : '') + '</label>' + (o.sel ? '<select id="' + id + '">' + o.sel.map(function (s) { return '<option' + (s === val ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>' : o.area ? '<textarea id="' + id + '" rows="3">' + esc(val || '') + '</textarea>' : '<input id="' + id + '" type="' + (o.type || 'text') + '" value="' + esc(val == null ? '' : val) + '"' + (o.list ? ' list="' + o.list + '"' : '') + (o.step ? ' step="' + o.step + '"' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + '>') + (o.hint ? '<div class="hint" id="' + id + 'Hint">' + o.hint + '</div>' : '') + '</div>'; }
  function showForm(id) {
    var r = id ? rawPerson(id) : {}, edit = !!id;
    openDrawer(drawerHead(edit ? 'Edit ' + esc(r.name) : 'Add employee') + '<div class="org-db" id="orgForm">' +
      fld('fName', 'Full name', r.name, { req: 1 }) + '<div class="org-row2">' + fld('fEmp', 'Employee ID', r.empId) + fld('fEmail', 'Email', r.email, { type: 'email' }) + '</div>' +
      fld('fRole', 'Designation', r.roleOriginal, { req: 1, list: 'dlRole', hint: r.roleOriginal ? 'Standardised: <b>' + esc(E.standardizeDesignation(r.roleOriginal)) + '</b>' : 'Numbers are dropped automatically — “Delivery Manager 2” becomes “Delivery Manager”.' }) +
      '<div class="org-row2">' + fld('fPod', 'Team / POD', r.pod, { list: 'dlPod' }) + fld('fLoc', 'Location', r.location, { list: 'dlLoc' }) + '</div>' +
      '<div class="org-row2">' + fld('fCust', 'Customer', r.customer, { list: 'dlCust' }) + fld('fProj', 'Project', r.project) + '</div>' +
      '<div class="org-row2">' + fld('fMgr', 'Reporting manager', r.reportingManager, { list: 'dlMgr' }) + fld('fOtc', 'OTC manager', r.otcManager, { list: 'dlMgr' }) + '</div>' +
      '<div class="org-row2">' + fld('fDoj', 'Date of joining', r.doj, { type: 'date', req: 1 }) + fld('fExp', 'Total experience (years)', r.totalExp, { type: 'number', step: '0.1' }) + '</div>' +
      '<div class="org-row2">' + fld('fSen', 'Seniority', r.seniority || '', { sel: ['', 'Senior', 'Junior'] }) + fld('fSkill', 'Skillset', r.skillset) + '</div>' +
      fld('fCom', 'Comments', r.comments, { area: 1 }) + dl('dlRole', uniq('designation', 'roleOriginal')) + dl('dlPod', uniq('team', 'pod')) + dl('dlLoc', uniq('location', 'location')) + dl('dlCust', uniq('customer', 'customer')) + dl('dlMgr', [].concat(uniq('m', 'reportingManager'), uniq('o', 'otcManager')).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort()) +
      '<div class="org-err" id="orgFormErr"></div></div><div class="org-df"><button class="org-btn" data-act="closeLayers">Cancel</button><button class="org-btn pri" data-act="saveperson" data-id="' + esc(id || '') + '">' + (edit ? 'Save changes' : 'Add employee') + '</button></div>');
  }
  function val(id) { var e = $('#' + id); return e ? e.value.trim() : ''; }
  function savePerson(id) {
    var body = { name: val('fName'), empId: val('fEmp'), email: val('fEmail'), roleOriginal: val('fRole'), pod: val('fPod'), location: val('fLoc'), customer: val('fCust'), project: val('fProj'), reportingManager: val('fMgr'), otcManager: val('fOtc'), doj: val('fDoj'), totalExp: val('fExp'), seniority: val('fSen'), skillset: val('fSkill'), comments: val('fCom') };
    var err = $('#orgFormErr'); if (!body.name) { err.textContent = 'Full name is required.'; return; } if (!body.roleOriginal) { err.textContent = 'Designation is required.'; return; } if (!body.doj) { err.textContent = 'Date of joining is required.'; return; }
    err.textContent = '';
    api(id ? '/people/' + encodeURIComponent(id) : '/people', { method: id ? 'PATCH' : 'POST', body: body }).then(function () { closeLayers(); toast(id ? 'Changes saved' : 'Employee added'); return reload(); }).catch(function (e) { err.textContent = e.message || 'Could not save.'; });
  }
  function showExit(id) {
    var asOf = S.asOf, cands = S.people.filter(function (p) { return !p.exitDate && !p.notJoined; }).sort(function (a, b) { return a.name.localeCompare(b.name); }), p = id ? person(id) : null;
    var reasons = uniq('r', 'exitReason');
    openDrawer(drawerHead('Record an exit') + '<div class="org-db" id="orgForm"><div class="org-note">The person stays in the register as <b>exited</b> — nothing is deleted, and every dashboard updates immediately.</div>' +
      '<div class="org-fld"><label for="xWho">Employee *</label><select id="xWho">' + (p ? '' : '<option value="">Choose…</option>') + cands.map(function (c) { return '<option value="' + esc(c.id) + '"' + (p && p.id === c.id ? ' selected' : '') + '>' + esc(c.name) + (c.empId ? ' · ' + esc(c.empId) : '') + ' — ' + esc(c.designation) + '</option>'; }).join('') + '</select></div>' +
      '<div class="org-row2">' + fld('xDate', 'Date of exit (last day)', asOf, { type: 'date', req: 1 }) + fld('xType', 'Exit type', 'Resignation', { sel: ['Resignation', 'Internal Movement', 'Termination', 'Contract End', 'Other'] }) + '</div>' +
      fld('xReason', 'Reason for leaving', '', { list: 'dlReason' }) + '<div class="org-row2">' + fld('xRes', 'Resignation date', '', { type: 'date' }) + fld('xLwd', 'Official last working day', '', { type: 'date' }) + '</div>' +
      '<div class="org-row2">' + fld('xDes', 'Last designation', p ? p.designation : '') + fld('xTeam', 'Last team / POD', p ? p.team : '') + '</div>' + fld('xCom', 'Notes', p ? p.comments : '', { area: 1 }) + dl('dlReason', reasons) + '<div class="org-err" id="orgFormErr"></div></div><div class="org-df"><button class="org-btn" data-act="closeLayers">Cancel</button><button class="org-btn dng" data-act="saveexit">Record exit</button></div>');
  }
  function saveExit() {
    var who = val('xWho'), err = $('#orgFormErr'); if (!who) { err.textContent = 'Choose the employee.'; return; } if (!val('xDate')) { err.textContent = 'Date of exit is required.'; return; }
    var pr = person(who); err.textContent = '';
    api('/people/' + encodeURIComponent(who) + '/exit', { method: 'POST', body: { exitDate: val('xDate'), exitType: val('xType'), exitReason: val('xReason'), resignationDate: val('xRes'), effectiveLwd: val('xLwd'), lastDesignation: val('xDes') || (pr && pr.designation), lastTeam: val('xTeam') || (pr && pr.team), comments: val('xCom') } })
      .then(function () { closeLayers(); toast('Exit recorded — dashboards updated'); return reload(); }).catch(function (e) { err.textContent = e.message || 'Could not save.'; });
  }

  /* ───────────── import / export ───────────── */
  function openModal(html) { var m = $('#orgModal'); m.innerHTML = html; m.classList.add('on'); layer(true); }
  function pickFile() { var i = document.createElement('input'); i.type = 'file'; i.accept = '.xlsx'; i.onchange = function () { if (i.files[0]) i.files[0].arrayBuffer().then(importBuffer); }; i.click(); }
  function importBuffer(buf) {
    openModal('<h3>Reading workbook…</h3><div class="org-loading" style="padding:30px"><div class="org-spin"></div></div>');
    return (window.OrgXlsx ? Promise.resolve() : loadScript('/org-xlsx.js?v=1')).then(function () { return window.OrgXlsx.readResourceRegister(buf); }).then(function (rows) {
      var key = function (r) { return String(r.empId || r.email || r.name || '').toLowerCase(); }, have = {}; S.raw.forEach(function (p) { have[key(p)] = 1; if (p.email) have[p.email] = 1; have[(p.name || '').toLowerCase()] = 1; });
      var isNew = rows.filter(function (r) { return !(have[key(r)] || (r.email && have[String(r.email).toLowerCase()]) || have[String(r.name).toLowerCase()]); }).length, exits = rows.filter(function (r) { return r.exitDate; }).length;
      window.__orgImportRows = rows;
      openModal('<h3>Import from Resource Register</h3><p class="org-note">Found <b style="color:#fff">' + rows.length + '</b> people (' + exits + ' with an exit). <b style="color:#5ee0a0">' + isNew + ' new</b>, ' + (rows.length - isNew) + ' already on file and will be updated with any changed values. Nobody is deleted, and blank cells never overwrite existing values.</p><div class="org-err" id="orgImpErr"></div><div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px"><button class="org-btn" data-act="closeLayers">Cancel</button><button class="org-btn pri" data-act="doimport">Import ' + rows.length + ' people</button></div>');
    }).catch(function (e) { openModal('<h3>Could not read the file</h3><p class="org-note">' + esc(e.message || e) + '</p><div style="text-align:right"><button class="org-btn" data-act="closeLayers">Close</button></div>'); });
  }
  function doImport() {
    var rows = window.__orgImportRows || []; var err = $('#orgImpErr'); err.textContent = '';
    api('/import', { method: 'POST', body: { rows: rows } }).then(function (r) {
      window.__orgImportRows = null;
      openModal('<h3>Import complete</h3><p class="org-note"><b style="color:#5ee0a0">' + r.inserted + ' added</b> · ' + r.updated + ' updated · ' + r.unchanged + ' unchanged' + (r.problems && r.problems.length ? ' · <b style="color:#ff9aa8">' + r.problems.length + ' skipped</b>' : '') + '</p>' + (r.problems && r.problems.length ? '<div class="org-cloud" style="padding:0">' + r.problems.map(function (p) { return '<span>Row ' + p.row + ' ' + esc(p.name) + ': ' + esc(p.error) + '</span>'; }).join('') + '</div>' : '') + '<div style="text-align:right;margin-top:14px"><button class="org-btn pri" data-act="closeLayers">Done</button></div>');
      return reload();
    }).catch(function (e) { err.textContent = e.message || 'Import failed.'; });
  }
  function exportCSV() {
    var rows = D ? D.f : S.people, head = ['Name', 'Employee ID', 'Email', 'Designation', 'Designation (as entered)', 'Level', 'Team', 'Customer', 'Project', 'Reporting Manager', 'OTC Manager', 'Location', 'Date of Joining', 'Status', 'Exit Date', 'Exit Type', 'Exit Reason', 'Tenure (months)'];
    var q = function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var lines = [head.map(q).join(',')].concat(rows.map(function (p) { var t = E.tenureMonths(p, S.asOf); return [p.name, p.empId, p.email, p.designation, p.roleOriginal, p.level, p.team, p.customer, p.project, p.manager, p.otc, p.location, p.doj, E.statusOf(p, S.asOf), p.exitDate, p.exitType, p.exitReason, t == null ? '' : t.toFixed(1)].map(q).join(','); }));
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' })); a.download = 'organization-' + S.asOf + '.csv'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast('Exported ' + rows.length + ' people');
  }
  function saveLevels() {
    var lm = {}; root.querySelectorAll('[data-lm]').forEach(function (s) { if (+s.value) lm[s.dataset.lm] = +s.value; });
    api('/settings', { method: 'PUT', body: { levelMap: lm } }).then(function () { toast('Level mapping saved'); return reload(); }).catch(function (e) { toast(e.message || 'Could not save'); });
  }

  /* ───────────── events ───────────── */
  function setFilter(dim, v, on) { var a = S.f[dim], i = a.indexOf(v); if (on && i < 0) a.push(v); if (!on && i >= 0) a.splice(i, 1); S.page = 0; renderView(); }
  function onClick(e) {
    var t = e.target.closest('[data-act]'); if (!t) return; var a = t.dataset.act;
    switch (a) {
      case 'back': window.dwCloseOrg(); break;
      case 'retry': start(); break;
      case 'lock': lockNow(); toast('Locked'); break;
      case 'tab': S.view = (t.dataset.v === 'access' && !isOwner()) ? 'overview' : t.dataset.v; S.anim = true; renderView(); var mn = $('#orgMain'); if (mn) mn.scrollTop = 0; break;
      case 'ms': { var m = t.closest('.org-ms'), o = m.classList.contains('open'); root.querySelectorAll('.org-ms.open').forEach(function (x) { x.classList.remove('open'); }); if (!o) m.classList.add('open'); break; }
      case 'msclose': t.closest('.org-ms').classList.remove('open'); break;
      case 'msclear': { var mm = t.closest('.org-ms'); S.f[mm.dataset.dim] = []; mm.querySelectorAll('input[type=checkbox]').forEach(function (c) { c.checked = false; }); renderView(); break; }
      case 'dateclear': S.f.dojFrom = S.f.dojTo = S.f.exitFrom = S.f.exitTo = ''; ['orgDojFrom', 'orgDojTo', 'orgExitFrom', 'orgExitTo'].forEach(function (i) { $('#' + i).value = ''; }); renderView(); break;
      case 'reset': S.f = fresh().f; S.q = ''; renderAll(); break;
      case 'moves': S.moves = !S.moves; t.classList.toggle('on', S.moves); renderView(); break;
      case 'hot': S.hot = t.dataset.d; renderView(); break;
      case 'line': S.treeLine = t.dataset.l; S.open = {}; renderView(); break;
      case 'node': { var nid = t.dataset.id, nd = findNode(nid), cur = S.open[nid] != null ? S.open[nid] : (nd ? nd.__d < 2 : false); S.open[nid] = !cur; renderView(); break; }
      case 'expand': markAll(true); renderView(); break;
      case 'collapse': markAll(false); renderView(); break;
      case 'sort': S.sort = { k: t.dataset.k, d: S.sort.k === t.dataset.k ? -S.sort.d : 1 }; renderView(); break;
      case 'pg': S.page = Math.max(0, S.page + +t.dataset.d); renderView(); break;
      case 'open': showPerson(t.dataset.id); break;
      case 'add': showForm(null); break;
      case 'edit': showForm(t.dataset.id); break;
      case 'saveperson': savePerson(t.dataset.id || null); break;
      case 'exitnew': showExit(t.dataset.id || null); break;
      case 'saveexit': saveExit(); break;
      case 'reinstate': if (confirm('Undo this exit and return the person to the active roll?')) api('/people/' + encodeURIComponent(t.dataset.id) + '/reinstate', { method: 'POST' }).then(function () { closeLayers(); toast('Exit undone'); return reload(); }).catch(function (x) { toast(x.message); }); break;
      case 'import': pickFile(); break;
      case 'doimport': doImport(); break;
      case 'export': exportCSV(); break;
      case 'savelevels': saveLevels(); break;
      case 'accadd': addAccess(); break;
      case 'accrm': removeAccess(t); break;
      case 'acccopy': copyLink(); break;
      case 'closeLayers': closeLayers(); break;
    }
  }
  function walk(nodes, fn, d) { nodes.forEach(function (n) { fn(n, d); walk(n.children, fn, d + 1); }); }
  function currentTree() { var asOf = S.asOf; return E.buildTree(D.f.filter(function (p) { return E.onRollAt(p, asOf) || E.statusOf(p, asOf) === 'Serving Notice'; }), S.people, S.treeLine, asOf); }
  function findNode(id) { var hit = null; walk(currentTree(), function (n, d) { if (n.id === id) { n.__d = d; hit = n; } }, 0); return hit; }
  function markAll(open) { walk(currentTree(), function (n) { S.open[n.id] = open; }, 0); }
  function onChange(e) {
    var t = e.target;
    if (t.matches('.org-opt input')) { setFilter(t.closest('.org-ms').dataset.dim, t.value, t.checked); return; }
    if (t.id === 'orgPreset') { S.preset = t.value; $('#orgCustom').style.display = t.value === 'custom' ? 'inline-flex' : 'none'; if (t.value === 'custom' && !S.cFrom) { var w = E.windowFor('tracked', S.asOf, S.people); S.cFrom = w.from; S.cTo = w.to; $('#orgCFrom').value = S.cFrom; $('#orgCTo').value = S.cTo; } S.anim = true; renderView(); return; }
    if (t.id === 'orgCFrom') { S.cFrom = t.value; renderView(); return; } if (t.id === 'orgCTo') { S.cTo = t.value; renderView(); return; }
    if (t.id === 'orgAsOf') { if (t.value) { S.asOf = t.value; renderAll(); } return; }
    var map = { orgDojFrom: 'dojFrom', orgDojTo: 'dojTo', orgExitFrom: 'exitFrom', orgExitTo: 'exitTo' }; if (map[t.id]) { S.f[map[t.id]] = t.value; S.page = 0; renderView(); return; }
    if (t.id === 'orgMxRow') { S.mxRow = t.value; renderView(); return; } if (t.id === 'orgMxCol') { S.mxCol = t.value; renderView(); return; }
    if (t.matches('[data-accrole]')) { setAccessRole(t.dataset.accrole, t.value); return; }
    if (t.id === 'xWho') { var xp = person(t.value); if (xp) { $('#xDes').value = xp.designation; $('#xTeam').value = xp.team; $('#xCom').value = xp.comments || ''; } return; }
    if (t.id === 'fRole') { var h = $('#fRoleHint'); if (h) h.innerHTML = t.value ? 'Standardised: <b>' + esc(E.standardizeDesignation(t.value)) + '</b>' : ''; }
  }
  function onInput(e) {
    var t = e.target;
    if (t.matches('[data-act="optsearch"]')) { var q = t.value.toLowerCase(); t.parentNode.querySelectorAll('.org-opt').forEach(function (o) { o.style.display = o.textContent.toLowerCase().indexOf(q) >= 0 ? '' : 'none'; }); return; }
    if (t.id === 'orgQ') { S.q = t.value; S.page = 0; clearTimeout(onInput._t); onInput._t = setTimeout(function () { renderView(); var q = $('#orgQ'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }, 160); }
    if (t.id === 'fRole') { var h = $('#fRoleHint'); if (h) h.innerHTML = t.value ? 'Standardised: <b>' + esc(E.standardizeDesignation(t.value)) + '</b>' : ''; }
  }

  window.OrgUI = { importBuffer: function (b) { return importBuffer(b).then(function () { return doImport(); }); } };   // used by automated checks
})();
