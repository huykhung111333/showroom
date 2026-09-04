import assert from "node:assert/strict";
import test from "node:test";
import { BoxGeometry, Mesh, MeshStandardMaterial, Raycaster } from "three";
import { findHighestRoomSupportY } from "../src/canvas/roomCollisionRaycast.js";

test("room grounding picks the highest opaque support under the product footprint", () => {
  const floor = new Mesh(new BoxGeometry(12, 0.1, 12), new MeshStandardMaterial());
  floor.position.y = 0;
  const platform = new Mesh(new BoxGeometry(2, 0.1, 2), new MeshStandardMaterial());
  platform.position.set(1, 1, 0);
  const room = new Mesh();
  room.add(floor, platform);
  room.updateWorldMatrix(true, true);

  const supportY = findHighestRoomSupportY({
    minY: 2,
    points: [[0, 0], [1, 0]],
    raycaster: new Raycaster(),
    roomRoot: room,
  });

  assert.ok(Math.abs(supportY - 1.05) < 0.00001);
});

test("transparent room surfaces do not become product supports", () => {
  const floor = new Mesh(new BoxGeometry(12, 0.1, 12), new MeshStandardMaterial());
  const glass = new Mesh(new BoxGeometry(2, 0.1, 2), new MeshStandardMaterial({ transparent: true, opacity: 0.5 }));
  glass.position.y = 1;
  const room = new Mesh();
  room.add(floor, glass);
  room.updateWorldMatrix(true, true);

  const supportY = findHighestRoomSupportY({
    minY: 2,
    points: [[0, 0]],
    raycaster: new Raycaster(),
    roomRoot: room,
  });

  assert.ok(Math.abs(supportY - 0.05) < 0.00001);
});
