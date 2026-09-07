import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { verifyLocalDemoDatabase } from "./lib/localDemoDatabase.js";

const APPLY = process.argv.includes("--apply");

const PRODUCTS = [
  { id: "catalog-demo-lounge-chair", key: "models/studiokinh-de68a5ed-4b1040d5-c279-487a-b792-0be9669df05d.glb", name: "Ghế thư giãn Studio", category: "Nội thất / Ghế thư giãn", material: "Da aniline, gỗ óc chó và thép sơn mờ", description: "Thiết kế ghế thư giãn với tỷ lệ rộng rãi, lớp da mềm và chi tiết gỗ ấm cho không gian sống đương đại.", variants: 6, views: 1284, saves: 84, popularity: 32 },
  { id: "catalog-demo-planter", key: "models/chaucay-090ad845-d690c59b-69ab-420c-a37c-bb06d429aabb.glb", name: "Chậu cây Form", category: "Trang trí / Cây xanh", material: "Gốm phủ men, đất nung và cây xanh", description: "Chậu cây có hình khối tối giản, bổ sung điểm xanh và nhịp vật liệu tự nhiên cho khu vực tiếp khách.", variants: 4, views: 862, saves: 51, popularity: 24 },
  { id: "catalog-demo-tablet", key: "models/ipad-fab21432-72b53444-1ff8-4751-a9fc-0f16a950da47.glb", name: "Tablet Workspace", category: "Công nghệ / Bàn làm việc", material: "Nhôm phay, kính cường lực và polymer mờ", description: "Thiết bị minh hoạ cho setup làm việc linh hoạt, với bề mặt kim loại và kính được tối ưu để quan sát trong không gian 3D.", variants: 3, views: 2190, saves: 117, popularity: 41 },
  { id: "catalog-demo-pendant-light", key: "models/den-32965954-7eec402d-e694-4c5a-8ee7-ceaf3cc28ee5.glb", name: "Đèn treo Halo", category: "Ánh sáng / Đèn trang trí", material: "Thủy tinh mờ, đồng xước và dây vải", description: "Mẫu đèn treo nhấn vào vùng sáng dịu và độ trong của chụp, phù hợp bàn ăn hoặc góc đọc sách.", variants: 5, views: 943, saves: 66, popularity: 29 },
  { id: "catalog-demo-sculpture", key: "models/decol1-32a5a1d3-0d7e5d83-53b4-4bc9-b3cf-dd8fafd3f338.glb", name: "Điêu khắc Décor 01", category: "Trang trí / Điêu khắc", material: "Nhôm phay, composite và lớp phủ satin", description: "Điêu khắc bàn với các mặt cắt bắt sáng, tạo điểm dừng thị giác trong không gian trưng bày.", variants: 2, views: 714, saves: 39, popularity: 18 },
];

function snapshotFor(product, asset, thumbnailAssetId) {
  const colorId = `${product.id}-color-walnut`;
  const materialId = `${product.id}-material-default`;
  const hotspotId = `${product.id}-hotspot-overview`;
  return {
    schemaVersion: 7,
    name: product.name,
    slug: product.id,
    description: product.description,
    modelAssetId: asset.id,
    thumbnailAssetId,
    viewMode: "orbit",
    defaultColorId: colorId,
    defaultMaterialId: materialId,
    colors: [{ id: colorId, label: "Walnut", value: "#8a5a3a", preserveOriginal: true, targetMaterialNames: [] }],
    materials: [{ id: materialId, label: product.material, roughness: 0.48, metalness: 0.12, preserveOriginal: true, targetMaterialNames: [] }],
    hotspots: [{ id: hotspotId, localId: hotspotId, title: "Khám phá chi tiết", description: product.description, markerPosition: [0, 0.6, 0], cameraPosition: [2.6, 1.7, 3.8], target: [0, 0.55, 0] }],
    tourSteps: [{ id: `${product.id}-tour-overview`, order: 0, hotspotId, title: "Góc nhìn tổng quan", description: product.description, cameraPosition: [2.6, 1.7, 3.8], target: [0, 0.55, 0], duration: 3 }],
    cameraConfig: { position: [2.6, 1.7, 3.8], target: [0, 0.55, 0] },
  };
}

