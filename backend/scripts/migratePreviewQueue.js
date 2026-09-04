#!/usr/bin/env node
import "dotenv/config";
import { spawn } from "node:child_process";

if (!process.env.PGBOSS_DATABASE_URL && process.env.DATABASE_URL) {
  process.env.PGBOSS_DATABASE_URL = process.env.DATABASE_URL;
}

const child = spawn(process.execPath, ["./node_modules/pg-boss/dist/cli.js", "migrate", "--schema", "pgboss"], {
  stdio: "inherit",
  env: process.env,
});
child.once("exit", (code) => { process.exitCode = code ?? 1; });
