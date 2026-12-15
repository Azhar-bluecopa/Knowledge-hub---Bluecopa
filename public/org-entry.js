/* Organization Details — tiny entry stub. Shows the entry points only to the owner, and to people the owner has shared it with
   (once their account has been let in on this browser), and loads the real module on first click, so nobody else downloads it.
   Visibility here is cosmetic: the server verifies a Google token and the owner's access list on every single request.
   The owner's share link (#org-details) opens it directly; anyone not on the list just sees "restricted". */
(function () {
  'use strict';
  var OWNER_HINT = ['azhar.m@bluecopa.com'], loading = null;
  function me() { try { var u = JSON.parse(localStorage.getItem('kb_user') || 'null'); return u && u.email ? u.email.toLowerCase() : ''; } catch (e) { return ''; } }
  function isOwnerHint() { var e = me(); return !!e && (OWNER_HINT.indexOf(e) >= 0 || localStorage.getItem('kb_org_ok') === e); }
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

  // Share link: https://…/#org-details opens the module once the person is signed in to the wiki.
  (function () {
    if (location.hash !== '#org-details') return;
    var tries = 0, t = setInterval(function () {
      tries++;
      if (me()) { clearInterval(t); try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) {} window.dwOpenOrg(); }
      else if (tries > 40) clearInterval(t);   // ~20 s: give up quietly if they never sign in
    }, 500);
  })();

  function open() {
    if (!loading) loading = new Promise(function (res, rej) {
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/org.css?v=3'; document.head.appendChild(l);
      var s = document.createElement('script'); s.src = '/org.js?v=3'; s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
    loading.then(function () { if (window.dwOpenOrg !== open) window.dwOpenOrg(); }).catch(function () { loading = null; });
  }
  window.dwOpenOrg = open;
})();
