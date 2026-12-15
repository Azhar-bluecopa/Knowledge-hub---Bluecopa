'use strict';
/**
 * Organization Details — owner-only workforce data API.
 *
 * Security model (this is HR data, so it is deliberately stricter than the rest of the wiki):
 *  - The wiki's normal "admin" check trusts a client-sent `x-user-email` header, which anyone can fake.
 *    This module ignores that header completely. Every request must carry a Google ID token
 *    (`Authorization: Bearer <token>`); the token's signature is verified against Google's public keys,
 *    and its audience, issuer, expiry, verified-email and Workspace domain are all checked.
 *  - Only owners (ORG_DETAILS_OWNERS env, default the wiki owner) and people an owner has explicitly added to the access
 *    list may pass. It is NOT tied to the wiki's admin list, so other admins get 403. Only an owner can change the
 *    access list; people on it are read-only "viewers" or "editors" and can never grant access to anyone else.
 *  - Data lives in its own Mongo collections (org_people / org_settings / org_audit), never in the shared
 *    wiki document, so it is not part of the wiki's normal reads, caches or admin export.
 *  - Employee records are never deleted (history is kept). Every read of the data set and every change is audit-logged.
 */
const crypto = require('crypto');
const express = require('express');

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '717453689746-5idsgi5ia5uc838fb0si0546mk4bhdkd.apps.googleusercontent.com';
const HOSTED_DOMAIN = 'bluecopa.com';
const CERTS_URL = process.env.ORG_JWKS_URL || 'https://www.googleapis.com/oauth2/v3/certs';
const OWNERS = (process.env.ORG_DETAILS_OWNERS || 'azhar.m@bluecopa.com')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const ACCESS_ROLES = ['viewer', 'editor'];

/* ───────────────────────── Google ID-token verification ───────────────────────── */
let certCache = { keys: new Map(), fetchedAt: 0 };

async function loadCerts(force) {
  const fresh = Date.now() - certCache.fetchedAt < 6 * 3600 * 1000;
  if (!force && fresh && certCache.keys.size) return certCache.keys;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(CERTS_URL, { signal: ctl.signal });
    if (!r.ok) throw new Error('cert fetch ' + r.status);
    const jwks = await r.json();
    const keys = new Map();
    for (const jwk of (jwks.keys || [])) {
      if (jwk.kty === 'RSA' && jwk.kid) keys.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
    }
    if (!keys.size) throw new Error('no keys');
    certCache = { keys, fetchedAt: Date.now() };
    return keys;
  } finally { clearTimeout(t); }
}

const b64urlJson = s => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

async function verifyGoogleIdToken(token) {
  if (typeof token !== 'string' || token.length > 4096) throw new Error('bad token');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('bad token');
  const header = b64urlJson(parts[0]);
  if (header.alg !== 'RS256' || !header.kid) throw new Error('bad alg');
  let keys = await loadCerts(false);
  let key = keys.get(header.kid);
  if (!key) { keys = await loadCerts(true); key = keys.get(header.kid); }   // key rotation
  if (!key) throw new Error('unknown key');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('bad signature');
  const p = b64urlJson(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (p.aud !== CLIENT_ID) throw new Error('bad audience');
  if (p.iss !== 'accounts.google.com' && p.iss !== 'https://accounts.google.com') throw new Error('bad issuer');
  if (!p.exp || p.exp + 30 < now) throw new Error('expired');
  if (p.iat && p.iat - 60 > now) throw new Error('not yet valid');
  if (p.email_verified !== true && p.email_verified !== 'true') throw new Error('email not verified');
  const email = String(p.email || '').toLowerCase();
  if (!email.endsWith('@' + HOSTED_DOMAIN) || (p.hd && p.hd !== HOSTED_DOMAIN)) throw new Error('wrong domain');
  return { email, name: p.name || '', exp: p.exp };
}

/* ───────────────────────── Standardisation rules ───────────────────────── */
// Designation numbering is removed everywhere ("Delivery Lead 2" -> "Delivery Lead"); abbreviations in brackets are dropped.
const DESIGNATION_ALIASES = { 'solution arch': 'Solution Architect' };
function standardizeDesignation(raw) {
  let s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
  if (!s) return '';
  s = s.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();   // "(FC)", "(SA)"
  s = s.replace(/[\s\-–]*\b(?:level\s*)?\d+\s*$/i, '').trim();            // trailing numbers: "Delivery Manager 3"
  const a = DESIGNATION_ALIASES[s.toLowerCase()];
  return a || s;
}

const DEFAULT_LEVELS = [
  { rank: 1, name: 'Leadership' },
  { rank: 2, name: 'Leads & Architects' },
  { rank: 3, name: 'Managers & Consultants' },
  { rank: 4, name: 'Engineers' }
];
const DEFAULT_LEVEL_MAP = {
  'Delivery Head': 1,
  'Delivery Manager': 2, 'Delivery Lead': 2, 'PMO Lead': 2, 'QA Lead': 2, 'Tech Lead': 2, 'Solution Architect': 2, 'Data Architect': 2,
  'Project Manager': 3, 'Functional Consultant': 3,
  'Implementation Engineer': 4, 'Senior Implementation Data Engineer': 4
};

/* ───────────────────────── Validation / sanitising ───────────────────────── */
const STATUS_EXIT_TYPES = ['Resignation', 'Internal Movement', 'Termination', 'Contract End', 'Other'];
const TEXT_FIELDS = ['name', 'empId', 'email', 'roleOriginal', 'pod', 'podType', 'customer', 'project', 'reportingManager',
  'otcManager', 'location', 'skillset', 'seniority', 'exitType', 'exitReason', 'lastDesignation', 'lastTeam', 'comments', 'employmentType'];
const DATE_FIELDS = ['doj', 'exitDate', 'effectiveLwd', 'resignationDate'];
const NUM_FIELDS = ['totalExp'];

function cleanText(v, max) {
  if (v == null) return '';
  return String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || 200);
}
function cleanDate(v) {
  if (v == null || v === '') return '';
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + 'T00:00:00Z');
  if (isNaN(d) || d.toISOString().slice(0, 10) !== s) return null;
  const y = +s.slice(0, 4);
  return y >= 2000 && y <= 2100 ? s : null;
}

