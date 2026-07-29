import prisma from "../src/lib/prisma.js";
import { summarizeShowroomLighting } from "../src/lib/showroomLightingAudit.js";

const targetEnvironment = String(process.env.TARGET_ENVIRONMENT ?? process.env.NODE_ENV ?? "local").toLowerCase();
if (targetEnvironment === "production" && !process.argv.includes("--confirm-production-read-only")) {
  throw new Error("Production lighting audit requires --confirm-production-read-only and explicit operator approval");
}

try {
  const showrooms = await prisma.showroom.findMany({
    select: {
      id: true,
      name: true,
      draft: { select: { configSnapshot: true } },
      publishedConfig: { select: { configSnapshot: true } },
    },
    orderBy: { id: "asc" },
  });
  process.stdout.write(`${JSON.stringify({
    mode: "read-only",
    targetEnvironment,
    ...summarizeShowroomLighting(showrooms),
  }, null, 2)}\n`);
} finally {
  await prisma.$disconnect();
}
