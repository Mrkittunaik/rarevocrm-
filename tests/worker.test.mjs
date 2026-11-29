// node --no-warnings tests/worker.test.mjs  (Node 22+)
// Runs cloudflare/worker.mjs's Durable Object against node:sqlite, then the same API test as the Node server.
import { DatabaseSync } from 'node:sqlite';
import { CrmStore } from '../cloudflare/worker.mjs';
const sqldb = new DatabaseSync(':memory:'), kv = new Map();
const sql = { exec(q, ...a) { const st = sqldb.prepare(q); if (/^\s*(SELECT)/i.test(q)) { const rows = st.all(...a); return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() }; } st.run(...a); return { toArray: () => [], [Symbol.iterator]: () => [][Symbol.iterator]() }; } };
const state = { storage: { sql, transactionSync: f => { sqldb.exec('BEGIN'); try { f(); sqldb.exec('COMMIT'); } catch (e) { sqldb.exec('ROLLBACK'); throw e; } }, get: async k => Array.isArray(k) ? new Map() : kv.get(k), put: async (k, v) => kv.set(k, v), delete: async () => {} } };
const store = new CrmStore(state, { ADMIN_PASSWORD: 'admin123', ADMIN_USERNAME: 'admin' });
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const jar = {};
async function call(who, m, p, b, hdr) {
  const r = await store.fetch(new Request('https://crm.example.com/api' + p, { method: m, headers: { 'Content-Type': 'application/json', ...(jar[who] ? { Cookie: jar[who] } : {}), ...(hdr || {}) }, body: b ? JSON.stringify(b) : undefined }));
  const sc = r.headers.get('set-cookie'); if (sc) jar[who] = sc.split(';')[0];
  return { s: r.status, j: await r.json().catch(() => ({})), sc };
}
const l = await call('a', 'POST', '/login', { login: 'admin', password: 'admin123' });
ok(l.s === 200 && /Secure/.test(l.sc) && /HttpOnly/.test(l.sc), 'worker login + Secure cookie on https');
const biz = (await call('a', 'POST', '/businesses', { name: 'Test Biz' })).j.business;
const u = await call('a', 'POST', '/users', { name: 'Tess Owner', role: 'owner', businessId: biz.id, password: 'pass12345' }); ok(u.s === 200, 'create owner');
const sh = (await call('a', 'GET', '/bootstrap')).j.sheets.find(s => s.businessId === biz.id);
const bulk = await call('a', 'POST', '/rows/bulk', { sheetId: sh.id, rows: Array.from({ length: 3000 }, (_, i) => ({ name: 'W' + i, phone: '98' + String(10000000 + i) })) });
ok(bulk.j.rows.length === 3000, 'bulk insert 3000 rows');
ok(sqldb.prepare('SELECT COUNT(*) n FROM recs').get().n === 3000, 'rows persisted to SQLite (one row per record)');
ok(Object.keys(store.db.sessions).every(k => k.startsWith('h:')), 'session tokens stored hashed');
for (let i = 0; i < 5; i++) await call('x', 'POST', '/login', { login: u.j.username, password: 'bad' });
ok((await call('x', 'POST', '/login', { login: u.j.username, password: 'pass12345' })).s === 429, 'lockout in worker');
const o = await call('o', 'POST', '/login', { login: 'admin', password: 'admin123' });
const rs = await call('a', 'POST', `/users/${u.j.id}/credentials`, { action: 'reset' }); ok(/^\w{4}-\w{4}-\w{4}$/.test(rs.j.password), 'reset in worker');
ok((await call('a', 'POST', '/rows', { sheetId: sh.id, name: 'x' }, { Origin: 'https://evil.com' })).s === 403, 'CSRF origin check in worker');
ok((await call('a', 'DELETE', '/businesses/' + biz.id, { confirm: 'nope' })).s === 400, 'delete confirm body read in worker');
const st = await call('a', 'GET', '/stats'); ok(st.j.leads === 3000, 'stats in worker');
// restart the Durable Object from storage: data survives
const store2 = new CrmStore(state, { ADMIN_PASSWORD: 'admin123' }); await store2.load();
ok(store2.db.rows.length === 3000 && store2.db.businesses.length === 1, 'data reloads from SQLite after restart');
console.log(`worker: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