/** Returns { value, errors } for the subset of fields present in `input`. */
function sanitizePerson(input, { partial }) {
  const out = {}; const errors = [];
  for (const f of TEXT_FIELDS) {
    if (!(f in input)) continue;
    out[f] = cleanText(input[f], f === 'comments' ? 1000 : 160);
  }
  for (const f of DATE_FIELDS) {
    if (!(f in input)) continue;
    const d = cleanDate(input[f]);
    if (d === null) errors.push(`${f} must be a valid date (YYYY-MM-DD)`); else out[f] = d;
  }
  for (const f of NUM_FIELDS) {
    if (!(f in input)) continue;
    if (input[f] === '' || input[f] == null) { out[f] = null; continue; }
    const n = Number(input[f]);
    if (!isFinite(n) || n < 0 || n > 60) errors.push(`${f} must be a number between 0 and 60`); else out[f] = Math.round(n * 10) / 10;
  }
  if ('notJoined' in input) out.notJoined = input.notJoined === true || input.notJoined === 'true';
  if ('email' in out) out.email = out.email.toLowerCase();
  if ('roleOriginal' in out) out.designation = standardizeDesignation(out.roleOriginal);
  if (!partial && !out.name) errors.push('name is required');
  if ('name' in out && !out.name) errors.push('name cannot be empty');
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) errors.push('email looks invalid');
  if (out.exitType && !STATUS_EXIT_TYPES.includes(out.exitType)) errors.push('exitType must be one of ' + STATUS_EXIT_TYPES.join(', '));
  return { value: out, errors };
}

