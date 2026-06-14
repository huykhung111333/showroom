#!/usr/bin/env node
/**
 * generateAdminCredentials.js
 *
 * Generates a JWT_SECRET, ADMIN_USERNAME, and ADMIN_PASSWORD_HASH for the
 * production .env file. Run once when setting up a new environment.
 *
 * Usage:
 *   node scripts/generateAdminCredentials.js <password> [username]
 *
 * Example:
 *   node scripts/generateAdminCredentials.js "MySecureP@ssw0rd!"
 *   node scripts/generateAdminCredentials.js "MySecureP@ssw0rd!" huy
 *
 * Paste the printed block into backend/.env.
 * Never commit .env to version control.
 */
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";

const [, , password, username = "admin"] = process.argv;

if (!password) {
  console.error("Usage: node scripts/generateAdminCredentials.js <password> [username]");
  process.exit(1);
}

if (password.length < 12) {
  console.error("Error: password must be at least 12 characters.");
  process.exit(1);
}

const jwtSecret = randomBytes(32).toString("hex");
const hash = bcrypt.hashSync(password, 12);

console.log(`
# ── Admin credentials (paste into backend/.env) ──────────────────────────────
JWT_SECRET=${jwtSecret}
ADMIN_USERNAME=${username}
ADMIN_PASSWORD_HASH=${hash}
# ─────────────────────────────────────────────────────────────────────────────
# Keep this output private. Never commit these values to version control.
`);
