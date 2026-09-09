import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { Prisma } from "@prisma/client";
import { verifyLocalDemoDatabase } from "./lib/localDemoDatabase.js";

const APPLY = process.argv.includes("--apply");

const PRESENTATIONS = [
  {
    category: "Nội thất / Ghế thư giãn",
    material: "Da aniline, gỗ óc chó và thép sơn mờ",
    description: "Thiết kế ngồi thư giãn với tỷ lệ rộng rãi, bề mặt phản chiếu ánh sáng mềm và các điểm chạm được tinh chỉnh cho trải nghiệm 3D.",
    variants: 6,
  },
  {
    category: "Không gian / Studio thử nghiệm",
    material: "Gỗ sồi sáng, vải dệt thô và kính mờ",
    description: "Một cấu hình studio ngắn gọn để kiểm tra tỷ lệ, chất liệu và cách ánh sáng đi qua các lớp bề mặt.",
    variants: 3,
  },
  {
    category: "Trang trí / Điêu khắc số",
    material: "Nhựa trong mờ, nhôm phay và lớp phủ satin",
    description: "Phiên bản có mô tả dài hơn: hình khối được xây dựng để quan sát gần trong không gian 3D, với thay đổi rõ rệt giữa bề mặt mờ, trong và kim loại khi người xem di chuyển quanh vật thể.",
    variants: 9,
  },
  {
    category: "Đời sống / Vật dụng hằng ngày",
    material: "Ceramic phủ men, cao su mềm và thép không gỉ",
    description: "Vật dụng nhỏ với bảng màu linh hoạt.",
    variants: 4,
  },
  {
    category: "Ánh sáng / Đèn trang trí",
    material: "Thủy tinh thổi tay, đồng xước và dây vải",
    description: "Mẫu đèn tập trung vào độ trong của chụp, sắc độ kim loại và vùng sáng đổ lên bề mặt xung quanh trong khi khám phá 3D.",
    variants: 5,
  },
  {
    category: "Sưu tầm / Phiên bản giới hạn",
    material: "Gỗ tần bì nhuộm màu, da thực vật và nỉ ép",
    description: "Một phiên bản giới hạn có mô tả nhiều lớp để kiểm tra card chứa nội dung dài, thông tin vật liệu và các chỉ số danh mục mà không làm mất trật tự thị giác.",
    variants: 12,
  },
];

function presentationFor(product, index) {
  const profile = PRESENTATIONS[index % PRESENTATIONS.length];
  const dayOffset = (index * 3) % 28;
  return {
    description: profile.description,
    catalogMetadata: {
      category: profile.category,
      material: profile.material,
      variantCount: profile.variants,
      views: 284 + ((index * 917) % 18700),
      saves: 7 + ((index * 37) % 540),
      popularity: 3 + ((index * 11) % 96),
      updatedAt: new Date(Date.UTC(2026, 7, 30 - dayOffset, 8 + (index % 8), 20)).toISOString(),
    },
  };
}

function updateSnapshot(snapshot, description) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return snapshot;
  return { ...snapshot, description };
}

async function main() {
  await verifyLocalDemoDatabase(prisma);
  const products = await prisma.product.findMany({
    where: { status: "PUBLISHED", OR: [{ id: { startsWith: "local-demo-" } }, { id: { startsWith: "catalog-demo-" } }], catalogMetadata: { equals: Prisma.DbNull } },
    select: {
      id: true,
      draft: { select: { id: true, configSnapshot: true } },
      publishedConfig: { select: { id: true, configSnapshot: true } },
    },
    orderBy: [{ publishedAt: "desc" }, { id: "asc" }],
  });

  console.log(`${APPLY ? "Applying" : "Dry run:"} catalog presentation data for ${products.length} published products.`);
  if (!APPLY) {
    console.log("Run with --apply to write the local database.");
    return;
  }

  await prisma.$transaction(products.map((product, index) => {
    const presentation = presentationFor(product, index);
    return prisma.product.update({
      where: { id: product.id },
      data: {
        description: presentation.description,
        catalogMetadata: presentation.catalogMetadata,
        ...(product.draft ? {
          draft: {
            update: {
              listDescription: presentation.description,
              configSnapshot: updateSnapshot(product.draft.configSnapshot, presentation.description),
            },
          },
        } : {}),
        ...(product.publishedConfig ? {
          publishedConfig: {
            update: { configSnapshot: updateSnapshot(product.publishedConfig.configSnapshot, presentation.description) },
          },
        } : {}),
      },
    });
  }));

  console.log(`Updated ${products.length} published products.`);
}

main()
  .catch((error) => {
    console.error(error.stack ?? error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
