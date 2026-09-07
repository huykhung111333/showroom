#!/usr/bin/env node
import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { verifyLocalDemoDatabase } from "./lib/localDemoDatabase.js";
import { derivePermissions } from "../src/lib/permissions.js";
import {
  createShowroomDraft,
  patchShowroomDraft,
  publishShowroomDraft,
} from "../src/lib/showroomService.js";

const APPLY = process.argv.includes("--apply");

const SHOWROOMS = [
  {
    slug: "local-demo-living-room",
    name: "[LOCAL DEMO] Góc sống đương đại",
    description: "Một không gian tiếp khách với vật liệu ấm, điểm nhấn trang trí và các lớp ánh sáng dịu để thử giao diện catalog.",
    spaceType: "BOUNDED_ROOM",
    productOffset: 0,
  },
  {
    slug: "local-demo-workspace",
    name: "[LOCAL DEMO] Nhịp làm việc linh hoạt",
    description: "Bố cục gọn gàng cho những sản phẩm công nghệ và vật dụng cá nhân, phù hợp kiểm tra card, filter và trang chi tiết.",
    spaceType: "INFINITE_STUDIO",
    productOffset: 2,
  },
  {
    slug: "local-demo-objects",
    name: "[LOCAL DEMO] Bộ sưu tập vật thể",
    description: "Một nhóm vật thể với tỷ lệ và bề mặt khác nhau, tạo đủ điểm khám phá cho thử nghiệm trải nghiệm showroom công khai.",
    spaceType: "INFINITE_STUDIO",
    productOffset: 4,
  },
  {
    slug: "local-demo-evening",
    name: "[LOCAL DEMO] Ánh sáng buổi tối",
    description: "Không gian thử nghiệm với nhịp sắp đặt chậm hơn, dùng để xem cách catalog thể hiện nhiều loại showroom đã xuất bản.",
    spaceType: "BOUNDED_ROOM",
    productOffset: 6,
  },
];

function systemActor() {
  return {
    userId: null,
    email: "local-showroom-demo-seed",
    systemRoles: ["SYSTEM_ADMIN"],
    organizationId: null,
    organizationRole: null,
    permissions: derivePermissions(["SYSTEM_ADMIN"]),
    sessionId: null,
  };
}

function buildPlacements(products, offset) {
  const selected = Array.from({ length: 3 }, (_, index) => products[(offset + index) % products.length]);
  return selected.map((product, index) => ({
    id: `local-demo-placement-${index + 1}`,
    localId: `local-demo-placement-${index + 1}`,
    assetId: product.modelAssetId,
    linkedProductId: product.id,
    instanceLabel: product.name,
    position: [[-2.2, 0, -0.8], [0, 0, 0.4], [2.2, 0, -0.5]][index],
    rotation: [0, [0.35, 0, -0.25][index], 0],
    scale: [1, 1, 1],
    visible: true,
    isInteractive: true,
    isRoomShell: false,
    displayOrder: index,
  }));
}

function buildGallery(images, offset, showroomName) {
  return [0, 1].map((index) => ({
    id: `local-demo-gallery-${index + 1}`,
    assetId: images[(offset + index) % images.length].id,
    altText: `${showroomName} — hình ảnh ${index + 1}`,
    sortOrder: index,
  }));
}

async function seedShowroom(spec, products, images, actor) {
  const id = `local-demo-${spec.slug}`;
  if (await prisma.showroom.findUnique({ where: { id } })) return { id, skipped: true };
  const showroom = await prisma.showroom.upsert({
    where: { id },
    create: { id, name: spec.name, slug: spec.slug, description: spec.description, spaceType: spec.spaceType, status: "DRAFT" },
    update: { name: spec.name, slug: spec.slug, description: spec.description, spaceType: spec.spaceType, status: "DRAFT", deletedAt: null },
  });
  const draft = await createShowroomDraft(showroom.id, {}, prisma);
  const config = {
    ...draft.configSnapshot,
    name: spec.name,
    slug: spec.slug,
    description: spec.description,
    status: "DRAFT",
    spaceType: spec.spaceType,
    thumbnailAssetId: images[spec.productOffset % images.length].id,
    gallery: buildGallery(images, spec.productOffset, spec.name),
    placements: buildPlacements(products, spec.productOffset),
  };

  const updatedDraft = await patchShowroomDraft(showroom.id, config, draft.version, actor, prisma, "LOCAL_DEMO_SEED");
  const published = await publishShowroomDraft(showroom.id, actor, { expectedVersion: updatedDraft.version }, prisma);
  return { id: published.id, slug: published.slug, placements: published.placements.length };
}

async function main() {
  await verifyLocalDemoDatabase(prisma);
  if (!APPLY) {
    console.log(`Dry run: would publish ${SHOWROOMS.length} local demo showrooms. Re-run with --apply.`);
    return;
  }

  const [products, images] = await Promise.all([
    prisma.product.findMany({
      where: { status: "PUBLISHED", deletedAt: null, modelAsset: { status: "READY", deletedAt: null } },
      select: { id: true, name: true, modelAssetId: true },
      orderBy: { id: "asc" },
      take: 12,
    }),
    prisma.asset.findMany({
      where: { kind: "IMAGE", status: "READY", deletedAt: null },
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: 12,
    }),
  ]);
  if (products.length < 3) throw new Error("At least three published products with READY models are required.");
  if (images.length < 2) throw new Error("At least two READY image assets are required.");

  const actor = systemActor();
  const results = [];
  for (const spec of SHOWROOMS) results.push(await seedShowroom(spec, products, images, actor));
  console.table(results);
}

main()
  .catch((error) => {
    console.error(error.stack ?? error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
