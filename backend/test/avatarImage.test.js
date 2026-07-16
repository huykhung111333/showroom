import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {
  AVATAR_MAX_DIMENSION,
  AVATAR_MAX_INPUT_BYTES,
  normalizeAvatarImage,
} from "../src/lib/avatarImage.js";

test("normalizes JPEG/PNG/WebP to bounded metadata-free WebP", async () => {
  for (const format of ["jpeg", "png", "webp"]) {
    const source = sharp({
      create: { width: 900, height: 600, channels: 4, background: "#336699" },
    }).withMetadata({ orientation: 6, exif: { IFD0: { Artist: "private metadata" } } });
    const input = await source[format]().toBuffer();
    const output = await normalizeAvatarImage(input);
    const metadata = await sharp(output).metadata();
    assert.equal(metadata.format, "webp");
    assert.ok(metadata.width <= AVATAR_MAX_DIMENSION);
    assert.ok(metadata.height <= AVATAR_MAX_DIMENSION);
    assert.equal(metadata.exif, undefined);
    assert.equal(metadata.icc, undefined);
  }
});

test("rejects spoofed, corrupt, empty, unsupported, and oversized inputs", async () => {
  const cases = [
    Buffer.alloc(0),
    Buffer.from("not-an-image"),
    Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from("corrupt jpeg")]),
    await sharp({ create: { width: 2, height: 2, channels: 4, background: "red" } }).gif().toBuffer(),
    Buffer.alloc(AVATAR_MAX_INPUT_BYTES + 1),
  ];
  for (const input of cases) {
    await assert.rejects(normalizeAvatarImage(input), (error) => {
      assert.equal(error.status, 400);
      assert.equal(error.message, "Invalid avatar image");
      return true;
    });
  }
});

test("rejects decompression-bomb dimensions before decoding", async () => {
  const header = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAA////AAD///8IBgAAAABX0mFXAAAAAElFTkSuQmCC",
    "base64",
  );
  await assert.rejects(normalizeAvatarImage(header), (error) => error.status === 400);
});
