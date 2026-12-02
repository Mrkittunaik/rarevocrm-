/* RAREVO CRM on Cloudflare Workers (free plan).
   - Static files (public/) are served by Workers Static Assets.
   - /api/* goes to one Durable Object ("main") that holds the whole CRM database and saves it to its SQLite storage.
   - Same data rules as the Node server (public/js/core.js), same API, same front end. */
import RC from '../public/js/core.js';
import integrations from '../server/integrations.js';

const { createCore } = RC;
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const rand = n => hex(crypto.getRandomValues(new Uint8Array(n)));

/* ---------- password hashing (PBKDF2-SHA256, Web Crypto) ---------- */
const ITER = 100000;
async function pbkdf2(pw, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(pw)), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: ITER }, key, 256));
}
async function hash(pw) { const salt = rand(16); return `pbkdf2$${salt}$${await pbkdf2(pw, salt)}`; }
async function check(pw, stored) {
  if (!stored || !String(stored).startsWith('pbkdf2$')) return false;
  const [, salt, h] = stored.split('$'), x = await pbkdf2(pw, salt);
  if (x.length !== h.length) return false;
  let d = 0; for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ h.charCodeAt(i);
  return d === 0;
}

/* ---------- helpers ---------- */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
function send(status, body, headers) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}) });
}
const cookies = req => Object.fromEntries((req.headers.get('Cookie') || '').split(';').map(s => s.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
async function readBody(req) {
  const t = await req.text(); if (!t) return {};
  if (t.length > 40 * 1024 * 1024) throw new Error('Upload too large (max 40 MB)');
  try { return JSON.parse(t); } catch {}
  if (t.includes('=')) { const o = {}; for (const [k, v] of new URLSearchParams(t)) o[k] = k in o ? [].concat(o[k], v) : v; return o; }
  throw new Error('Invalid request body');
}

/* login protection (5 wrong tries = 15 min lock), sessions and impersonation live in core.auth (public/js/core.js) */
// tiny fingerprint of a string (keeps memory low: we remember this instead of a full copy of every record)
const fp = t => { let h = 2166136261 >>> 0, h2 = 0; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); h = Math.imul(h ^ c, 16777619) >>> 0; h2 = (h2 * 31 + c) | 0; } return t.length.toString(36) + ':' + h.toString(36) + ':' + (h2 >>> 0).toString(36); };
const CHUNK = 400000; // characters per stored piece (stays under the 2 MB value limit)

/* ---------- the database lives in this Durable Object ---------- */
export class CrmStore {
  constructor(state, env) { this.state = state; this.env = env; this.db = null; this.core = null; this.dirty = false; this.hits = new Map(); }

