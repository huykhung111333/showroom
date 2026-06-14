/**
 * Playwright globalSetup — creates and seeds the isolated E2E test database.
 * This ensures tests always run against a known-good baseline (chair + table
 * products, studio + garden environments) independent of the dev database state.
 */
import { spawn } from "node:child_process";
import { env, platform } from "node:process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(__dirname, "../../backend");

export default async function globalSetup() {
  await run("node", ["scripts/setupE2EDatabase.js"], backendDir, env);
}

function run(command, args, cwd, envVars) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: envVars,
      shell: platform === "win32",
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`)),
    );
  });
}
