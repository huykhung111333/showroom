import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  isLandingShowroomReady,
  selectLandingShowrooms,
  showroomEnterHref,
} from "../src/public/landingShowrooms.js";

describe("landing showroom selection", () => {
  it("sends a featured showroom directly to its 3D experience", () => {
    assert.equal(showroomEnterHref({ id: "showroom-1", slug: "quiet room" }), "/showrooms/quiet%20room/enter");
    assert.equal(showroomEnterHref({ id: "showroom-1" }), "/showrooms/showroom-1/enter");
    assert.equal(showroomEnterHref(null), "/showrooms");
  });

  it("keeps test-labelled or unillustrated showrooms out of the landing", () => {
    const presentable = { id: "showroom-1", name: "Quiet Room", thumbnailUrl: "https://assets.example/quiet-room.webp" };

    assert.equal(isLandingShowroomReady(presentable), true);
    assert.equal(isLandingShowroomReady({ ...presentable, name: "[TEST] Showroom 001" }), false);
    assert.equal(isLandingShowroomReady({ ...presentable, thumbnailUrl: null }), false);
    assert.deepEqual(selectLandingShowrooms([presentable, { ...presentable, id: "test", name: "[TEST] Showroom 001" }]), [presentable]);
  });
});