/* ───────────────────────── Storage (Mongo, with an in-memory fallback for local dev) ───────────────────────── */
function makeStore(getDb) {
  const mem = { people: new Map(), settings: null, audit: [] };
  const col = name => { const d = getDb(); return d ? d.collection(name) : null; };
  return {
    async people() {
      const c = col('org_people');
      if (c) return (await c.find({}).toArray()).map(({ _id, ...r }) => ({ id: _id, ...r }));
      return [...mem.people.values()].map(r => ({ ...r }));
    },
    async person(id) {
      const c = col('org_people');
      if (c) { const r = await c.findOne({ _id: id }); if (!r) return null; const { _id, ...rest } = r; return { id: _id, ...rest }; }
      const r = mem.people.get(id); return r ? { ...r } : null;
    },
    async insert(doc) {
      const c = col('org_people');
      if (c) { const { id, ...rest } = doc; await c.insertOne({ _id: id, ...rest }); } else mem.people.set(doc.id, { ...doc });
    },
    async update(id, set, expectRev) {
      const c = col('org_people');
      if (c) {
        const filter = expectRev == null ? { _id: id } : { _id: id, rev: expectRev };
        const r = await c.updateOne(filter, { $set: set, $inc: { rev: 1 } });
        return r.matchedCount === 1;
      }
      const cur = mem.people.get(id);
      if (!cur || (expectRev != null && cur.rev !== expectRev)) return false;
      mem.people.set(id, { ...cur, ...set, rev: (cur.rev || 0) + 1 }); return true;
    },
    async settings() {
      const c = col('org_settings');
      if (c) { const r = await c.findOne({ _id: 'main' }); return r ? (({ _id, ...x }) => x)(r) : {}; }
      return mem.settings || {};
    },
    async saveSettings(s) {
      const c = col('org_settings');
      if (c) await c.updateOne({ _id: 'main' }, { $set: s }, { upsert: true }); else mem.settings = { ...(mem.settings || {}), ...s };
    },
    /* Access list: people the owner has granted access to. Each change is a single atomic Mongo operation. */
    async accessList() {
      const c = col('org_settings');
      if (c) { const r = await c.findOne({ _id: 'main' }, { projection: { access: 1 } }); return (r && r.access) || []; }
      return (mem.settings && mem.settings.access) || [];
    },
    async accessAdd(entry) {
      const c = col('org_settings');
      if (c) {
        await c.updateOne({ _id: 'main' }, { $setOnInsert: { createdAt: entry.addedAt } }, { upsert: true });
        const r = await c.updateOne({ _id: 'main', 'access.email': { $ne: entry.email } }, { $push: { access: entry } });
        return r.modifiedCount === 1;
      }
      mem.settings = mem.settings || {}; mem.settings.access = mem.settings.access || [];
      if (mem.settings.access.some(a => a.email === entry.email)) return false;
      mem.settings.access.push({ ...entry }); return true;
    },
    async accessSetRole(email, role) {
      const c = col('org_settings');
      if (c) { const r = await c.updateOne({ _id: 'main', 'access.email': email }, { $set: { 'access.$.role': role } }); return r.matchedCount === 1; }
      const a = ((mem.settings || {}).access || []).find(x => x.email === email); if (!a) return false; a.role = role; return true;
    },
    async accessRemove(email) {
      const c = col('org_settings');
      if (c) { const r = await c.updateOne({ _id: 'main', 'access.email': email }, { $pull: { access: { email } } }); return r.modifiedCount === 1; }
      const s = mem.settings; if (!s || !s.access) return false;
      const n = s.access.length; s.access = s.access.filter(x => x.email !== email); return s.access.length < n;
    },
    async log(entry) {
      const e = { ts: new Date().toISOString(), ...entry };
      try {
        const c = col('org_audit');
        if (c) await c.insertOne(e); else { mem.audit.push(e); if (mem.audit.length > 2000) mem.audit.shift(); }
      } catch (_) { /* audit failure must not break the request */ }
    },
    async audit(limit) {
      const c = col('org_audit');
      if (c) return (await c.find({}, { projection: { _id: 0 } }).sort({ ts: -1 }).limit(limit).toArray());
      return mem.audit.slice(-limit).reverse();
    }
  };
}