  /* Storage: SQLite database inside this Durable Object.
     - every record is its own row in table "recs" (only changed records are written on each save)
     - everything else (businesses, users, sheets, settings, logs) is stored in table "kv" in pieces
     Old single-blob saves ("db:0..n") are migrated automatically on first start. */
  sqlInit() {
    const sql = this.state.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS recs (id TEXT PRIMARY KEY, bid TEXT, sid TEXT, j TEXT NOT NULL)');
    sql.exec('CREATE INDEX IF NOT EXISTS recs_bid ON recs(bid)');
    sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    return sql;
  }
  async load() {
    if (this.db) return;
    const sql = this.sqlInit(), st = this.state.storage;
    let db = null;
    const kvN = sql.exec("SELECT v FROM kv WHERE k = 'meta:n'").toArray()[0];
    if (kvN) {
      const n = +kvN.v, parts = sql.exec("SELECT k, v FROM kv WHERE k LIKE 'meta:%' AND k != 'meta:n'").toArray(), map = new Map(parts.map(x => [x.k, x.v]));
      db = JSON.parse(Array.from({ length: n }, (_, i) => map.get('meta:' + i) || '').join('') || '{}');
      const tn = sql.exec("SELECT v FROM kv WHERE k = 'trash:n'").toArray()[0];
      if (tn) { const tps = sql.exec("SELECT k, v FROM kv WHERE k LIKE 'trash:%' AND k != 'trash:n'").toArray(), tm = new Map(tps.map(x => [x.k, x.v])); const tt = Array.from({ length: +tn.v }, (_, i) => tm.get('trash:' + i) || '').join(''); try { db.trash = JSON.parse(tt || '[]'); this.savedTrash = fp(tt); } catch (e) {} }
      db.rows = []; this.saved = new Map();
      for (const r of sql.exec('SELECT id, j FROM recs')) { db.rows.push(JSON.parse(r.j)); this.saved.set(r.id, fp(r.j)); }
      // keep deleted rows small in memory: newest 8,000, short history only
      if (Array.isArray(db.trash) && (db.trash.length > 8000 || db.trash.some(t => t.row && Array.isArray(t.row.log) && t.row.log.length > 3))) { db.trash = db.trash.slice(0, 8000); db.trash.forEach(t => { if (t.row && Array.isArray(t.row.log) && t.row.log.length > 3) t.row.log = t.row.log.slice(0, 3); }); this.dirty = true; }
    } else {
      const n = (await st.get('db:n')) || 0; let txt = '';
      if (n) { const keys = Array.from({ length: n }, (_, i) => 'db:' + i); const m = await st.get(keys); txt = keys.map(k => m.get(k) || '').join(''); }
      db = txt ? JSON.parse(txt) : {}; this.saved = new Map(); this.migrate = n;
      this.dirty = true;
    }
    this.db = db;
    this.core = createCore(this.db, {
      save: () => { this.dirty = true; }, integrations, hash, check, ms: { id: this.env.MS_CLIENT_ID || '', secret: this.env.MS_CLIENT_SECRET || '' },
      randBytes: n => crypto.getRandomValues(new Uint8Array(n)), newSid: () => rand(32),
      sidKey: async raw => hex(await crypto.subtle.digest('SHA-256', enc.encode(String(raw)))),   // session tokens are stored hashed
      listGates: this.env.LOGIN_BUSINESS_LIST !== 'off'
    });
    this.db.sessions = this.db.sessions || {};
    if (!this.db.users.length) {
      const email = String(this.env.ADMIN_EMAIL || 'admin@rarevo.local').toLowerCase();
      this.db.users.push({ id: 'u_admin', name: this.env.ADMIN_NAME || 'Admin', username: String(this.env.ADMIN_USERNAME || 'admin').toLowerCase(), email, role: 'super', businessId: '', password: await hash(this.env.ADMIN_PASSWORD || 'admin123'), createdAt: Date.now() });
      this.dirty = true;
    }
  }
  async persist() {
    if (!this.dirty) return; this.dirty = false;
    const sql = this.state.storage.sql, st = this.state.storage, rows = this.db.rows || [], seen = new Set();
    st.transactionSync(() => {
      for (const r of rows) {
        const j = JSON.stringify(r), f = fp(j); seen.add(r.id);
        if (this.saved.get(r.id) !== f) { sql.exec('INSERT OR REPLACE INTO recs (id, bid, sid, j) VALUES (?, ?, ?, ?)', r.id, r.businessId || '', r.sheetId || '', j); this.saved.set(r.id, f); }
      }
      for (const id of [...this.saved.keys()]) if (!seen.has(id)) { sql.exec('DELETE FROM recs WHERE id = ?', id); this.saved.delete(id); }
      // deleted rows (trash) are big and rarely change, so they are stored apart and only rewritten when they change
      const tt = JSON.stringify(this.db.trash || []), tf = fp(tt);
      if (tf !== this.savedTrash) { const tp = []; for (let i = 0; i < tt.length; i += CHUNK) tp.push(tt.slice(i, i + CHUNK));
        sql.exec("DELETE FROM kv WHERE k LIKE 'trash:%'"); tp.forEach((p, i) => sql.exec('INSERT INTO kv (k, v) VALUES (?, ?)', 'trash:' + i, p)); sql.exec("INSERT INTO kv (k, v) VALUES ('trash:n', ?)", String(tp.length)); this.savedTrash = tf; }
      const meta = { ...this.db, rows: undefined, trash: undefined }, txt = JSON.stringify(meta), parts = [];
      for (let i = 0; i < txt.length; i += CHUNK) parts.push(txt.slice(i, i + CHUNK));
      const mf = fp(txt); if (mf !== this.savedMeta) {
        sql.exec("DELETE FROM kv WHERE k LIKE 'meta:%'");
        parts.forEach((p, i) => sql.exec('INSERT INTO kv (k, v) VALUES (?, ?)', 'meta:' + i, p));
        sql.exec("INSERT INTO kv (k, v) VALUES ('meta:n', ?)", String(parts.length)); this.savedMeta = mf;
      }
    });
    if (this.migrate) { const n = this.migrate; this.migrate = 0; await st.delete(['db:n', ...Array.from({ length: n }, (_, i) => 'db:' + i)].slice(0, 128)); }
  }
  limit(req) {
    const ip = req.headers.get('CF-Connecting-IP') || 'x', k = ip + ':' + Math.floor(Date.now() / 60000), n = (this.hits.get(k) || 0) + 1;
    this.hits.set(k, n); if (this.hits.size > 5000) this.hits.clear(); return n <= 120;
  }

