import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/server.js"),
]);

let server;
let baseUrl;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://localhost:${server.address().port}/api/products`;
});

after(async () => {
  await shutdownServer(server);
});

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json();

  return { response, body };
}

function adminHeaders(headers = {}) {
  return {
    "x-admin-api-key": process.env.ADMIN_API_KEY,
    ...headers,
  };
}

test("returns the seeded product config", async () => {
  const { response, body } = await request("/chair/config");

  assert.equal(response.status, 200);
  assert.equal(body.id, "chair");
  assert.match(body.modelUrl, /\/storage\/models\/product\.glb$/);
  assert.equal(body.hotspots.length, 3);
  assert.equal(body.tourSteps.length, 3);
  assert.equal(body.colors.length, 3);
  assert.equal(body.materials.length, 4);
});

test("returns multiple seeded products with distinct configs", async () => {
  const productsResult = await request("");
  const tableResult = await request("/table/config");

  assert.equal(productsResult.response.status, 200);
  assert.ok(productsResult.body.some((product) => product.id === "chair"));
  assert.ok(
    productsResult.body.some(
      (product) =>
        product.id === "table" &&
        product.name === "Display Table" &&
        product.description,
    ),
  );
  assert.equal(tableResult.response.status, 200);
  assert.match(tableResult.body.modelUrl, /\/storage\/models\/table\.glb$/);
  assert.equal(tableResult.body.defaultColorId, "table-natural");
  assert.equal(tableResult.body.hotspots[0].id, "table-overview");
});

test("applies public list pagination and clamps limit", async () => {
  const suffix = randomUUID();
  const createdIds = Array.from({ length: 105 }, (_, index) => `page-${suffix}-${index}`);

  try {
    await prisma.product.createMany({
      data: createdIds.map((id) => ({
        id,
        name: `Pagination Product ${id}`,
        modelUrl: "models/product.glb",
      })),
    });

    const firstPage = await request("?limit=2");
    assert.equal(firstPage.response.status, 200);
    assert.equal(firstPage.body.length, 2);

    let result = await request("?limit=1&offset=1");
    assert.equal(result.response.status, 200);
    assert.equal(result.body.length, 1);
    assert.equal(result.body[0].id, firstPage.body[1].id);

    result = await request("?limit=500");
    assert.equal(result.response.status, 200);
    assert.equal(result.body.length, 100);
  } finally {
    await prisma.product.deleteMany({
      where: { id: { in: createdIds } },
    });
  }
});

test("rejects mutation requests without a valid admin API key", async () => {
  const result = await request("", {
    method: "POST",
    body: JSON.stringify({
      id: `unauthorized-${randomUUID()}`,
      name: "Unauthorized Product",
      modelUrl: "models/product.glb",
    }),
  });

  assert.equal(result.response.status, 401);
  assert.deepEqual(result.body, { message: "Unauthorized" });
});

test("rejects malformed mutation payloads before they reach the database", async () => {
  const productId = `validation-${randomUUID()}`;
  let result = await request("", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      id: productId,
      name: "Bad Product",
      modelUrl: "../models/product.glb",
    }),
  });

  assert.equal(result.response.status, 400);
  assert.equal(result.body.message, "Invalid request body");

  result = await request("/chair/hotspots", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      title: "Bad hotspot",
      description: "Wrong vector length",
      markerPosition: [0, 1],
      cameraPosition: [0, 1, 2],
      target: [0, 1, 0],
    }),
  });

  assert.equal(result.response.status, 400);

  result = await request("/chair/colors", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      label: "Bad color",
      value: "not-a-hex",
    }),
  });

  assert.equal(result.response.status, 400);

  result = await request("/chair/tour-steps", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      order: 99,
      title: "Negative duration",
      description: "Should fail",
      cameraPosition: [0, 1, 2],
      target: [0, 1, 0],
      duration: -1,
    }),
  });

  assert.equal(result.response.status, 400);
});

test("validates ownership and supports nested CRUD with cascade delete", async () => {
  const suffix = randomUUID();
  const productId = `test-${suffix}`;
  const hotspotId = `hotspot-${suffix}`;
  const colorId = `color-${suffix}`;

  try {
    let result = await request("", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        id: productId,
        name: "Integration Product",
        modelUrl: "models/product.glb",
      }),
    });
    assert.equal(result.response.status, 201);

    result = await request(`/${productId}/hotspots`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        id: hotspotId,
        title: "Test hotspot",
        description: "Integration test",
        markerPosition: [0, 1, 0],
        cameraPosition: [0, 1, 2],
        target: [0, 1, 0],
      }),
    });
    assert.equal(result.response.status, 201);

    result = await request(`/${productId}/tour-steps`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({
        order: 0,
        hotspotId: "overview",
        title: "Wrong hotspot",
        description: "Must fail",
        cameraPosition: [0, 1, 2],
        target: [0, 1, 0],
        duration: 1.2,
      }),
    });
    assert.equal(result.response.status, 400);

    result = await request(`/${productId}/colors`, {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ id: colorId, label: "Blue", value: "#00f" }),
    });
    assert.equal(result.response.status, 201);

    result = await request(`/${productId}/colors/${colorId}`, {
      method: "PATCH",
      headers: adminHeaders(),
      body: JSON.stringify({ label: "Ocean Blue" }),
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.label, "Ocean Blue");
  } finally {
    await request(`/${productId}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  }

  const result = await request(`/${productId}/config`);
  assert.equal(result.response.status, 404);
});

test("returns 409 for duplicate tour step order within the same product", async () => {
  const result = await request("/chair/tour-steps", {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      order: 0,
      title: "Duplicate order",
      description: "Should conflict",
      cameraPosition: [0, 1, 2],
      target: [0, 1, 0],
      duration: 1.2,
    }),
  });

  assert.equal(result.response.status, 409);
  assert.equal(result.body.message, "A record with this value already exists");
});

test("applies pagination to nested public config lists", async () => {
  const result = await request("/chair/hotspots?limit=1&offset=1");

  assert.equal(result.response.status, 200);
  assert.equal(result.body.length, 1);
  assert.equal(result.body[0].id, "finish");
});
