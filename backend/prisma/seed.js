import prisma from "../src/lib/prisma.js";

async function verifyR2SeedState() {
  if (process.env.STORAGE_PROVIDER !== "r2") {
    console.log("STORAGE_PROVIDER is not r2 — skipping R2 verification seed.");
    return;
  }

  const [invalidProducts, invalidEnvironments, defaultCount] = await Promise.all([
    prisma.product.count({
      where: {
        status: "PUBLISHED",
        OR: [{ modelAssetId: null }, { modelAsset: { status: { not: "READY" } } }],
      },
    }),
    prisma.environment.count({
      where: {
        OR: [{ hdrAssetId: null }, { hdrAsset: { status: { not: "READY" } } }],
      },
    }),
    prisma.environment.count({ where: { isDefault: true } }),
  ]);

  if (invalidProducts > 0 || invalidEnvironments > 0 || defaultCount !== 1) {
    throw new Error(
      "R2-backed database is not ready. Run npm run asset:sync-development-r2 first.",
    );
  }

  console.log("R2-backed database state verified");
}

verifyR2SeedState()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
