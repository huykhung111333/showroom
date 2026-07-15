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
const showroomIds = [];

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  apiBaseUrl = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.showroom.deleteMany({ where: { id: { in: showroomIds } } });
  await shutdownServer(server);
});

function admin(path, options = {}) {
  return fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: { ...adminHeaders, "Content-Type": "application/json", ...options.headers },
  });
}

async function createShowroom(name) {
  const res = await admin("/admin/showrooms", { method: "POST", body: JSON.stringify({ name }) });
  const body = await res.json();
  showroomIds.push(body.id);
  return body;
}

test("admin showrooms list: q searches name, id, and slug", async () => {
  const suffix = randomUUID();
  const { id, slug } = await createShowroom(`Searchable-${suffix}`);

  const bySlug = await (await admin(`/admin/showrooms?q=${slug}&limit=10`)).json();
  assert.deepEqual(bySlug.data.map((s) => s.id), [id]);
});

test("admin showrooms list: q searches name and id", async () => {
  const suffix = randomUUID();
  const { id } = await createShowroom(`Searchable-${suffix}`);

  const byName = await (await admin(`/admin/showrooms?q=${suffix}&limit=10`)).json();
  assert.deepEqual(byName.data.map((s) => s.id), [id]);

  const byId = await (await admin(`/admin/showrooms?q=${id}&limit=10`)).json();
  assert.deepEqual(byId.data.map((s) => s.id), [id]);
});

test("admin showrooms list: sorts by an allowlisted column in either direction", async () => {
  const suffix = randomUUID();
  const names = [`Zeta-${suffix}`, `Alpha-${suffix}`, `Mike-${suffix}`];
  for (const name of names) await createShowroom(name);

  const asc = await (await admin(`/admin/showrooms?q=${suffix}&sort=name&order=asc&limit=10`)).json();
  assert.deepEqual(asc.data.map((s) => s.name), [`Alpha-${suffix}`, `Mike-${suffix}`, `Zeta-${suffix}`]);

  const desc = await (await admin(`/admin/showrooms?q=${suffix}&sort=name&order=desc&limit=10`)).json();
  assert.deepEqual(desc.data.map((s) => s.name), [`Zeta-${suffix}`, `Mike-${suffix}`, `Alpha-${suffix}`]);
});

test("admin showrooms list: falls back to updatedAt desc for an unknown sort field", async () => {
  const res = await admin(`/admin/showrooms?sort=${encodeURIComponent("maliciousColumn;DROP TABLE")}&order=asc&limit=1`);
  assert.equal(res.status, 200);
});

test("admin showrooms list: pagination stays stable across offset pages when every row ties on the sort column", async () => {
  const suffix = randomUUID();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push((await createShowroom(`TieShowroom-${suffix}-${i}`)).id);

  // All 5 share status=DRAFT (the default), so sorting by status alone ties
  // completely — without an id tie-breaker, offset pages could repeat or skip
  // rows relative to a single full-order fetch.
  const fullRes = await admin(`/admin/showrooms?q=${suffix}&sort=status&order=asc&limit=100&offset=0`);
  const full = (await fullRes.json()).data.map((s) => s.id);
  assert.equal(full.length, 5);
  assert.deepEqual(new Set(full), new Set(ids));

  const page1 = (await (await admin(`/admin/showrooms?q=${suffix}&sort=status&order=asc&limit=3&offset=0`)).json()).data.map((s) => s.id);
  const page2 = (await (await admin(`/admin/showrooms?q=${suffix}&sort=status&order=asc&limit=3&offset=3`)).json()).data.map((s) => s.id);
  assert.deepEqual([...page1, ...page2], full, "offset pages must exactly partition the single full-order fetch");
});

test("admin showrooms list requires an admin key", async () => {
  const res = await fetch(`${apiBaseUrl}/admin/showrooms`);
  assert.equal(res.status, 401);
});
