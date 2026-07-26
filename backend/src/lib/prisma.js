import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not configured");
}

const adapter = new PrismaPg({ connectionString });
// "query" is emitted as an event only (no console output) unless a listener
// is attached via prisma.$on("query", ...); tests use this to assert N+1-free
// list projections (API-002) without a separate query-logging dependency.
const prisma = globalThis.prisma ?? new PrismaClient({ adapter, log: [{ emit: "event", level: "query" }] });

if (process.env.NODE_ENV !== "production") {
  globalThis.prisma = prisma;
}

export default prisma;
