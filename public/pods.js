/* Delivery Pods — shows the Bluecopa Pods tool (MIS, O2C, Data, R2R) inside Delivery Wiki.
   The Pods tool stays its own app (same data, roles and settings); this section just frames it.

   EMBED_URL must be an address on the same site as the wiki (e.g. https://pods.bluecopa.com) because the Pods
   login cookie is SameSite=Lax and Google sign-in cannot run inside a frame. While EMBED_URL is empty, the section
   simply opens the live tool in a new tab. */
(function () {
  'use strict';
  var EMBED_URL = '';                                          // set to the Pods subdomain once DNS is live
  var LIVE_URL = 'https://bluecopa-delivery-pods.vercel.app';  // current address (new-tab fallback)

  var root, frame, loadTimer, isOpen = false;

  var css = '' +
    '.pd-ov{position:fixed;inset:0;z-index:220;background:#08080d;display:flex;flex-direction:column;font-family:"DM Sans",sans-serif;color:#e8e8f0}' +
    '.pd-ov.pd-hidden{display:none}' +
    '.pd-bar{flex:none;display:flex;align-items:center;gap:14px;height:52px;padding:0 18px;background:rgba(10,10,16,.96);border-bottom:1px solid rgba(255,255,255,.08)}' +
    '.pd-btn{background:transparent;border:1px solid rgba(255,255,255,.14);color:rgba(255,255,255,.65);border-radius:8px;padding:7px 14px;font:500 12.5px "DM Sans",sans-serif;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px;transition:border-color .2s,color .2s}' +
    '.pd-btn:hover{border-color:#818cf8;color:#c7cbff}' +
    '.pd-title{display:flex;align-items:center;gap:10px;font:600 15px "Playfair Display",serif;color:#fff}' +
    '.pd-title i{width:8px;height:8px;border-radius:50%;background:#7ae8b4;box-shadow:0 0 10px rgba(122,232,180,.7)}' +
    '.pd-title small{font:500 10.5px "DM Mono",monospace;letter-spacing:.16em;text-transform:uppercase;color:rgba(255,255,255,.4)}' +
    '.pd-sp{flex:1}' +
    '.pd-stage{position:relative;flex:1;min-height:0;background:#0b0b11}' +
    '.pd-frame{position:absolute;inset:0;width:100%;height:100%;border:0;background:#0b0b11}' +
    '.pd-load{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;pointer-events:none;transition:opacity .4s}' +
    '.pd-load.pd-done{opacity:0}' +
    '.pd-spin{width:34px;height:34px;border-radius:50%;border:2px solid rgba(129,140,248,.2);border-top-color:#818cf8;animation:pdSpin .9s linear infinite}' +
    '.pd-hint{max-width:420px;text-align:center;font:400 13px/1.6 "DM Sans",sans-serif;color:rgba(255,255,255,.55);opacity:0;transition:opacity .5s}' +
    '.pd-hint.pd-show{opacity:1}' +
    '.pd-hint a{color:#a5b4fc;pointer-events:auto}' +
    '@keyframes pdSpin{to{transform:rotate(360deg)}}' +
    '@media (max-width:640px){.pd-title small,.pd-reload{display:none}}' +
    '@media (prefers-reduced-motion:reduce){.pd-spin{animation:none}}';

  function build() {
    if (root) return;
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    root = document.getElementById('dwPodsOverlay');
    if (!root) return;
    root.className = 'pd-ov pd-hidden';
    root.innerHTML =
      '<div class="pd-bar">' +
        '<button class="pd-btn" type="button" onclick="dwClosePods()">← Back to Home</button>' +
        '<div class="pd-title"><i></i>Delivery Pods <small>MIS · O2C · Data · R2R</small></div>' +
        '<div class="pd-sp"></div>' +
        '<button class="pd-btn pd-reload" type="button" onclick="dwReloadPods()">↻ Reload</button>' +
        '<a class="pd-btn" id="pdNewTab" target="_blank" rel="noopener" href="' + LIVE_URL + '">Open in new tab ↗</a>' +
      '</div>' +
      '<div class="pd-stage" id="pdStage">' +
        '<div class="pd-load" id="pdLoad"><div class="pd-spin"></div>' +
          '<div class="pd-hint" id="pdHint">Taking a while? If you are asked to sign in, <a href="' + EMBED_URL + '" target="_blank" rel="noopener">open Pods in a new tab</a>, sign in once with your Bluecopa Google account, then press Reload.</div>' +
        '</div>' +
      '</div>';
  }

  function mountFrame() {
    var stage = document.getElementById('pdStage'), load = document.getElementById('pdLoad'), hint = document.getElementById('pdHint');
    if (frame) frame.remove();
    load.classList.remove('pd-done'); hint.classList.remove('pd-show');
    frame = document.createElement('iframe');
    frame.className = 'pd-frame';
    frame.title = 'Delivery Pods';
    frame.setAttribute('allow', 'clipboard-write');
    frame.onload = function () { clearTimeout(loadTimer); load.classList.add('pd-done'); };
    frame.src = EMBED_URL;
    stage.insertBefore(frame, load);
    clearTimeout(loadTimer);
    loadTimer = setTimeout(function () { hint.classList.add('pd-show'); }, 7000);
    var nt = document.getElementById('pdNewTab'); if (nt) nt.href = EMBED_URL;
  }

  window.dwOpenPods = function () {
    if (!EMBED_URL) { window.open(LIVE_URL, '_blank', 'noopener'); return; }
    build(); if (!root) return;
    root.classList.remove('pd-hidden'); isOpen = true;
    if (!frame) mountFrame();
    try { if (typeof dwStopLoop === 'function') dwStopLoop(); } catch (e) {}
    history.pushState({ screen: 'comingsoon', name: 'Pods' }, '');
  };
  window.dwReloadPods = function () { if (isOpen) mountFrame(); };
  window.dwClosePods = function () { if (isOpen) history.back(); };

  function hide() {
    if (!root || !isOpen) return;
    isOpen = false; root.classList.add('pd-hidden');
    try {
      var l = document.getElementById('dwLanding');
      if (l && !l.classList.contains('dw-hidden') && typeof dwStartLoop === 'function') dwStartLoop();
    } catch (e) {}
  }
  window.addEventListener('popstate', hide);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && isOpen) window.dwClosePods(); });
})();
