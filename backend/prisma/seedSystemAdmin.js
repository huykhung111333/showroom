import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import { readSystemAdminSeedFromEnv, seedSystemAdmin } from "../src/lib/adminSeed.js";

const config = readSystemAdminSeedFromEnv();

if (!config.email || !config.passwordHash) {
  console.error(
    "Cannot seed a system admin: set ADMIN_PASSWORD_HASH and ADMIN_USERNAME (or ADMIN_EMAIL).",
  );
  process.exitCode = 1;
} else {
  seedSystemAdmin(prisma, config)
    .then((user) => {
      // Never log the password hash.
      console.log(`Seeded SYSTEM_ADMIN: ${user.email} (${user.id})`);
    })
    .catch((error) => {
      console.error("Failed to seed system admin:", error.message);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
