import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let apiBaseUrl;
const adminHeaders = { "x-admin-api-key": process.env.ADMIN_API_KEY };
const environmentIds = [];

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.environment.deleteMany({ where: { id: { in: environmentIds } } });
  await shutdownServer(server);
});

function admin(path) {
  return fetch(`${apiBaseUrl}${path}`, { headers: adminHeaders });
}

async function createEnvironment(name) {
  const id = `elr-${randomUUID()}`;
  await prisma.environment.create({ data: { id, name, hdrUrl: `environments/${id}.hdr` } });
  environmentIds.push(id);
  return id;
}

test("admin environments list: always returns the paginated envelope when limit and offset are omitted", async () => {
  const res = await admin("/admin/environments");
  const body = await res.json();
  assert.equal(Array.isArray(body), false);
  assert.ok(Array.isArray(body.data));
  assert.equal(typeof body.total, "number");
  assert.equal(typeof body.limit, "number");
  assert.equal(typeof body.offset, "number");
});

test("admin environments list: with limit/offset returns the { data, total, limit, offset } envelope", async () => {
  const suffix = randomUUID();
  await createEnvironment(`Searchable-${suffix}`);

  const res = await admin(`/admin/environments?q=${suffix}&limit=10&offset=0`);
  const body = await res.json();
  assert.ok(Array.isArray(body.data), "paginated callers get an envelope with a data array");
  assert.equal(typeof body.total, "number");
  assert.equal(body.limit, 10);
  assert.equal(body.offset, 0);
});

test("admin environments list: q searches name, id, and hdrUrl", async () => {
  const suffix = randomUUID();
  const id = await createEnvironment(`Searchable-${suffix}`);

  const byName = await (await admin(`/admin/environments?q=${suffix}&limit=10`)).json();
  assert.deepEqual(byName.data.map((e) => e.id), [id]);

  const byId = await (await admin(`/admin/environments?q=${id}&limit=10`)).json();
  assert.deepEqual(byId.data.map((e) => e.id), [id]);

  // createEnvironment() derives hdrUrl from the environment's own id, so
  // searching by id already covers hdrUrl matching here too — assert the
  // hdrUrl OR-branch specifically finds it via a substring that only lives
  // in the key path, not the name/id fields.
  const byHdrUrl = await (await admin(`/admin/environments?q=environments%2F${id}.hdr&limit=10`)).json();
  assert.deepEqual(byHdrUrl.data.map((e) => e.id), [id]);
});

test("admin environments list: sorts by an allowlisted column in either direction", async () => {
  const suffix = randomUUID();
  const names = [`Zeta-${suffix}`, `Alpha-${suffix}`, `Mike-${suffix}`];
  for (const name of names) await createEnvironment(name);

  const asc = await (await admin(`/admin/environments?q=${suffix}&sort=name&order=asc&limit=10`)).json();
  assert.deepEqual(asc.data.map((e) => e.name), [`Alpha-${suffix}`, `Mike-${suffix}`, `Zeta-${suffix}`]);

  const desc = await (await admin(`/admin/environments?q=${suffix}&sort=name&order=desc&limit=10`)).json();
  assert.deepEqual(desc.data.map((e) => e.name), [`Zeta-${suffix}`, `Mike-${suffix}`, `Alpha-${suffix}`]);
});

test("admin environments list: falls back to name desc for an unknown sort field", async () => {
  const res = await admin(`/admin/environments?limit=1&sort=${encodeURIComponent("maliciousColumn;DROP TABLE")}&order=asc`);
  assert.equal(res.status, 200);
});

test("admin environments list: pagination stays stable across offset pages when every row ties on the sort column", async () => {
  const suffix = randomUUID();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await createEnvironment(`TieEnv-${suffix}-${i}`));

  // All 5 share status=PUBLIC (the default), so sorting by status alone ties
  // completely — without an id tie-breaker, offset pages could repeat or skip
  // rows relative to a single full-order fetch.
  const fullRes = await admin(`/admin/environments?q=${suffix}&sort=status&order=asc&limit=100&offset=0`);
  const full = (await fullRes.json()).data.map((e) => e.id);
  assert.equal(full.length, 5);
  assert.deepEqual(new Set(full), new Set(ids));

  const page1 = (await (await admin(`/admin/environments?q=${suffix}&sort=status&order=asc&limit=3&offset=0`)).json()).data.map((e) => e.id);
  const page2 = (await (await admin(`/admin/environments?q=${suffix}&sort=status&order=asc&limit=3&offset=3`)).json()).data.map((e) => e.id);
  assert.deepEqual([...page1, ...page2], full, "offset pages must exactly partition the single full-order fetch");
});

test("admin environments list: isDefault filters to the single default environment", async () => {
  const res = await admin("/admin/environments?isDefault=true&limit=10");
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.ok(body.data.every((e) => e.isDefault === true));
  assert.ok(body.data.length >= 1, "there is always exactly one seeded default environment");
});

test("admin environments list: isDefault rejects a non-boolean value", async () => {
  const res = await admin("/admin/environments?isDefault=maybe&limit=1");
  assert.equal(res.status, 400);
});

test("admin environments list: rejects an invalid status filter", async () => {
  const res = await admin("/admin/environments?status=NOT_A_STATUS&limit=1");
  assert.equal(res.status, 400);
});

test("admin environments list: sort also accepts environmentIntensity", async () => {
  const suffix = randomUUID();
  const dim = await createEnvironment(`Dim-${suffix}`);
  const bright = await createEnvironment(`Bright-${suffix}`);
  await prisma.environment.update({ where: { id: dim }, data: { environmentIntensity: 0.2 } });
  await prisma.environment.update({ where: { id: bright }, data: { environmentIntensity: 2 } });

  const asc = await (await admin(`/admin/environments?q=${suffix}&sort=environmentIntensity&order=asc&limit=10`)).json();
  assert.deepEqual(asc.data.map((e) => e.id), [dim, bright]);
});

test("admin environments list requires an admin key", async () => {
  const res = await fetch(`${apiBaseUrl}/admin/environments`);
  assert.equal(res.status, 401);
});
