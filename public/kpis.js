/* Delivery KPI Framework page — Bluecopa Delivery Wikipedia
   Content source: Delivery_KPI_Framework deck. Weightages are intentionally NOT shown anywhere. */
(function () {
  'use strict';

  var PILLARS = [
    {
      n: '01', title: 'Project Delivery & Client Success', short: 'Delivery & Client', clr: '249,167,79',
      focus: ['On-time delivery', 'First-time-right quality', 'Client satisfaction', 'Role accountability'],
      extra: '',
      measured: ['Milestone adherence in Rocketlane', 'Rework / defect rate', 'CSAT vs. target', 'Commitments met'],
      icon: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>'
    },
    {
      n: '02', title: 'Skill Matrix & Capability Growth', short: 'Skill & Growth', clr: '122,158,232',
      focus: ['Progression on pod / role skill matrix', 'Certifications & applied learning'],
      extra: '',
      measured: ['Level movement vs. agreed development plan, validated by lead'],
      icon: '<path d="M3 20h4v-4h4v-4h4V8h5"/><path d="M17 4.5l3.5 3.5L17 11.5"/>'
    },
    {
      n: '03', title: 'Manager Rating', short: 'Manager Rating', clr: '232,122,158',
      focus: ['Ownership mindset', 'Collaboration', 'Proactiveness', 'Problem-solving', 'Communication'],
      extra: '',
      measured: ['Qualitative assessment of behaviours by the reporting manager'],
      icon: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20.5c0-3.6 3-6.2 7-6.2s7 2.6 7 6.2"/><path d="M17.8 3.2l.7 1.4 1.5.2-1.1 1.1.3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1.1 1.5-.2z"/>'
    },
    {
      n: '04', title: 'Initiatives & Organizational Contribution', short: 'Contribution', clr: '232,201,122',
      focus: ['1–2 reusable tools / automations per quarter', '2–3 peer-reviewed runbooks per quarter'],
      extra: 'Plus: Delivery Wiki, product feedback, internal training, strategic initiatives',
      measured: ['Assets deployed & adopted', 'Content published', 'Contribution log'],
      icon: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>'
    },
    {
      n: '05', title: 'Operational Hygiene', short: 'Hygiene', clr: '122,232,180',
      focus: ['Trainings on time', 'Rocketlane actioned regularly', 'Documentation & process compliance'],
      extra: '',
      measured: ['Training completion', 'Overdue tasks', 'Compliance spot-checks'],
      icon: '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'
    }
  ];

  var root, scroller, built = false, isOpen = false, activeIdx = -1, tourTimer = null, orbitVisible = false, hovering = false;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function ico(p, cls) {
    return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
  }

  /* ---------- orbit diagram ---------- */
  function orbitSvg() {
    var cx = 380, cy = 310, R = 195, i, a, x, y, out = '';
    out += '<svg class="kp-orbit-svg" viewBox="0 0 760 620" role="img" aria-label="The five pillars of your Delivery KPIs arranged around you">';
    out += '<defs><radialGradient id="kpCore" cx="50%" cy="45%" r="60%"><stop offset="0" stop-color="#f9a74f" stop-opacity=".55"/><stop offset=".6" stop-color="#e8c97a" stop-opacity=".14"/><stop offset="1" stop-color="#e8c97a" stop-opacity=".04"/></radialGradient></defs>';
    out += '<circle class="kp-ring-out" cx="' + cx + '" cy="' + cy + '" r="268" />';
    out += '<circle class="kp-ring-mid" cx="' + cx + '" cy="' + cy + '" r="' + R + '" />';
    out += '<circle class="kp-ring-in" cx="' + cx + '" cy="' + cy + '" r="122" />';
    // spokes
    for (i = 0; i < 5; i++) {
      a = (-90 + 72 * i) * Math.PI / 180; x = cx + R * Math.cos(a); y = cy + R * Math.sin(a);
      out += '<line class="kp-spoke" data-i="' + i + '" x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" style="--c:' + PILLARS[i].clr + '"/>';
    }
    // orbiting satellites
    out += '<g class="kp-sat">';
    for (i = 0; i < 3; i++) {
      a = (i * 120) * Math.PI / 180;
      out += '<circle cx="' + (cx + R * Math.cos(a)).toFixed(1) + '" cy="' + (cy + R * Math.sin(a)).toFixed(1) + '" r="3.2"/>';
    }
    out += '</g>';
    // core
    out += '<circle class="kp-core-pulse" cx="' + cx + '" cy="' + cy + '" r="80"/>';
    out += '<circle class="kp-core-pulse p2" cx="' + cx + '" cy="' + cy + '" r="80"/>';
    out += '<circle class="kp-core" cx="' + cx + '" cy="' + cy + '" r="80"/>';
    out += '<text class="kp-core-t1" x="' + cx + '" y="' + (cy - 4) + '" text-anchor="middle">YOU</text>';
    out += '<text class="kp-core-t2" x="' + cx + '" y="' + (cy + 17) + '" text-anchor="middle">YOUR KPIs</text>';
    // nodes + labels
    for (i = 0; i < 5; i++) {
      var p = PILLARS[i];
      a = (-90 + 72 * i) * Math.PI / 180; x = cx + R * Math.cos(a); y = cy + R * Math.sin(a);
      var lr = R + 64, lx = cx + lr * Math.cos(a), ly = cy + lr * Math.sin(a);
      var anchor = Math.cos(a) > 0.3 ? 'start' : (Math.cos(a) < -0.3 ? 'end' : 'middle');
      var lyAdj = Math.sin(a) < -0.9 ? -6 : (Math.sin(a) > 0.7 ? 14 : 2);
      out += '<g class="kp-node" data-i="' + i + '" style="--c:' + p.clr + '" tabindex="0" role="button" aria-label="' + esc(p.title) + '">';
      out += '<circle class="kp-node-halo" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="40"/>';
      out += '<circle class="kp-node-disc" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="36"/>';
      out += '<g transform="translate(' + (x - 15).toFixed(1) + ' ' + (y - 15).toFixed(1) + ') scale(1.25)" fill="none" stroke="rgb(' + p.clr + ')" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + p.icon + '</g>';
      out += '<text class="kp-nnum" x="' + lx.toFixed(1) + '" y="' + (ly + lyAdj - 15).toFixed(1) + '" text-anchor="' + anchor + '">' + p.n + '</text>';
      out += '<text class="kp-nlab" x="' + lx.toFixed(1) + '" y="' + (ly + lyAdj).toFixed(1) + '" text-anchor="' + anchor + '">' + esc(p.short) + '</text>';
      out += '</g>';
    }
    out += '</svg>';
    return out;
  }

  /* ---------- cards ---------- */
  function cardHtml(p, i) {
    var h = '<article class="kp-card" data-i="' + i + '" style="--c:' + p.clr + ';--d:' + (i * 90) + 'ms" tabindex="0">';
    h += '<div class="kp-card-glow"></div><div class="kp-card-bignum" aria-hidden="true">' + p.n + '</div>';
    h += '<div class="kp-card-top"><div class="kp-card-ico">' + ico(p.icon) + '</div><span class="kp-card-pill">Pillar ' + p.n + '</span></div>';
    h += '<h3 class="kp-card-title">' + esc(p.title) + '</h3>';
    h += '<div class="kp-lbl">What you are measured on</div><ul class="kp-chips">';
    p.focus.forEach(function (f) { h += '<li>' + esc(f) + '</li>'; });
    h += '</ul>';
    if (p.extra) h += '<p class="kp-extra">' + esc(p.extra) + '</p>';
    h += '<div class="kp-meas"><div class="kp-lbl">Measured by</div><ul class="kp-meas-list">';
    p.measured.forEach(function (m) { h += '<li>' + esc(m) + '</li>'; });
    h += '</ul></div>';
    h += '<div class="kp-you"><svg class="kp-you-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="14"/></svg><div><div class="kp-you-k">Your result</div><div class="kp-you-v">Live tracking coming soon</div></div></div>';
    h += '</article>';
    return h;
  }

  /* ---------- page shell ---------- */
  function build() {
    root = document.getElementById('dwKpiOverlay');
    if (!root || built) return;
    var h = '';
    h += '<div class="kp-bg" aria-hidden="true"><div class="kp-orb o1"></div><div class="kp-orb o2"></div><div class="kp-orb o3"></div><div class="kp-grid"></div><div class="kp-particles" id="kpParticles"></div><div class="kp-vignette"></div></div>';
    h += '<button class="kp-back" type="button" onclick="dwCloseKpis()">← Back to Home</button>';
    h += '<div class="kp-scroll" id="kpScroll">';

    // hero (personalised on every open by personalize())
    h += '<header class="kp-hero">';
    h += '<div class="kp-me"><span class="kp-me-av" id="kpMeAv"></span><span class="kp-me-hi"><span id="kpMeGreet">Welcome</span>, <b id="kpMeFirst">there</b></span></div>';
    h += '<h1 class="kp-title"><span class="kp-line"><span>Your Delivery</span></span> <span class="kp-line"><span><em>KPIs</em></span></span></h1>';
    h += '<p class="kp-sub">Five pillars shape how your Delivery performance is measured, reviewed and recognised. This is your scorecard.</p>';
    h += '<div class="kp-stats">';
    h += '<div class="kp-stat kp-stat-me"><div class="kp-stat-who" id="kpMeName">Team member</div><div class="kp-stat-l" id="kpMeMail">Delivery Team</div></div>';
    h += '<div class="kp-stat-sep"></div>';
    h += '<div class="kp-stat"><div class="kp-stat-n" data-to="5">0</div><div class="kp-stat-l">Your pillars</div></div>';
    h += '<div class="kp-stat-sep"></div>';
    h += '<div class="kp-stat"><div class="kp-stat-n kp-stat-q" id="kpQtr">Q1</div><div class="kp-stat-l">Current quarter</div></div>';
    h += '</div>';
    h += '<div class="kp-scrollcue" aria-hidden="true"><span></span></div>';
    h += '</header>';

    // orbit
    h += '<section class="kp-sec kp-orbit-sec kp-reveal" id="kpOrbitSec">';
    h += '<div class="kp-sec-head"><div class="kp-sec-tag">Your framework</div><h2 class="kp-h2">Five pillars. <em>One picture</em> of your performance.</h2></div>';
    h += '<div class="kp-orbit">' + orbitSvg() + '</div>';
    h += '</section>';

    // pillars
    h += '<section class="kp-sec kp-pillars-sec">';
    h += '<div class="kp-sec-head kp-reveal"><div class="kp-sec-tag">Your five pillars</div><h2 class="kp-h2">What you are measured on, and <em>how.</em></h2></div>';
    h += '<div class="kp-grid-cards" id="kpCards">';
    PILLARS.forEach(function (p, i) { h += cardHtml(p, i); });
    h += '</div></section>';

    // rating
    h += '<section class="kp-sec kp-rating-sec kp-reveal">';
    h += '<div class="kp-sec-head"><div class="kp-sec-tag">Your overall rating</div><h2 class="kp-h2">How your rating <em>comes together.</em></h2></div>';
    h += '<div class="kp-rating">';
    h += '<div class="kp-lens kp-lens-a"><div class="kp-lens-k">Quantitative</div><div class="kp-lens-t">KPI outcomes</div><p>Measurable results across your delivery, learning, contribution and hygiene.</p></div>';
    h += '<div class="kp-plus" aria-hidden="true"><span>+</span></div>';
    h += '<div class="kp-lens kp-lens-b"><div class="kp-lens-k">Qualitative</div><div class="kp-lens-t">Manager assessment</div><p>Your reporting manager’s read on your behaviours, ownership and collaboration.</p></div>';
    h += '<div class="kp-arrow" aria-hidden="true"><i></i></div>';
    h += '<div class="kp-final"><div class="kp-final-k">Result</div><div class="kp-final-t">Your overall performance rating</div></div>';
    h += '</div></section>';

    h += '<footer class="kp-foot">Bluecopa · Delivery Wikipedia · 2026</footer>';
    h += '</div>';
    root.innerHTML = h;
    scroller = document.getElementById('kpScroll');
    built = true;
    wire();
  }

  /* ---------- interactions ---------- */
  function setActive(i) {
    if (i === activeIdx) return;
    activeIdx = i;
    root.classList.toggle('kp-has-act', i >= 0);
    root.querySelectorAll('[data-i]').forEach(function (el) {
      el.classList.toggle('kp-act', Number(el.getAttribute('data-i')) === i);
    });
  }

  function wire() {
    var cards = document.getElementById('kpCards');
    var raf = 0, lx = 0, ly = 0, lt = null;
    cards.addEventListener('mousemove', function (e) {
      var c = e.target.closest && e.target.closest('.kp-card'); if (!c) return;
      lt = c; lx = e.clientX; ly = e.clientY;
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0; var r = lt.getBoundingClientRect();
        lt.style.setProperty('--mx', (lx - r.left) + 'px'); lt.style.setProperty('--my', (ly - r.top) + 'px');
      });
    });
    root.addEventListener('mouseover', function (e) {
      var t = e.target.closest && e.target.closest('.kp-node,.kp-card'); if (!t) return;
      hovering = true; setActive(Number(t.getAttribute('data-i')));
    });
    root.addEventListener('mouseout', function (e) {
      var t = e.target.closest && e.target.closest('.kp-node,.kp-card'); if (!t) return;
      var to = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.kp-node,.kp-card');
      if (!to) { hovering = false; setActive(-1); }
    });
    root.addEventListener('focusin', function (e) {
      var t = e.target.closest && e.target.closest('.kp-node,.kp-card'); if (t) { hovering = true; setActive(Number(t.getAttribute('data-i'))); }
    });
    root.addEventListener('focusout', function () { hovering = false; setActive(-1); });
    root.addEventListener('click', function (e) {
      var n = e.target.closest && e.target.closest('.kp-node'); if (!n) return;
      var card = cards.querySelector('.kp-card[data-i="' + n.getAttribute('data-i') + '"]');
      if (card) card.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        var n = e.target.closest && e.target.closest('.kp-node');
        if (n) { e.preventDefault(); n.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
      }
    });

    // scroll reveals
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (en) {
          if (en.isIntersecting) { en.target.classList.add('kp-in'); if (en.target.id !== 'kpOrbitSec') io.unobserve(en.target); }
          if (en.target.id === 'kpOrbitSec') { orbitVisible = en.isIntersecting; }
        });
      }, { root: scroller, threshold: 0.18 });
      root.querySelectorAll('.kp-reveal,.kp-card').forEach(function (el) { io.observe(el); });
    } else {
      root.querySelectorAll('.kp-reveal,.kp-card').forEach(function (el) { el.classList.add('kp-in'); });
      orbitVisible = true;
    }
  }

  function particles() {
    var box = document.getElementById('kpParticles'); if (!box || box.children.length) return;
    for (var i = 0; i < 16; i++) {
      var d = document.createElement('div'), s = 2 + Math.random() * 3;
      d.className = 'kp-p';
      d.style.cssText = 'width:' + s + 'px;height:' + s + 'px;left:' + (Math.random() * 100) + '%;animation-duration:' + (14 + Math.random() * 14) + 's;animation-delay:-' + (Math.random() * 20) + 's';
      box.appendChild(d);
    }
  }

  function countUp() {
    root.querySelectorAll('.kp-stat-n[data-to]').forEach(function (el) {
      var to = Number(el.getAttribute('data-to')); if (reduce) { el.textContent = to; return; }
      var t0 = performance.now(), dur = 900 + to * 120;
      (function tick(t) {
        var k = Math.min(1, (t - t0) / dur), v = Math.round(to * (1 - Math.pow(1 - k, 3)));
        el.textContent = v; if (k < 1 && isOpen) requestAnimationFrame(tick);
      })(t0);
    });
  }

  function startTour() {
    stopTour(); if (reduce) return;
    var i = -1;
    tourTimer = setInterval(function () {
      if (!isOpen || document.hidden || hovering || !orbitVisible) { if (!hovering && activeIdx !== -1 && !orbitVisible) setActive(-1); return; }
      i = (i + 1) % PILLARS.length; setActive(i);
    }, 2600);
  }
  function stopTour() { if (tourTimer) { clearInterval(tourTimer); tourTimer = null; } }

  /* ---------- personalisation ---------- */
  function me() {
    var u = {}; try { u = JSON.parse(localStorage.getItem('kb_user') || '{}') || {}; } catch (e) {}
    var name = (u.name || '').trim();
    var first = name ? name.split(/\s+/)[0] : '';
    var initials = (u.initials || name.split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2) || '·').toUpperCase();
    return { name: name, first: first, initials: initials, picture: u.picture || '', email: u.email || '' };
  }
  function personalize() {
    var u = me(), hr = new Date().getHours();
    var greet = hr < 12 ? 'Good morning' : (hr < 17 ? 'Good afternoon' : 'Good evening');
    var set = function (id, t) { var el = document.getElementById(id); if (el) el.textContent = t; };
    set('kpMeGreet', greet); set('kpMeFirst', u.first || 'there');
    set('kpMeName', u.name || 'Team member'); set('kpMeMail', u.email || 'Delivery Team');
    set('kpQtr', 'Q' + (Math.floor(new Date().getMonth() / 3) + 1) + ' \u2019' + String(new Date().getFullYear()).slice(2));
    var av = document.getElementById('kpMeAv');
    if (av) {
      av.textContent = u.initials;
      if (u.picture) {
        var img = new Image(); img.referrerPolicy = 'no-referrer'; img.alt = '';
        img.onload = function () { av.textContent = ''; av.appendChild(img); };
        img.src = u.picture;
      }
    }
    var core = root.querySelector('.kp-core-t1');
    if (core) core.textContent = (u.first ? u.first.toUpperCase().slice(0, 10) : 'YOU');
  }

  /* ---------- open / close ---------- */
  window.dwOpenKpis = function () {
    build(); if (!root) return;
    personalize(); particles();
    root.classList.remove('kp-hidden');
    root.classList.remove('kp-play'); void root.offsetWidth; root.classList.add('kp-play');
    isOpen = true;
    if (scroller) scroller.scrollTop = 0;
    root.querySelectorAll('.kp-in').forEach(function (el) { if (!el.closest('.kp-hero')) el.classList.remove('kp-in'); });
    // re-arm reveals for a fresh play each open
    if (built && 'IntersectionObserver' in window) {
      var again = new IntersectionObserver(function (es) {
        es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('kp-in'); again.unobserve(en.target); } });
      }, { root: scroller, threshold: 0.18 });
      root.querySelectorAll('.kp-reveal:not(.kp-in),.kp-card:not(.kp-in)').forEach(function (el) { again.observe(el); });
    }
    try { if (typeof dwStopLoop === 'function') dwStopLoop(); } catch (e) {}
    history.pushState({ screen: 'comingsoon', name: 'KPIs' }, '');
    countUp(); startTour();
    var b = root.querySelector('.kp-back'); if (b) b.focus({ preventScroll: true });
  };

  function hide() {
    if (!root || !isOpen) return;
    isOpen = false; stopTour(); setActive(-1);
    root.classList.add('kp-hidden');
    try {
      var l = document.getElementById('dwLanding');
      if (l && !l.classList.contains('dw-hidden') && typeof dwStartLoop === 'function') dwStartLoop();
    } catch (e) {}
  }
  window.dwCloseKpis = function () { if (isOpen) history.back(); };

  window.addEventListener('popstate', hide);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && isOpen) window.dwCloseKpis(); });
})();
