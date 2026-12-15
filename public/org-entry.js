/* Organization Details — tiny entry stub. Shows the (owner-only) entry points and loads the real module on first click,
   so nobody else downloads the module. Visibility here is cosmetic: the server verifies the owner's Google token on every request. */
(function () {
  'use strict';
  var OWNER_HINT = ['azhar.m@bluecopa.com'], loading = null;
  function isOwnerHint() { try { var u = JSON.parse(localStorage.getItem('kb_user') || 'null'); return !!(u && u.email && OWNER_HINT.indexOf(u.email.toLowerCase()) >= 0); } catch (e) { return false; } }
  function refresh() { var show = isOwnerHint(); document.querySelectorAll('.org-entry').forEach(function (el) { el.style.display = show ? '' : 'none'; }); }
  window.orgRefreshEntry = refresh;
  function hook() {
    if (typeof window.renderUserInfo === 'function' && !window.renderUserInfo._org) {
      var o = window.renderUserInfo; window.renderUserInfo = function () { var r = o.apply(this, arguments); refresh(); return r; }; window.renderUserInfo._org = true;
    }
    refresh();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hook); else hook();
  setTimeout(hook, 800); setTimeout(hook, 2500);

  function open() {
    if (!loading) loading = new Promise(function (res, rej) {
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/org.css?v=1'; document.head.appendChild(l);
      var s = document.createElement('script'); s.src = '/org.js?v=1'; s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
    loading.then(function () { if (window.dwOpenOrg !== open) window.dwOpenOrg(); }).catch(function () { loading = null; });
  }
  window.dwOpenOrg = open;
})();