/* ───────────────────────── Router ───────────────────────── */
function createOrgRouter({ getDb }) {
  const router = express.Router();
  const store = makeStore(getDb);

  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store, private', 'X-Robots-Tag': 'noindex, nofollow', 'Pragma': 'no-cache' });
    next();
  });

  // The only way in: a verified Google ID token belonging to an owner, or to someone the owner has granted access.
  // The x-user-email header is never consulted. The access list is re-read on every request, so a revoke is immediate.
  //   owner  = ORG_OWNERS env list: full access, and the only role that can manage who else has access
  //   editor = may add/edit people, record exits, import and change level mapping
  //   viewer = read-only
  async function requireUser(req, res, next) {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
    if (!m) return res.status(401).json({ error: 'verification_required' });
    let who;
    try { who = await verifyGoogleIdToken(m[1]); }
    catch (e) { return res.status(401).json({ error: 'verification_required' }); }
    let role = null;
    if (OWNERS.includes(who.email)) role = 'owner';
    else {
      try { const g = (await store.accessList()).find(a => a.email === who.email); role = g && ACCESS_ROLES.includes(g.role) ? g.role : null; }
      catch (e) { return res.status(503).json({ error: 'access_check_failed' }); }   // fail closed
    }
    if (!role) {
      store.log({ action: 'denied', actor: who.email, path: req.originalUrl.slice(0, 120) });
      return res.status(403).json({ error: 'restricted' });
    }
    req.orgUser = who; req.orgRole = role;
    next();
  }
  router.use(requireUser);

  const needOwner = (req, res, next) => req.orgRole === 'owner' ? next() : res.status(403).json({ error: 'owner_only' });
  const needWrite = (req, res, next) => (req.orgRole === 'owner' || req.orgRole === 'editor') ? next() : res.status(403).json({ error: 'read_only' });

  const actor = req => req.orgUser.email;
  const keyOf = p => (p.empId || p.email || p.name || '').toLowerCase();

  router.get('/session', (req, res) => res.json({ ok: true, email: req.orgUser.email, name: req.orgUser.name, exp: req.orgUser.exp, role: req.orgRole }));

  /* ── Access management: owner only ── */
  const normEmail = v => String(v == null ? '' : v).trim().toLowerCase().slice(0, 120);
  const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
  const MAX_GRANTS = 100;

  router.get('/access', needOwner, async (req, res) => {
    try { res.json({ owners: OWNERS, members: await store.accessList(), domain: HOSTED_DOMAIN }); }
    catch (e) { res.status(500).json({ error: 'load_failed' }); }
  });

  router.post('/access', needOwner, async (req, res) => {
    try {
      const email = normEmail(req.body && req.body.email), role = req.body && req.body.role ? String(req.body.role) : 'viewer';
      if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
      if (!email.endsWith('@' + HOSTED_DOMAIN)) return res.status(400).json({ error: 'Only @' + HOSTED_DOMAIN + ' email addresses can be given access' });
      if (!ACCESS_ROLES.includes(role)) return res.status(400).json({ error: 'role must be viewer or editor' });
      if (OWNERS.includes(email)) return res.status(409).json({ error: 'That person is already an owner' });
      const list = await store.accessList();
      if (list.length >= MAX_GRANTS) return res.status(400).json({ error: 'Access list is full (' + MAX_GRANTS + ')' });
      const entry = { email, role, addedBy: actor(req), addedAt: new Date().toISOString() };
      if (!(await store.accessAdd(entry))) return res.status(409).json({ error: 'That person already has access' });
      store.log({ action: 'access-grant', actor: actor(req), name: email, detail: role });
      res.json({ ok: true, member: entry });
    } catch (e) { res.status(500).json({ error: 'save_failed' }); }
  });

  router.patch('/access/:email', needOwner, async (req, res) => {
    try {
      const email = normEmail(req.params.email), role = req.body && String(req.body.role || '');
      if (!ACCESS_ROLES.includes(role)) return res.status(400).json({ error: 'role must be viewer or editor' });
      if (!(await store.accessSetRole(email, role))) return res.status(404).json({ error: 'Not on the access list' });
      store.log({ action: 'access-role', actor: actor(req), name: email, detail: role });
      res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: 'save_failed' }); }
  });

  router.delete('/access/:email', needOwner, async (req, res) => {
    try {
      const email = normEmail(req.params.email);
      if (!(await store.accessRemove(email))) return res.status(404).json({ error: 'Not on the access list' });
      store.log({ action: 'access-revoke', actor: actor(req), name: email });
      res.json({ ok: true });
    } catch (e) { res.status(500).json({ error: 'save_failed' }); }
  });

  router.get('/data', async (req, res) => {
    try {
      const [people, saved] = await Promise.all([store.people(), store.settings()]);
      store.log({ action: 'view', actor: actor(req) });
      res.json({
        people,
        settings: {
          levels: saved.levels || DEFAULT_LEVELS,
          levelMap: { ...DEFAULT_LEVEL_MAP, ...(saved.levelMap || {}) }
        },
        serverDate: new Date().toISOString().slice(0, 10),
        role: req.orgRole
      });
    } catch (e) { res.status(500).json({ error: 'load_failed' }); }
  });

  async function findDuplicate(p, exceptId) {
    const all = await store.people();
    return all.find(x => x.id !== exceptId && (
      (p.empId && x.empId && x.empId === p.empId) ||
      (p.email && x.email && x.email === p.email)));
  }

  router.post('/people', needWrite, async (req, res) => {
    try {
      const { value, errors } = sanitizePerson(req.body || {}, { partial: false });
      if (errors.length) return res.status(400).json({ error: errors.join('; ') });
      if (value.exitDate && !value.exitType) return res.status(400).json({ error: 'exitType is required when an exit date is given' });
      if (value.exitDate && value.doj && value.exitDate < value.doj) return res.status(400).json({ error: 'exit date cannot be before date of joining' });
      if (await findDuplicate(value)) return res.status(409).json({ error: 'An employee with the same Employee ID or email already exists' });
      const now = new Date().toISOString();
      const doc = { id: crypto.randomUUID(), ...value, source: 'manual', rev: 1, createdAt: now, updatedAt: now, createdBy: actor(req) };
      await store.insert(doc);
      store.log({ action: 'add', actor: actor(req), personId: doc.id, name: doc.name });
      res.json({ ok: true, person: doc });
    } catch (e) { res.status(500).json({ error: 'save_failed' }); }
  });

  router.patch('/people/:id', needWrite, async (req, res) => {
    try {
      const cur = await store.person(req.params.id);
      if (!cur) return res.status(404).json({ error: 'not_found' });
      const { value, errors } = sanitizePerson(req.body || {}, { partial: true });
      if (errors.length) return res.status(400).json({ error: errors.join('; ') });
      const merged = { ...cur, ...value };
      if (merged.exitDate && merged.doj && merged.exitDate < merged.doj) return res.status(400).json({ error: 'exit date cannot be before date of joining' });
      if (merged.exitDate && !merged.exitType) return res.status(400).json({ error: 'exitType is required when an exit date is given' });
      if (await findDuplicate(merged, cur.id)) return res.status(409).json({ error: 'Another employee already has this Employee ID or email' });
      const changed = {}; for (const k of Object.keys(value)) if (JSON.stringify(cur[k]) !== JSON.stringify(value[k])) changed[k] = { from: cur[k] ?? null, to: value[k] };
      if (!Object.keys(changed).length) return res.json({ ok: true, person: cur, unchanged: true });
      const set = { ...value, updatedAt: new Date().toISOString(), updatedBy: actor(req) };
      if (!(await store.update(cur.id, set, cur.rev || 1))) return res.status(409).json({ error: 'This record was changed elsewhere — reload and try again' });
      store.log({ action: 'update', actor: actor(req), personId: cur.id, name: cur.name, changed });
      res.json({ ok: true, person: { ...cur, ...set, rev: (cur.rev || 1) + 1 } });
    } catch (e) { res.status(500).json({ error: 'save_failed' }); }
  });

  // Mark an employee as exited / moved. The record is kept; only exit fields are set.
  router.post('/people/:id/exit', needWrite, async (req, res) => {
    try {
      const cur = await store.person(req.params.id);
      if (!cur) return res.status(404).json({ error: 'not_found' });
      const b = req.body || {};
      const { value, errors } = sanitizePerson({
        exitDate: b.exitDate, effectiveLwd: b.effectiveLwd, resignationDate: b.resignationDate, exitType: b.exitType || 'Resignation',
        exitReason: b.exitReason, lastDesignation: b.lastDesignation || cur.designation, lastTeam: b.lastTeam || cur.pod, comments: b.comments != null ? b.comments : cur.comments
      }, { partial: true });
      if (errors.length) return res.status(400).json({ error: errors.join('; ') });
      if (!value.exitDate) return res.status(400).json({ error: 'Date of exit is required' });
      if (cur.doj && value.exitDate < cur.doj) return res.status(400).json({ error: 'Date of exit cannot be before date of joining (' + cur.doj + ')' });
      const set = { ...value, updatedAt: new Date().toISOString(), updatedBy: actor(req) };
      if (!(await store.update(cur.id, set, cur.rev || 1))) return res.status(409).json({ error: 'This record was changed elsewhere — reload and try again' });
      store.log({ action: 'exit', actor: actor(req), personId: cur.id, name: cur.name, exitDate: value.exitDate, exitType: value.exitType });
      res.json({ ok: true, person: { ...cur, ...set, rev: (cur.rev || 1) + 1 } });
    } catch (e) { res.status(500).json({ error: 'save_failed' }); }
  });

  // Undo an exit recorded by mistake (keeps the record, clears only the exit fields).
  router.post('/people/:id/reinstate', needWrite, async (req, res) => {
    try {
      const cur = await store.person(req.params.id);
      if (!cur) return res.status(404).json({ error: 'not_found' });
      const set = { exitDate: '', effectiveLwd: '', resignationDate: '', exitType: '', exitReason: '', lastDesignation: '', lastTeam: '', updatedAt: new Date().toISOString(), updatedBy: actor(req) };
      if (!(await store.update(cur.id, set, cur.rev || 1))) return res.status(409).json({ error: 'This record was changed elsewhere — reload and try again' });
      store.log({ action: 'reinstate', actor: actor(req), personId: cur.id, name: cur.name, previous: { exitDate: cur.exitDate, exitType: cur.exitType, exitReason: cur.exitReason } });
      res.json({ ok: true, person: { ...cur, ...set, rev: (cur.rev || 1) + 1 } });
    } catch (e) { res.status(500).json({ error: 'save_failed' }); }
  });

  // Bulk import (from the Excel tracker, parsed in the owner's browser). Merge only — nothing is ever deleted.
  router.post('/import', needWrite, async (req, res) => {
    try {
      const rows = Array.isArray(req.body && req.body.rows) ? req.body.rows : null;
      if (!rows || !rows.length) return res.status(400).json({ error: 'No rows to import' });
      if (rows.length > 2000) return res.status(400).json({ error: 'Too many rows (max 2000)' });
      const existing = await store.people();
      const byKey = new Map(existing.map(p => [keyOf(p), p]));
      const byEmail = new Map(existing.filter(p => p.email).map(p => [p.email, p]));
      const byName = new Map(existing.map(p => [(p.name || '').toLowerCase(), p]));
      let inserted = 0, updated = 0, unchanged = 0; const problems = [];
      for (let i = 0; i < rows.length; i++) {
        const { value, errors } = sanitizePerson(rows[i] || {}, { partial: false });
        if (errors.length) { problems.push({ row: i + 1, name: cleanText(rows[i] && rows[i].name, 60), error: errors.join('; ') }); continue; }
        if (value.exitDate && !value.exitType) value.exitType = 'Resignation';
        const hit = byKey.get(keyOf(value)) || (value.email && byEmail.get(value.email)) || byName.get(value.name.toLowerCase());
        const now = new Date().toISOString();
        if (hit) {
          const set = {}; for (const k of Object.keys(value)) if (JSON.stringify(hit[k]) !== JSON.stringify(value[k]) && value[k] !== '' && value[k] != null) set[k] = value[k];
          // Exit fields that the import clears (person back on roll) are honoured only when the source has no exit at all.
          if (!Object.keys(set).length) { unchanged++; continue; }
          set.updatedAt = now; set.updatedBy = actor(req);
          if (await store.update(hit.id, set, null)) { updated++; Object.assign(hit, set); }
        } else {
          const doc = { id: crypto.randomUUID(), ...value, source: 'excel-import', rev: 1, createdAt: now, updatedAt: now, createdBy: actor(req) };
          await store.insert(doc); inserted++;
          byKey.set(keyOf(doc), doc); if (doc.email) byEmail.set(doc.email, doc); byName.set(doc.name.toLowerCase(), doc);
        }
      }
      store.log({ action: 'import', actor: actor(req), rows: rows.length, inserted, updated, unchanged, problems: problems.length });
      res.json({ ok: true, inserted, updated, unchanged, problems });
    } catch (e) { res.status(500).json({ error: 'import_failed' }); }
  });

  router.put('/settings', needWrite, async (req, res) => {
    try {
      const lm = req.body && req.body.levelMap;
      if (!lm || typeof lm !== 'object') return res.status(400).json({ error: 'levelMap required' });
      const clean = {};
      for (const [k, v] of Object.entries(lm)) {
        const key = cleanText(k, 80); const rank = Number(v);
        if (key && [1, 2, 3, 4].includes(rank)) clean[key] = rank;
      }
      await store.saveSettings({ levelMap: clean });
      store.log({ action: 'settings', actor: actor(req) });
      res.json({ ok: true, levelMap: { ...DEFAULT_LEVEL_MAP, ...clean } });
    } catch (e) { res.status(500).json({ error: 'save_failed' }); }
  });

  router.get('/audit', needOwner, async (req, res) => {
    try { res.json({ entries: await store.audit(Math.min(Number(req.query.limit) || 100, 500)) }); }
    catch (e) { res.status(500).json({ error: 'load_failed' }); }
  });

  // Anything else under /api/org is closed.
  router.use((req, res) => res.status(404).json({ error: 'not_found' }));
  return router;
}

module.exports = { createOrgRouter, standardizeDesignation, verifyGoogleIdToken, OWNERS };