async function writeProduct(product) {
  if (await prisma.product.findUnique({ where: { id: product.id } })) return { id: product.id, skipped: true };
  const asset = await prisma.asset.findFirst({
    where: { key: product.key, kind: "MODEL", status: "READY" },
    include: { previewSourceJobs: { where: { status: "READY", outputImageAsset: { status: "READY" } }, include: { outputImageAsset: true }, take: 1 } },
  });
  if (!asset) throw new Error(`Ready model asset not found: ${product.key}`);
  const thumbnailAssetId = asset.previewSourceJobs[0]?.outputImageAssetId ?? null;
  const snapshot = snapshotFor(product, asset, thumbnailAssetId);
  const color = snapshot.colors[0];
  const material = snapshot.materials[0];
  const hotspot = snapshot.hotspots[0];
  const tourStep = snapshot.tourSteps[0];
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.product.upsert({
      where: { id: product.id },
      create: {
        id: product.id, name: product.name, slug: product.id, description: product.description,
        modelUrl: asset.key, modelAssetId: asset.id, thumbnailAssetId, status: "PUBLISHED", publishedAt: now,
        defaultColorId: color.id, defaultMaterialId: material.id,
        catalogMetadata: { category: product.category, material: product.material, variantCount: product.variants, views: product.views, saves: product.saves, popularity: product.popularity, updatedAt: now.toISOString() },
      },
      update: {
        name: product.name, slug: product.id, description: product.description, modelUrl: asset.key, modelAssetId: asset.id,
        thumbnailAssetId, status: "PUBLISHED", publishedAt: now, defaultColorId: color.id, defaultMaterialId: material.id,
        catalogMetadata: { category: product.category, material: product.material, variantCount: product.variants, views: product.views, saves: product.saves, popularity: product.popularity, updatedAt: now.toISOString() },
      },
    });
    await tx.productColor.deleteMany({ where: { productId: product.id } });
    await tx.productMaterial.deleteMany({ where: { productId: product.id } });
    await tx.tourStep.deleteMany({ where: { productId: product.id } });
    await tx.hotspot.deleteMany({ where: { productId: product.id } });
    await tx.productColor.create({ data: { id: color.id, productId: product.id, label: color.label, value: color.value, preserveOriginal: true } });
    await tx.productMaterial.create({ data: { id: material.id, productId: product.id, label: material.label, roughness: material.roughness, metalness: material.metalness, preserveOriginal: true } });
    await tx.hotspot.create({ data: { id: hotspot.id, productId: product.id, title: hotspot.title, description: hotspot.description, markerPosition: hotspot.markerPosition, cameraPosition: hotspot.cameraPosition, target: hotspot.target, displayOrder: 0 } });
    await tx.tourStep.create({ data: { id: tourStep.id, productId: product.id, order: 0, hotspotId: hotspot.id, title: tourStep.title, description: tourStep.description, cameraPosition: tourStep.cameraPosition, target: tourStep.target, duration: tourStep.duration } });
    await tx.productDraft.upsert({ where: { productId: product.id }, create: { productId: product.id, listName: product.name, listDescription: product.description, configSnapshot: snapshot }, update: { listName: product.name, listDescription: product.description, configSnapshot: snapshot } });
    await tx.productPublishedConfig.upsert({ where: { productId: product.id }, create: { productId: product.id, configSnapshot: snapshot, publishedAt: now }, update: { configSnapshot: snapshot, publishedAt: now } });
  });
  return { id: product.id, thumbnail: Boolean(thumbnailAssetId) };
}

async function main() {
  await verifyLocalDemoDatabase(prisma);
  if (!APPLY) { console.log(`Dry run: ${PRODUCTS.length} local demo candidates; existing products will be preserved.`); return; }
  const results = [];
  for (const product of PRODUCTS) results.push(await writeProduct(product));
  console.log(`Published ${results.length} catalog demo products.`);
  console.table(results);
}

main().catch((error) => { console.error(error.stack ?? error.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
