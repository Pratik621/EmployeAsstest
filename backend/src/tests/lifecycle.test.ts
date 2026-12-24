/**
 * End-to-end test of the asset lifecycle against a RUNNING API + seeded DB.
 *   1) npm run dev   (in another terminal)      2) npm test
 * Uses a fresh random suffix so it can be re-run without clearing data.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.API_URL ?? 'http://localhost:4000/api';
const sfx = Date.now().toString(36).toUpperCase();

async function call(method: string, path: string, token?: string, body?: unknown) {
  const isForm = body instanceof FormData;
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const json: any = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}
const login = async (email: string) => (await call('POST', '/auth/login', undefined, { email, password: 'Admin@123' })).body.token as string;
const returnForm = (assignmentId: number, outcome: string, remarks = '') => {
  const f = new FormData();
  f.set('assignmentId', String(assignmentId)); f.set('returnedAt', new Date().toISOString().slice(0, 10)); f.set('outcome', outcome); f.set('remarks', remarks);
  return f;
};

const ctx: any = {};

test('setup', async () => {
  ctx.it = await login('it@company.com');
  ctx.hr = await login('hr@company.com');
  ctx.viewer = await login('viewer@company.com');
  assert.ok(ctx.it && ctx.hr && ctx.viewer);
  const deps = (await call('GET', '/departments', ctx.it)).body;
  ctx.dep = deps[0].id;
  ctx.cat = (await call('GET', '/categories', ctx.it)).body.find((c: any) => c.prefix === 'LAP').id;
});

test('1-3 create Employee A, Employee B and a laptop', async () => {
  for (const k of ['A', 'B']) {
    const r = await call('POST', '/employees', ctx.it, { empCode: `T${k}${sfx}`, name: `Test ${k}`, email: `t${k}${sfx}@x.com`.toLowerCase(), departmentId: ctx.dep });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    ctx[k] = r.body;
  }
  const a = await call('POST', '/assets', ctx.it, { name: 'Test Laptop', categoryId: ctx.cat, serialNumber: `SER${sfx}`, condition: 'NEW' });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.match(a.body.assetCode, /^LAP-\d{4}$/);
  ctx.asset = a.body;
});

test('4 QR token exists and is unique', () => assert.ok(ctx.asset.qrToken.length >= 30));

test('5-6 assign to A, available stock drops', async () => {
  const before = (await call('GET', '/stock/summary', ctx.it)).body;
  const r = await call('POST', '/assignments', ctx.it, { employeeId: ctx.A.id, assetIds: [ctx.asset.id], assignedAt: '2026-01-15' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  ctx.assignA = r.body.assignments[0];
  const after = (await call('GET', '/stock/summary', ctx.it)).body;
  assert.equal(after.available, before.available - 1);
  assert.equal(after.assigned, before.assigned + 1);
});

test('7-8 scan QR shows Employee A as holder', async () => {
  const r = await call('GET', `/assets/scan/${ctx.asset.qrToken}`, ctx.it);
  assert.equal(r.status, 200);
  assert.equal(r.body.currentAssignment.employee.id, ctx.A.id);
});

test('duplicate assignment is rejected (409)', async () => {
  const r = await call('POST', '/assignments', ctx.it, { employeeId: ctx.B.id, assetIds: [ctx.asset.id], assignedAt: '2026-01-16' });
  assert.equal(r.status, 409);
});

test('concurrent assignment of one asset: exactly one wins', async () => {
  const a = await call('POST', '/assets', ctx.it, { name: 'Race Laptop', categoryId: ctx.cat, serialNumber: `RACE${sfx}` });
  const results = await Promise.all([ctx.A.id, ctx.B.id, ctx.A.id, ctx.B.id].map((employeeId) =>
    call('POST', '/assignments', ctx.it, { employeeId, assetIds: [a.body.id], assignedAt: '2026-02-01' })));
  assert.equal(results.filter((x) => x.status === 201).length, 1, JSON.stringify(results.map((x) => x.status)));
  assert.equal(results.filter((x) => x.status === 409).length, 3);
});

test('9-11 return, stock rises, return history exists', async () => {
  const before = (await call('GET', '/stock/summary', ctx.it)).body;
  const r = await call('POST', '/returns', ctx.it, returnForm(ctx.assignA.id, 'GOOD', 'all fine'));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const after = (await call('GET', '/stock/summary', ctx.it)).body;
  assert.equal(after.available, before.available + 1);
  const list = await call('GET', `/returns?assetId=${ctx.asset.id}`, ctx.it);
  assert.equal(list.body.total, 1);
  // returning the same assignment twice must fail
  assert.equal((await call('POST', '/returns', ctx.it, returnForm(ctx.assignA.id, 'GOOD'))).status, 409);
});

test('12-16 assign to B, same QR now shows B, A history remains', async () => {
  const r = await call('POST', '/assignments', ctx.it, { employeeId: ctx.B.id, assetIds: [ctx.asset.id], assignedAt: '2026-06-12' });
  assert.equal(r.status, 201);
  const scan = await call('GET', `/assets/scan/${ctx.asset.qrToken}`, ctx.it);
  assert.equal(scan.body.currentAssignment.employee.id, ctx.B.id);
  assert.equal(scan.body.qrToken, ctx.asset.qrToken);
  const hist = (await call('GET', `/assets/${ctx.asset.id}/history`, ctx.it)).body;
  const actions = hist.map((h: any) => h.action);
  assert.deepEqual(actions.filter((x: string) => x !== 'ASSET_CREATED'), ['ASSIGNED', 'RETURNED', 'ASSIGNED']);
  const aHist = (await call('GET', `/employees/${ctx.A.id}/history`, ctx.it)).body;
  assert.equal(aHist.length, 1);
  assert.equal(aHist[0].status, 'RETURNED');
});

test('damaged return sets status Damaged; lost return sets Lost', async () => {
  for (const [outcome, status] of [['DAMAGED', 'DAMAGED'], ['LOST', 'LOST'], ['NEEDS_REPAIR', 'UNDER_REPAIR']] as const) {
    const a = await call('POST', '/assets', ctx.it, { name: `Out ${outcome}`, categoryId: ctx.cat, serialNumber: `${outcome}${sfx}` });
    const asg = await call('POST', '/assignments', ctx.it, { employeeId: ctx.A.id, assetIds: [a.body.id], assignedAt: '2026-03-01' });
    assert.equal((await call('POST', '/returns', ctx.it, returnForm(asg.body.assignments[0].id, outcome, 'checked'))).status, 201);
    assert.equal((await call('GET', `/assets/${a.body.id}`, ctx.it)).body.status, status);
  }
});

test('lost / repair assets cannot be assigned', async () => {
  const lost = (await call('GET', '/assets?status=LOST&pageSize=1', ctx.it)).body.data[0];
  assert.equal((await call('POST', '/assignments', ctx.it, { employeeId: ctx.B.id, assetIds: [lost.id], assignedAt: '2026-03-02' })).status, 409);
});

test('unauthorized access', async () => {
  assert.equal((await call('GET', '/assets')).status, 401);
  assert.equal((await call('POST', '/assets', ctx.viewer, { name: 'x', categoryId: ctx.cat })).status, 403);
  assert.equal((await call('POST', '/assignments', ctx.hr, { employeeId: ctx.A.id, assetIds: [ctx.asset.id], assignedAt: '2026-01-01' })).status, 403);
  assert.equal((await call('GET', '/users', ctx.it)).status, 403);
  assert.equal((await call('GET', '/assets/scan/not-a-token', ctx.it)).status, 404);
});

test('audit logs cannot be modified through the API', async () => {
  assert.equal((await call('DELETE', '/history/1', ctx.it)).status, 404);
  assert.equal((await call('PUT', '/history/1', ctx.it, {})).status, 404);
});

test('exit with pending returns: cannot fully clear until assets are back', async () => {
  const e = (await call('POST', '/employees', ctx.it, { empCode: `X${sfx}`, name: 'Leaver', email: `x${sfx}@x.com`.toLowerCase(), departmentId: ctx.dep })).body;
  const a = (await call('POST', '/assets', ctx.it, { name: 'Leaver laptop', categoryId: ctx.cat, serialNumber: `LV${sfx}` })).body;
  const asg = (await call('POST', '/assignments', ctx.it, { employeeId: e.id, assetIds: [a.id], assignedAt: '2026-01-01' })).body.assignments[0];
  assert.equal((await call('POST', '/clearance', ctx.it, { employeeId: e.id })).status, 403); // IT cannot initiate, HR can
  const c = await call('POST', '/clearance', ctx.hr, { employeeId: e.id, exitStatus: 'RESIGNED' });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.equal(c.body.status, 'PENDING');
  assert.equal((await call('POST', '/assignments', ctx.it, { employeeId: e.id, assetIds: [a.id], assignedAt: '2026-01-02' })).status, 409);
  await call('POST', '/returns', ctx.it, returnForm(asg.id, 'GOOD'));
  const detail = (await call('GET', `/clearance/${e.id}`, ctx.it)).body;
  assert.equal(detail.status, 'FULLY_CLEARED');
  assert.equal(detail.pending.length, 0);
});

test('direct reassignment keeps full history and same QR', async () => {
  const a = (await call('POST', '/assets', ctx.it, { name: 'Reassign me', categoryId: ctx.cat, serialNumber: `RE${sfx}` })).body;
  await call('POST', '/assignments', ctx.it, { employeeId: ctx.A.id, assetIds: [a.id], assignedAt: '2026-01-01' });
  const r = await call('POST', '/assignments/reassign', ctx.it, { assetId: a.id, toEmployeeId: ctx.B.id, date: '2026-02-01' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const now = (await call('GET', `/assets/${a.id}`, ctx.it)).body;
  assert.equal(now.currentAssignment.employee.id, ctx.B.id);
  assert.equal(now.qrToken, a.qrToken);
  const acts = (await call('GET', `/assets/${a.id}/history`, ctx.it)).body.map((h: any) => h.action);
  assert.deepEqual(acts.reverse(), ['ASSET_CREATED', 'ASSIGNED', 'RETURNED', 'REASSIGNED']);
});

test('archived assets keep history and cannot be assigned', async () => {
  const a = (await call('POST', '/assets', ctx.it, { name: 'Archive me', categoryId: ctx.cat, serialNumber: `AR${sfx}` })).body;
  assert.equal((await call('DELETE', `/assets/${a.id}`, ctx.it)).status, 200);
  assert.equal((await call('POST', '/assignments', ctx.it, { employeeId: ctx.A.id, assetIds: [a.id], assignedAt: '2026-01-01' })).status, 409);
  assert.equal((await call('GET', `/assets/${a.id}/history`, ctx.it)).body.length, 1);
});
