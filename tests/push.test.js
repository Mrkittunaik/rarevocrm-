// Google Sheets extension (Apps Script push) tests, in-process on throw-away data: node tests/push.test.js
const path = require('path');
const { createCore } = require(path.join(__dirname, '..', 'public/js/core.js'));
let pass = 0, fail = 0; const out = [];
const ok = (c, m) => { if (c) pass++; else { fail++; out.push('FAIL: ' + m); } };
(async () => {
  const db = {}; const core = createCore(db, {});
  db.users.push({ id: 'u_admin', name: 'Admin', username: 'admin', role: 'super', businessId: '' });
  const as = u => (m, p, b) => core.handle(m, p, b, u), A = as(db.users[0]);
  const b = (await A('POST', '/businesses', { name: 'Varrun Bags' })).body.business;
  const sh = (await A('POST', '/sheets', { businessId: b.id, name: 'Leads', columns: [{ name: 'City', type: 'text' }] })).body;
  const owner = (await A('POST', '/users', { name: 'Ravi', role: 'owner', businessId: b.id })).body, mgr = (await A('POST', '/users', { name: 'Maya', role: 'manager', businessId: b.id })).body;
  const O = as(db.users.find(u => u.id === owner.id)), M = as(db.users.find(u => u.id === mgr.id));
  ok((await M('POST', `/businesses/${b.id}/pushkey`, {})).status === 403, 'only the business admin gets the extension key');
  const key = (await O('POST', `/businesses/${b.id}/pushkey`, {})).body.key; ok(/^pk_/.test(key), 'key issued');
  const push = body => { try { return { s: 200, j: core.pushHook(key, body) }; } catch (e) { return { s: e.status, j: { error: e.message } }; } };
  let e; try { core.pushHook('pk_wrong', { ssId: 'x', tabs: [{}] }); } catch (x) { e = x; } ok(e && e.status === 401, 'wrong key refused');
  const H = ['Client', 'WhatsApp No', 'City', 'CRM ID'];
  // first push: full tab, two tabs in one file
  let r = push({ ssId: 'SS1', ssName: 'Website leads', url: 'https://docs.google.com/spreadsheets/d/SS1/edit', tabs: [
    { gid: '0', name: 'Form', full: true, heads: H, rows: [['Rahul', '9876543210', 'Hyderabad', 'a1'], ['Priya', '9123456780', 'Pune', 'a2']] },
    { gid: '55', name: 'Walk-ins', full: true, heads: ['Name', 'Phone', 'CRM ID'], rows: [['Ravi', '9000000001', 'b1']] }] });
  ok(r.s === 200 && r.j.tabs.length === 2, 'push accepted');
  const src1 = db.sources.find(s => s.ssId === 'SS1' && s.gid === '0'), src2 = db.sources.find(s => s.gid === '55');
  ok(src1 && src2 && src1.ws === 'Form' && src2.ws === 'Walk-ins', 'each tab becomes its own source');
  ok(!src1.heads.includes('CRM ID') && src1.rows[0].rid === 'a1', 'CRM ID column is the row id, not data');
  ok(r.j.tabs[0].waiting === 2 && db.rows.length === 0, 'rows wait until the tab is confirmed');
  // connect + confirm tab 1 by hand
  await O('PUT', `/sources/${src1.id}`, { sheetId: sh.id, map: { Client: 'name', 'WhatsApp No': 'phone', City: 'd:' + sh.columns[0].id } });
  ok((await O('POST', `/sources/${src1.id}/confirm`)).status === 200, 'tab confirmed');
  const im = await O('POST', `/sources/${src1.id}/import`, { mode: 'update', confirm: true });
  ok(im.status === 200 && db.rows.length === 2, 'queued rows imported after confirming');
  ok((await O('GET', `/sources/${src1.id}`)).body.queue === 0, 'queue cleared');
  // instant edit: one changed row + one new row
  r = push({ ssId: 'SS1', tabs: [{ gid: '0', name: 'Form', heads: H, rows: [['Rahul Kumar', '9876543210', 'Hyderabad', 'a1'], ['Neha', '9555555555', 'Delhi', 'a3']] }] });
  ok(r.j.tabs[0].added === 1 && r.j.tabs[0].updated === 1, 'edit updates the lead, new row adds a lead instantly: ' + JSON.stringify(r.j));
  ok(db.rows.find(x => x.src && x.src.rid === 'g:a1').name === 'Rahul Kumar' && db.rows.length === 3, 'master sheet updated');
  // CRM-only work is not touched
  const rahul = db.rows.find(x => x.src && x.src.rid === 'g:a1'); await O('PUT', '/rows/' + rahul.id, { status: 'Won' });
  push({ ssId: 'SS1', tabs: [{ gid: '0', name: 'Form', heads: H, rows: [['Rahul Kumar', '9876543210', 'Secunderabad', 'a1']] }] });
  ok(rahul.status === 'Won' && rahul.data[sh.columns[0].id] === 'Secunderabad', 'CRM status kept, connected column updated');
  // same row sent again: no duplicate
  push({ ssId: 'SS1', tabs: [{ gid: '0', name: 'Form', heads: H, rows: [['Rahul Kumar', '9876543210', 'Secunderabad', 'a1']] }] });
  ok(db.rows.length === 3, 'repeat push does not duplicate');
  // deleted row: lead kept, marked
  r = push({ ssId: 'SS1', tabs: [{ gid: '0', name: 'Form', heads: H, rows: [], deleted: ['a2'] }] });
  const priya = db.rows.find(x => x.src && x.src.rid === 'g:a2');
  ok(priya && priya.src.gone, 'deleted row: lead kept and marked deleted in sheet');
  // new column: partial push asks for a full push, full push removes confirmation and queues
  r = push({ ssId: 'SS1', tabs: [{ gid: '0', name: 'Form', heads: [...H.slice(0, 3), 'Budget', 'CRM ID'], rows: [['Rahul Kumar', '9876543210', 'Secunderabad', '10k', 'a1']] }] });
  ok(r.j.tabs[0].needFull, 'heading change asks the script for a full send');
  r = push({ ssId: 'SS1', tabs: [{ gid: '0', name: 'Form', full: true, heads: [...H.slice(0, 3), 'Budget', 'CRM ID'], rows: [['Rahul Kumar', '9876543210', 'Secunderabad', '10k', 'a1'], ['Neha', '9555555555', 'Delhi', '', 'a3'], ['New Guy', '9666666666', 'Goa', '', 'a4']] }] });
  ok(r.j.tabs[0].waiting >= 1 && db.rows.length === 3, 'after a column change, changed rows wait (nothing imported with old connections)');
  const st = (await O('GET', `/sources/${src1.id}`)).body; ok(st.pending.added.includes('Budget') && !st.confirmed, 'new column found, tab needs confirming again');
  await O('PUT', `/sources/${src1.id}`, { extra: { Budget: 'keep' } }); await O('POST', `/sources/${src1.id}/confirm`);
  await O('POST', `/sources/${src1.id}/import`, { mode: 'update', confirm: true });
  ok(db.rows.length === 4, 'after re-confirming, waiting rows go in');
  // paused source ignores pushes
  await O('PUT', `/sources/${src2.id}`, { status: 'paused' });
  r = push({ ssId: 'SS1', tabs: [{ gid: '55', name: 'Walk-ins', full: true, heads: ['Name', 'Phone', 'CRM ID'], rows: [['Ravi', '9000000001', 'b1'], ['X', '9000000002', 'b2']] }] });
  ok(r.j.tabs[0].paused, 'paused tab ignores pushes');
  // undo of a deletion by the person who deleted (sheet undo)
  const row0 = db.rows[0]; await M('POST', '/rows/batch', { ids: [row0.id], action: 'delete' }).catch(() => {});
  await O('POST', '/rows/batch', { ids: [row0.id], action: 'delete' });
  const rs = await O('POST', '/trash/restore', { rowIds: [row0.id] }); ok(rs.status === 200 && rs.body.rows.length === 1, 'deleted row restored by row id (undo)');
  console.log(out.join('\n')); console.log(`push: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