  async fetch(req) {
    await this.load();
    let res;
    try { res = await this.api(req); }
    catch (e) { res = send(e.status || 400, { error: e.message || 'Error' }); }
    try { await this.persist(); } catch (e) { return send(500, { error: 'Could not save: ' + e.message }); }
    return res;
  }

  async api(req) {
    const url = new URL(req.url), method = req.method, p = url.pathname.replace(/^\/api/, '') || '/';
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    const db = this.db, core = this.core;
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (p === '/health') return send(200, { ok: true, mode: 'server', app: 'rarevo-crm', host: 'cloudflare', version: '10.37' });
    if (p === '/__cron') return this.autosync();
    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? await readBody(req) : {};

    // public intake (website plugin, embed.js, forms)
    let m;
    if ((m = p.match(/^\/collect\/([\w-]+)(?:\/bulk)?$/)) || (m = p.match(/^\/forms\/([\w-]+)\/(public|submit)$/))) {
      if (!this.limit(req)) return send(429, { error: 'Too many requests, try again in a minute' }, CORS);
      try {
        if (p.startsWith('/collect/')) {
          if (body._hp) return send(200, { ok: true }, CORS);
          const ref = req.headers.get('Referer') || '';
          let payload = body;
          if (!body.items && !body.fields) { const f = { ...body }; delete f._page; delete f._form; delete f._title; payload = { fields: f, page: body._page || ref, form: body._form || '' }; }
          if (Array.isArray(payload.items)) payload.items.forEach(it => { if (!it.page) it.page = ref; }); else if (!payload.page) payload.page = ref;
          return send(200, core.collect(m[1], payload), CORS);
        }
        if (m[2] === 'public' && method === 'GET') return send(200, core.publicForm(m[1]), CORS);
        if (m[2] === 'submit' && method === 'POST') { if (body._hp) return send(200, { ok: true }, CORS); return send(200, core.publicSubmit(m[1], body.values || {}, { page: body.page || req.headers.get('Referer') || '' }), CORS); }
      } catch (e) { return send(e.status || 400, { error: e.message }, CORS); }
    }
    if ((m = p.match(/^\/push\/([\w-]+)$/)) && method === 'POST') {
      if (!this.limit(req)) return send(429, { error: 'Too many requests, try again in a minute' }, CORS);
      try { const out = core.pushHook(m[1], body); this.dirty = true; return send(200, out, CORS); }
      catch (e) { return send(e.status || 400, { error: e.message }, CORS); }
    }
    if ((m = p.match(/^\/live\/([\w-]+)$/))) {
      if (!this.limit(req)) return send(429, { error: 'Too many requests, try again in a minute' }, CORS);
      try { const out = await core.liveHook(m[1], body); this.dirty = true; return send(200, out, CORS); }
      catch (e) { this.dirty = true; return send(e.status || 400, { error: e.message }, CORS); }
    }
    if (p === '/ms/callback' && method === 'GET') {
      const q = url.searchParams;
      try { if (q.get('error')) throw new Error(q.get('error_description') || q.get('error')); const r = await core.msCallback(q.get('code') || '', q.get('state') || ''); this.dirty = true; return Response.redirect(r.redirect, 302); }
      catch (e) { return new Response(`<!doctype html><meta charset="utf-8"><title>Excel</title><body style="font-family:sans-serif;padding:40px"><h2>Could not connect Excel</h2><p>${String(e.message).replace(/[<>&]/g, '')}</p><p><a href="/">Back to the CRM</a></p>`, { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } }); }
    }
    if (p.startsWith('/gate/') && method === 'GET') {
      const b = db.businesses.find(x => x.slug === decodeURIComponent(p.slice(6)));
      return b ? send(200, { name: b.name, color: b.color, industry: b.industry, slug: b.slug, logo: b.logo || '', brand: { logo: (db.brand || {}).logo || '', name: (db.brand || {}).name || 'RAREVO' } }) : send(404, { error: 'Unknown business link' });
    }
    const sidNow = cookies(req).sid || '';
    const a = await core.auth({ method, path: p, body, sid: sidNow, ip: String(req.headers.get('CF-Connecting-IP') || ''), ua: req.headers.get('User-Agent') || '', secure: url.protocol === 'https:', origin: req.headers.get('Origin') || '', host: url.host });
    if (a.status) { this.dirty = true; return send(a.status, a.body, a.cookie ? { 'Set-Cookie': a.cookie } : null); }
    const me = a.me;
    const out = await core.handle(method, p + url.search, body, me);
    if (p === '/bootstrap' && out.status === 200 && a.viewingAs) out.body.viewingAs = a.viewingAs;
    if (method !== 'GET') this.dirty = true;
    return send(out.status, out.body);
  }

  async autosync() {
    const system = { id: 'system', name: 'Auto-sync', role: 'super', businessId: '' }, d = t => new Date(t).toISOString().slice(0, 10);
    let n = 0;
    for (const b of this.db.businesses) {
      if (b.status === 'paused') continue;
      if (b.rarevo && b.rarevo.key) { await this.core.handle('POST', `/businesses/${b.id}/rarevo/sync`, {}, system).catch(() => {}); n++; }
      if (b.meta && b.meta.token) { await this.core.handle('POST', `/businesses/${b.id}/meta/sync-spend`, { since: d(Date.now() - 6 * 864e5), until: d(Date.now()) }, system).catch(() => {}); n++; }
    }
    for (const sh of this.db.sheets) if (sh.live && sh.live.url && sh.live.on !== false) { await this.core.handle('POST', `/sheets/${sh.id}/live/sync`, {}, system).catch(() => {}); n++; }
    for (const so of (this.db.sources || [])) if (so.type === 'gsheet' && so.url && so.status === 'connected') { await this.core.handle('POST', `/sources/${so.id}/sync`, {}, system).catch(() => {}); n++; }
    for (const sh of this.db.sheets) if (sh.ms && sh.ms.item && sh.ms.auto !== false) { await this.core.handle('POST', `/sheets/${sh.id}/ms/sync`, {}, system).catch(() => {}); n++; }
    this.dirty = true;
    return send(200, { ok: true, synced: n });
  }
}

/* ---------- entry: static files or API ---------- */
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const lg = url.pathname.match(/^\/(?:login|client)\/([\w-]+)\/?$/);
    if (lg) return Response.redirect(url.origin + '/#/login/' + lg[1], 302);
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/__cron') return send(404, { error: 'Not found' });
      return env.CRM.get(env.CRM.idFromName('main')).fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(env.CRM.get(env.CRM.idFromName('main')).fetch('https://internal/api/__cron', { method: 'POST' }));
  }
};
