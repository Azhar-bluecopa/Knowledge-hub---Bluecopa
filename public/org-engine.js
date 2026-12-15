/* Organization Details — analytics engine (pure functions, no DOM, no data).
   Loaded only after the owner's identity has been verified. Contains no employee information. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.OrgEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ───────── dates (all ISO 'YYYY-MM-DD' strings; month keys 'YYYY-MM') ───────── */
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  const ymOf = s => s.slice(0, 7);
  const monthStart = m => m + '-01';
  const monthEnd = m => { const [Y, M] = m.split('-').map(Number); return iso(new Date(Date.UTC(Y, M, 0))); };
  const addMonths = (m, n) => { const [Y, M] = m.split('-').map(Number); const d = new Date(Date.UTC(Y, M - 1 + n, 1)); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1); };
  const dayBefore = s => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return iso(d); };
  const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
  const monthRange = (a, b) => { const out = []; for (let m = a; m <= b; m = addMonths(m, 1)) out.push(m); return out; };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monLabel = m => MON[+m.slice(5, 7) - 1] + ' ’' + m.slice(2, 4);
  const fyOf = m => { const y = +m.slice(0, 4), mo = +m.slice(5, 7); return mo >= 4 ? y + 1 : y; };          // FY runs Apr–Mar (FY27 = Apr-26..Mar-27)
  const fyQuarter = m => { const mo = +m.slice(5, 7); return Math.floor(((mo + 8) % 12) / 3) + 1; };           // Apr–Jun = Q1
  const quarterStart = m => { const mo = +m.slice(5, 7); const qStartMo = [4, 7, 10, 1][fyQuarter(m) - 1]; const y = +m.slice(0, 4); return (mo < 4 && qStartMo > 3 ? y - 1 : y) + '-' + pad(qStartMo); };
  const qLabel = m => 'Q' + fyQuarter(m) + ' FY' + String(fyOf(m)).slice(2);

  /* ───────── standardisation (kept identical to the server's rule) ───────── */
  const ALIASES = { 'solution arch': 'Solution Architect' };
  function standardizeDesignation(raw) {
    let s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    s = s.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    s = s.replace(/[\s\-–]*\b(?:level\s*)?\d+\s*$/i, '').trim();
    return ALIASES[s.toLowerCase()] || s;
  }
  const blankish = v => v == null || /^(|na|n\/a|none|-|—)$/i.test(String(v).trim());
  const UNASSIGNED = 'Unassigned';

  /* ───────── people ───────── */
  function prepare(raw, settings) {
    const levelMap = (settings && settings.levelMap) || {};
    const levels = (settings && settings.levels) || [];
    const lname = r => (levels.find(l => l.rank === r) || {}).name || 'Unmapped';
    return raw.map(r => {
      const designation = standardizeDesignation(r.roleOriginal || r.designation) || 'Unspecified';
      const rank = levelMap[designation] || 0;
      return {
        id: r.id, rev: r.rev, name: r.name || '', empId: r.empId || '', email: r.email || '',
        roleOriginal: r.roleOriginal || '', designation,
        levelRank: rank, level: rank ? rank + ' · ' + lname(rank) : 'Unmapped',
        team: blankish(r.pod) ? UNASSIGNED : r.pod,
        customer: blankish(r.customer) ? UNASSIGNED : r.customer,
        project: blankish(r.project) ? '' : r.project,
        manager: blankish(r.reportingManager) ? UNASSIGNED : r.reportingManager,
        otc: blankish(r.otcManager) ? UNASSIGNED : r.otcManager,
        location: blankish(r.location) ? UNASSIGNED : r.location,
        skillset: r.skillset || '', seniority: r.seniority || '', totalExp: r.totalExp == null ? null : r.totalExp,
        doj: r.doj || '', exitDate: r.exitDate || '', effectiveLwd: r.effectiveLwd || '', exitType: r.exitType || '',
        exitReason: r.exitReason || '', lastDesignation: r.lastDesignation || '', lastTeam: r.lastTeam || '',
        comments: r.comments || '', notJoined: !!r.notJoined, source: r.source || ''
      };
    });
  }

  function statusOf(p, asOf) {
    if (p.notJoined) return 'Not Joined';
    if (!p.doj) return 'No DOJ';
    if (p.doj > asOf) return 'Yet to Join';
    if (p.exitDate) {
      if (p.exitDate > asOf) return 'Serving Notice';
      return p.exitType === 'Internal Movement' ? 'Moved Internally' : 'Exited';
    }
    return 'Active';
  }
  const onRollAt = (p, d) => !!p.doj && !p.notJoined && p.doj <= d && (!p.exitDate || p.exitDate > d);
  const headcountAt = (people, d) => { let n = 0; for (const p of people) if (onRollAt(p, d)) n++; return n; };

  /* ───────── monthly engine ───────── */
  function monthly(people, fromYM, toYM, asOf, opts) {
    const includeMoves = !!(opts && opts.includeMoves);
    const last = ymOf(asOf) < toYM ? ymOf(asOf) : toYM;
    const out = [];
    for (const m of monthRange(fromYM, last)) {
      const start = monthStart(m), full = monthEnd(m), end = full < asOf ? full : asOf;
      const opening = headcountAt(people, dayBefore(start)), closing = headcountAt(people, end);
      let joins = 0, exits = 0, moves = 0;
      for (const p of people) {
        if (p.notJoined) continue;
        if (p.doj && p.doj >= start && p.doj <= end) joins++;
        if (p.exitDate && p.exitDate >= start && p.exitDate <= end && p.doj) { if (p.exitType === 'Internal Movement') moves++; else exits++; }
      }
      const counted = exits + (includeMoves ? moves : 0), avg = (opening + closing) / 2;
      out.push({ ym: m, label: monLabel(m), opening, joins, exits, moves, counted, closing, net: closing - opening, avgHC: avg,
        attrition: avg > 0 ? counted / avg * 100 : null, partial: end < full });
    }
    return out;
  }

  function summarize(months) {
    if (!months.length) return { months: 0, opening: 0, closing: 0, joins: 0, exits: 0, moves: 0, counted: 0, net: 0, avgHC: 0, attrition: null, annualised: null, monthsEq: 0 };
    const sum = k => months.reduce((a, m) => a + m[k], 0);
    const avgHC = months.reduce((a, m) => a + m.avgHC, 0) / months.length;
    const lastM = months[months.length - 1];
    const monthsEq = months.length - (lastM.partial ? 1 - (+lastM.partialDays || 0) : 0);
    const counted = sum('counted');
    const attrition = avgHC > 0 ? counted / avgHC * 100 : null;
    return { months: months.length, opening: months[0].opening, closing: lastM.closing, joins: sum('joins'), exits: sum('exits'), moves: sum('moves'),
      counted, net: lastM.closing - months[0].opening, avgHC, attrition, annualised: attrition == null || monthsEq <= 0 ? null : attrition * 12 / monthsEq, monthsEq };
  }
  // The last month of a window may be partial; give it a fractional weight so annualising is fair.
  function withPartialDays(months, asOf) {
    const m = months[months.length - 1];
    if (m && m.partial) m.partialDays = +asOf.slice(8, 10) / +monthEnd(m.ym).slice(8, 10);
    return months;
  }
  function period(people, fromYM, toYM, asOf, opts) { return summarize(withPartialDays(monthly(people, fromYM, toYM, asOf, opts), asOf)); }

  /* ───────── data coverage (exit history is only as old as the file) ───────── */
  function coverage(people) {
    let first = '';
    for (const p of people) if (p.exitDate && (!first || p.exitDate < first)) first = p.exitDate;
    return { exitHistoryFrom: first ? ymOf(first) : null };
  }

  /* ───────── windows & comparisons ───────── */
  function windowFor(preset, asOf, people) {
    const cur = ymOf(asOf), y = +cur.slice(0, 4), mo = +cur.slice(5, 7);
    const cov = coverage(people).exitHistoryFrom;
    switch (preset) {
      case 'tracked': return { from: cov || addMonths(cur, -5), to: cur };
      case 'fytd': return { from: mo >= 4 ? y + '-04' : (y - 1) + '-04', to: cur };
      case 'l3': return { from: addMonths(cur, -2), to: cur };
      case 'l6': return { from: addMonths(cur, -5), to: cur };
      case 'l12': return { from: addMonths(cur, -11), to: cur };
      case 'cytd': return { from: y + '-01', to: cur };
      case 'all': { let min = cur; for (const p of people) if (p.doj && ymOf(p.doj) < min) min = ymOf(p.doj); return { from: min, to: cur }; }
      default: return { from: addMonths(cur, -5), to: cur };
    }
  }

  function delta(cur, prev, higherIsBetter) {
    if (cur == null || prev == null) return { cur, prev, abs: null, pct: null, good: null };
    const abs = cur - prev, pct = prev !== 0 ? abs / Math.abs(prev) * 100 : null;
    return { cur, prev, abs, pct, good: abs === 0 ? null : (higherIsBetter ? abs > 0 : abs < 0) };
  }

  /** Latest *complete* month / quarter / same-month-last-year, each against its predecessor. */
  function comparisons(people, asOf, opts) {
    const cov = coverage(people).exitHistoryFrom;
    const cur = ymOf(asOf), lastDay = monthEnd(cur) === asOf;
    const lastM = lastDay ? cur : addMonths(cur, -1);
    const qStartCur = quarterStart(cur), qEndOfCur = addMonths(qStartCur, 2);
    const lastQStart = (monthEnd(qEndOfCur) === asOf || ymOf(asOf) > qEndOfCur) ? qStartCur : addMonths(qStartCur, -3);
    const defs = [
      { key: 'MoM', title: 'Month on month', a: [lastM, lastM], b: [addMonths(lastM, -1), addMonths(lastM, -1)], la: monLabel(lastM), lb: monLabel(addMonths(lastM, -1)) },
      { key: 'QoQ', title: 'Quarter on quarter', a: [lastQStart, addMonths(lastQStart, 2)], b: [addMonths(lastQStart, -3), addMonths(lastQStart, -1)], la: qLabel(lastQStart), lb: qLabel(addMonths(lastQStart, -3)) },
      { key: 'YoY', title: 'Year on year', a: [lastM, lastM], b: [addMonths(lastM, -12), addMonths(lastM, -12)], la: monLabel(lastM), lb: monLabel(addMonths(lastM, -12)) }
    ];
    return defs.map(d => {
      const A = period(people, d.a[0], d.a[1], asOf, opts), B = period(people, d.b[0], d.b[1], asOf, opts);
      const exitOk = !!cov && d.b[0] >= cov;       // previous period must sit inside the tracked-exit history
      return {
        key: d.key, title: d.title, labelA: d.la, labelB: d.lb, A, B, exitComparable: exitOk,
        closing: delta(A.closing, B.closing, true), joins: delta(A.joins, B.joins, true),
        exits: exitOk ? delta(A.counted, B.counted, false) : null, attrition: exitOk ? delta(A.attrition, B.attrition, false) : null,
        net: delta(A.net, B.net, true)
      };
    });
  }

  /* ───────── slicing ───────── */
  const FILTER_DIMS = { status: null, designation: 'designation', team: 'team', customer: 'customer', manager: 'manager', otc: 'otc', level: 'level', location: 'location' };
  function applyFilters(people, f, asOf) {
    const sel = (arr, v) => !arr || !arr.length || arr.includes(v);
    return people.filter(p => {
      if (f.status && f.status.length && !f.status.includes(statusOf(p, asOf))) return false;
      for (const k of ['designation', 'team', 'customer', 'manager', 'otc', 'level', 'location']) if (!sel(f[k], p[k])) return false;
      if (f.dojFrom && (!p.doj || p.doj < f.dojFrom)) return false;
      if (f.dojTo && (!p.doj || p.doj > f.dojTo)) return false;
      if (f.exitFrom && (!p.exitDate || p.exitDate < f.exitFrom)) return false;
      if (f.exitTo && (!p.exitDate || p.exitDate > f.exitTo)) return false;
      if (f.q) { const q = f.q.toLowerCase(); if (!(p.name + ' ' + p.empId + ' ' + p.email).toLowerCase().includes(q)) return false; }
      return true;
    });
  }

  function groupStats(people, dim, fromYM, toYM, asOf, opts) {
    const keys = [...new Set(people.map(p => p[dim]))];
    const rows = keys.map(k => {
      const sub = people.filter(p => p[dim] === k);
      const s = period(sub, fromYM, toYM, asOf, opts);
      return { key: k, headcount: headcountAt(sub, asOf), total: sub.length, opening: s.opening, closing: s.closing, joins: s.joins, exits: s.exits, moves: s.moves, counted: s.counted, avgHC: s.avgHC, attrition: s.attrition, net: s.net };
    });
    return rows;
  }

  function countBy(people, dim, pred) {
    const m = new Map();
    for (const p of people) { if (pred && !pred(p)) continue; const k = typeof dim === 'function' ? dim(p) : p[dim]; m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n);
  }

  /* ───────── tenure ───────── */
  const tenureMonths = (p, asOf) => !p.doj ? null : Math.max(0, daysBetween(p.doj, p.exitDate && p.exitDate < asOf ? p.exitDate : asOf) / 30.4375);
  const BUCKETS = [['< 3 months', 0, 3], ['3–6 months', 3, 6], ['6–12 months', 6, 12], ['1–2 years', 12, 24], ['2+ years', 24, 1e9]];
  function tenureBuckets(people, asOf, mode) {     // mode: 'onroll' | 'exited'
    const pool = people.filter(p => mode === 'exited' ? (p.exitDate && p.exitDate <= asOf && p.doj && !p.notJoined) : onRollAt(p, asOf));
    return BUCKETS.map(([label, lo, hi]) => ({ label, n: pool.filter(p => { const t = tenureMonths(p, asOf); return t >= lo && t < hi; }).length }));
  }
  function avgTenure(people, asOf, mode) {
    const pool = people.filter(p => mode === 'exited' ? (p.exitDate && p.exitDate <= asOf && p.doj && !p.notJoined) : onRollAt(p, asOf));
    return pool.length ? pool.reduce((a, p) => a + tenureMonths(p, asOf), 0) / pool.length : null;
  }

  /* ───────── hierarchy ───────── */
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  function makeResolver(people) {
    const exact = new Map(); for (const p of people) exact.set(norm(p.name), p);
    const cache = new Map();
    return function resolve(name) {
      if (blankish(name) || name === UNASSIGNED) return null;
      const n = norm(name); if (cache.has(n)) return cache.get(n);
      let hit = exact.get(n) || null;
      if (!hit) {
        const mt = n.split(' '), c = [];
        for (const p of people) {
          const pt = norm(p.name).split(' ');
          if (pt.length < 2 || pt[0] !== mt[0] || mt.length < 2) continue;
          // "Shakti T" ⇄ "Shakti Tripathy": the register holds an abbreviated surname.
          if (pt[pt.length - 1].length <= 2 && mt[1].startsWith(pt[pt.length - 1])) c.push(p);
        }
        if (c.length === 1) hit = c[0];
      }
      cache.set(n, hit); return hit;
    };
  }

  function buildTree(people, allPeople, line, asOf) {
    const resolve = makeResolver(allPeople), key = line === 'otc' ? 'otc' : 'manager';
    const nodes = new Map();
    const node = (id, base) => { if (!nodes.has(id)) nodes.set(id, Object.assign({ id, children: [], external: false }, base)); return nodes.get(id); };
    const personNode = (p, ctx) => node(p.id, { person: p, name: p.name, designation: p.designation, status: statusOf(p, asOf), context: !!ctx });
    for (const p of people) personNode(p, false);
    const queue = [...people], seen = new Set();
    while (queue.length) {                       // context managers are linked to *their* manager too
      const p = queue.shift(); if (seen.has(p.id)) continue; seen.add(p.id);
      const me = nodes.get(p.id), mgrName = p[key], r = resolve(mgrName);
      let parent = null;
      if (r && r.id !== p.id) { const isNew = !nodes.has(r.id); parent = nodes.get(r.id) || personNode(r, true); if (isNew) queue.push(r); }
      else if (!r && mgrName !== UNASSIGNED) parent = node('ext:' + norm(mgrName), { name: mgrName, designation: 'Not on register', external: true, context: true });
      else if (mgrName === UNASSIGNED) parent = node('ext:none', { name: 'No manager recorded', designation: '', external: true, context: true });
      let cur = parent, cyc = false, guard = 0;  // guard against cycles (A reports to B reports to A)
      while (cur && guard++ < 50) { if (cur.id === me.id) { cyc = true; break; } cur = cur.parentNode; }
      if (parent && !cyc) { me.parentNode = parent; parent.children.push(me); }
    }
    const roots = [...nodes.values()].filter(n => !n.parentNode);
    const size = n => (n.total = n.children.reduce((a, c) => a + size(c), n.context ? 0 : 1));
    roots.forEach(size);
    const sort = n => { n.children.sort((a, b) => (b.total - a.total) || a.name.localeCompare(b.name)); n.children.forEach(sort); };
    roots.forEach(sort);
    return roots.sort((a, b) => b.total - a.total);
  }

  /* ───────── data-quality ───────── */
  function dataQuality(raw, people, asOf) {
    const issues = [], push = (sev, title, detail, list) => issues.push({ sev, title, detail, list: list || [] });
    const real = people.filter(p => !p.notJoined);
    const nm = ps => ps.map(p => p.name);
    const missing = (label, pred, why, sev) => { const l = real.filter(pred); if (l.length) push(sev || 'input', label + ' missing for ' + l.length + ' of ' + real.length + ' people', why, nm(l)); };
    missing('Employee ID', p => !p.empId, 'Needed as the unique key for every employee.');
    missing('Email', p => !p.email, 'Used to link people to onboarding/offboarding records.');
    missing('Team / POD', p => p.team === UNASSIGNED, 'Shown as “Unassigned” in every team view. Please assign a POD to each person.');
    missing('Customer', p => p.customer === UNASSIGNED, 'Shown as “Unassigned”; bench/internal staff may legitimately have none.', 'info');
    missing('Location', p => p.location === UNASSIGNED, 'Needed for the location split.');
    missing('Total experience', p => p.totalExp == null, 'Seniority-by-experience cannot be analysed until this is filled; seniority is derived from designation instead.');
    const exited = real.filter(p => p.exitDate && p.exitDate <= asOf);
    const noReason = exited.filter(p => !p.exitReason && p.exitType !== 'Internal Movement'); if (noReason.length) push('input', 'Exit reason missing for ' + noReason.length + ' leavers', 'Reasons drive the attrition-reason analysis.', nm(noReason));
    const nj = people.filter(p => p.notJoined); if (nj.length) push('info', nj.length + ' record(s) marked “Not Joined”', 'Excluded from headcount, joiners and attrition.', nm(nj));
    const noDoj = people.filter(p => !p.doj && !p.notJoined); if (noDoj.length) push('input', 'Date of joining missing for ' + noDoj.length, 'These people cannot be counted in headcount until a joining date is entered.', nm(noDoj));
    const unmapped = [...new Set(people.filter(p => !p.levelRank).map(p => p.designation))]; if (unmapped.length) push('input', unmapped.length + ' designation(s) have no organisational level', 'Assign a level in Data & Methodology → Level mapping.', unmapped);
    const early = exited.filter(p => p.effectiveLwd && p.effectiveLwd > p.exitDate); if (early.length) push('info', early.length + ' people left before their official last working day', 'Their exit is counted on the actual left date (asset return), matching the tracker. Official LWD is kept on the record.', nm(early));
    const resolve = makeResolver(people), ext = new Set();
    for (const p of people) for (const k of ['manager', 'otc']) { const v = p[k]; if (v !== UNASSIGNED && !resolve(v)) ext.add(v); }
    if (ext.size) push('input', ext.size + ' manager name(s) are not on the register', 'They appear as “Not on register” nodes in the hierarchy. Add them as employees (or correct the spelling) to complete the org chart.', [...ext]);
    const gone = new Map();
    for (const p of people) { if (!onRollAt(p, asOf)) continue; for (const k of ['manager', 'otc']) { const r = resolve(p[k]); if (r && !onRollAt(r, asOf) && r.id !== p.id) gone.set(r.name, (gone.get(r.name) || 0) + 1); } }
    if (gone.size) push('input', gone.size + ' manager(s) listed on active people are no longer on roll', 'These people still point to a manager who has left or moved. Update their reporting / OTC manager.', [...gone.entries()].map(([n, c]) => n + ' (' + c + ' references)'));
    const dup = new Map(); for (const p of people) { const k = norm(p.name); dup.set(k, (dup.get(k) || 0) + 1); }
    const dups = [...dup.entries()].filter(([, n]) => n > 1).map(([k]) => k); if (dups.length) push('input', dups.length + ' possible duplicate name(s)', 'Same name appears more than once.', dups);
    const cov = coverage(people).exitHistoryFrom; if (cov) push('info', 'Exit history starts ' + monLabel(cov), 'People who left before then are not in the file, so attrition and headcount before ' + monLabel(cov) + ' are understated. Add earlier leavers to extend the history.', []);
    const emptyPodType = real.length && real.every(p => !raw.find(r => r.id === p.id).podType); if (emptyPodType) push('info', 'POD Type is empty for everyone', 'The tracker has a POD Type column but no values; it is not used in any view.', []);
    return issues;
  }

  /* ───────── narrative signals ───────── */
  function signals(people, months, sum, groups, asOf) {
    const s = [];
    if (!months.length) return s;
    const peak = months.reduce((a, m) => (m.counted > a.counted ? m : a), months[0]);
    if (peak.counted > 0 && sum.counted > 0) s.push({ tone: 'bad', text: `${monLabel(peak.ym)} was the heaviest month: ${peak.counted} exit${peak.counted > 1 ? 's' : ''}, ${Math.round(peak.counted / sum.counted * 100)}% of all exits in this window.` });
    if (sum.joins || sum.counted) s.push({ tone: sum.net >= 0 ? 'good' : 'bad', text: `Hiring vs attrition: ${sum.joins} joined, ${sum.counted} left — net ${sum.net >= 0 ? '+' : ''}${sum.net} headcount (${sum.opening} → ${sum.closing}).` });
    const hot = (groups.customer || []).filter(g => g.key !== UNASSIGNED && g.counted > 0 && g.avgHC >= 3).sort((a, b) => b.attrition - a.attrition)[0];
    if (hot) s.push({ tone: 'bad', text: `Attrition hotspot: ${hot.key} — ${hot.counted} exit${hot.counted > 1 ? 's' : ''} on ~${Math.round(hot.avgHC)} people (${hot.attrition.toFixed(1)}%).` });
    const conc = (groups.customer || []).filter(g => g.key !== UNASSIGNED).sort((a, b) => b.headcount - a.headcount)[0], tot = headcountAt(people, asOf);
    if (conc && tot) s.push({ tone: 'info', text: `Concentration: ${conc.key} holds ${conc.headcount} of ${tot} people (${Math.round(conc.headcount / tot * 100)}%).` });
    const mgr = (groups.manager || []).sort((a, b) => b.headcount - a.headcount)[0];
    if (mgr && tot && mgr.headcount / tot > 0.6) s.push({ tone: 'warn', text: `Span of control: ${mgr.key} is the reporting manager for ${mgr.headcount} of ${tot} people (${Math.round(mgr.headcount / tot * 100)}%).` });
    const early = people.filter(p => p.exitDate && p.exitDate <= asOf && p.doj && daysBetween(p.doj, p.exitDate) <= 90 && !p.notJoined && ymOf(p.exitDate) >= months[0].ym);
    if (early.length) s.push({ tone: 'warn', text: `${early.length} early exit${early.length > 1 ? 's' : ''} within 90 days of joining.` });
    const pending = people.filter(p => statusOf(p, asOf) === 'Serving Notice');
    if (pending.length) s.push({ tone: 'warn', text: `${pending.length} person${pending.length > 1 ? 's are' : ' is'} serving notice (last day${pending.length > 1 ? 's' : ''}: ${pending.map(p => p.exitDate).sort().join(', ')}).` });
    return s;
  }

  return { iso, ymOf, monthStart, monthEnd, addMonths, monthRange, monLabel, fyOf, fyQuarter, qLabel, daysBetween, standardizeDesignation, blankish, UNASSIGNED,
    prepare, statusOf, onRollAt, headcountAt, monthly, summarize, period, coverage, windowFor, comparisons, applyFilters, groupStats, countBy,
    tenureMonths, tenureBuckets, avgTenure, makeResolver, buildTree, dataQuality, signals, delta };
});
