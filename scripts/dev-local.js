import { spawn } from "node:child_process";

const npmCliPath = process.env.npm_execpath;
if (!npmCliPath) throw new Error("Run this launcher with npm.");

// Local configuration lives in backend/.env. Do not let R2 credentials left in
// an interactive shell override it when this root launcher starts the API.
const backendEnvironment = { ...process.env };
for (const key of ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_SESSION_TOKEN"]) {
  delete backendEnvironment[key];
}

const services = [
  { name: "backend", cwd: "backend" },
  { name: "frontend", cwd: "frontend" },
];

const children = services.map(({ name, cwd }) => {
  const child = spawn(process.execPath, [npmCliPath, "run", "dev"], {
    cwd,
    stdio: "inherit",
    env: name === "backend" ? backendEnvironment : process.env,
  });
  child.once("error", (error) => {
    console.error(`Could not start ${name}: ${error.message}`);
  });
  return child;
});

let stopping = false;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill(signal);
}

for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stop(signal));

for (const child of children) {
  child.once("exit", (code, signal) => {
    if (stopping) return;
    stop("SIGTERM");
    process.exitCode = signal ? 1 : code ?? 1;
  });
}
