#!/usr/bin/env node
import "dotenv/config";

import { pathToFileURL } from "node:url";
import pg from "pg";
import { evaluateAssetCleanupMigrationState } from "../src/lib/assetCleanupMigrationPreflight.js";

const MIGRATIONS = Object.freeze({
  preflight: "20260804154500_preflight_asset_cleanup_coordination",
  coordination: "20260804155000_harden_asset_cleanup_coordination",
  binding: "20260804156000_bind_asset_cleanup_approval",
  runtimeIdentity: "20260804157000_add_asset_runtime_identity",
});
const TRACKED_COLUMNS = Object.freeze({
  "AssetCleanupOperation.candidateSetDigest": "candidateSetDigest",
  "AssetCleanupCandidate.cleanupUnitIdentity": "cleanupUnitIdentity",
  "AssetCleanupBarrier.backendRevision": "barrierBackendRevision",
  "AssetCleanupBarrier.attestedAt": "barrierAttestedAt",
  "AssetCleanupOperation.backendRevision": "backendRevision",
  "AssetCleanupOperation.backendDeploymentEpoch": "backendDeploymentEpoch",
  "AssetCleanupOperation.databaseFingerprint": "databaseFingerprint",
  "AssetCleanupOperation.approvalValidUntil": "approvalValidUntil",
  "AssetCleanupBarrier.environment": "barrierEnvironment",
  "AssetCleanupBarrier.databaseFingerprint": "barrierDatabaseFingerprint",
  "AssetCleanupBarrier.backendDeploymentEpoch": "barrierBackendDeploymentEpoch",
});

export async function checkAssetCleanupMigrationState(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const schema = readTargetSchema(connectionString);
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const registry = await relationPresence(client, schema, ["_prisma_migrations", "AssetCleanupOperation"]);
    if (!registry._prisma_migrations) {
      if (registry.AssetCleanupOperation) {
        throw new Error("Asset cleanup migration preflight blocked: SCHEMA_WITHOUT_MIGRATION_REGISTRY");
      }
      return { ...evaluateAssetCleanupMigrationState({}), state: "EMPTY_DATABASE", schema };
    }

    const migrationRows = await client.query(
      `SELECT migration_name, checksum FROM ${quoteIdentifier(schema)}."_prisma_migrations"
       WHERE migration_name = ANY($1::text[]) AND finished_at IS NOT NULL`,
      [Object.values(MIGRATIONS)],
    );
    const checksumByName = new Map(migrationRows.rows.map((row) => [row.migration_name, row.checksum]));
    const checksums = Object.fromEntries(
      Object.entries(MIGRATIONS).map(([key, name]) => [key, checksumByName.get(name) ?? null]),
    );
    const columnRows = await client.query(`
      SELECT table_name, column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = $1
        AND table_name = ANY($2::text[])
    `, [schema, ["AssetCleanupOperation", "AssetCleanupCandidate", "AssetCleanupBarrier", "AssetRuntimeIdentity"]]);
    const columns = trackedColumnSignatures(columnRows.rows);
    const temporaryFencePresent = await hasTemporaryFence(client, schema);
    const runtimeIdentityContract = await inspectRuntimeIdentityContract(client, schema, columnRows.rows);
    const operationCount = registry.AssetCleanupOperation
      ? Number((await client.query(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(schema)}."AssetCleanupOperation"`)).rows[0].count)
      : 0;
    const evaluation = evaluateAssetCleanupMigrationState({
      checksums,
      operationCount,
      columns,
      temporaryFencePresent,
      runtimeIdentityContract,
    });
    if (!evaluation.ok) throw new Error(`Asset cleanup migration preflight blocked: ${evaluation.code}`);
    return { ...evaluation, schema };
  } finally {
    await client.end();
  }
}

function trackedColumnSignatures(rows) {
  const result = {};
  for (const row of rows) {
    const key = TRACKED_COLUMNS[`${row.table_name}.${row.column_name}`];
    if (key) result[key] = columnSignature(row);
  }
  return result;
}

function columnSignature(row) {
  return `${row.data_type}:${row.is_nullable === "NO" ? "not-null" : "nullable"}:${row.column_default == null ? "no-default" : "default"}`;
}

async function relationPresence(client, schema, names) {
  const result = {};
  for (const name of names) {
    const row = await client.query("SELECT to_regclass(format('%I.%I', $1::text, $2::text)) IS NOT NULL AS present", [schema, name]);
    result[name] = row.rows[0].present;
  }
  return result;
}

async function hasTemporaryFence(client, schema) {
  const result = await client.query(`
    SELECT t.tgenabled, t.tgtype, t.tgqual IS NULL AS no_when_clause,
      t.tgnargs, p.proname, pn.nspname AS function_schema,
      l.lanname, p.prosrc
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    JOIN pg_namespace pn ON pn.oid = p.pronamespace
    JOIN pg_language l ON l.oid = p.prolang
    WHERE n.nspname = $1 AND c.relname = 'AssetCleanupOperation'
      AND t.tgname = 'AssetCleanupOperation_coordination_upgrade_fence'
      AND NOT t.tgisinternal
  `, [schema]);
  if (result.rowCount !== 1) return false;
  const row = result.rows[0];
  return row.tgenabled === "O"
    && Number(row.tgtype) === 7
    && row.no_when_clause
    && Number(row.tgnargs) === 0
    && row.proname === "reject_asset_cleanup_during_coordination_upgrade"
    && row.function_schema === schema
    && row.lanname === "plpgsql"
    && normalizeSql(row.prosrc) === normalizeSql(`
      BEGIN
        RAISE EXCEPTION 'cleanup registration is fenced during coordination upgrade';
      END;
    `);
}

async function inspectRuntimeIdentityContract(client, schema, allColumns) {
  const presence = await relationPresence(client, schema, ["AssetRuntimeIdentity"]);
  if (!presence.AssetRuntimeIdentity) return false;
  const rows = allColumns.filter((row) => row.table_name === "AssetRuntimeIdentity");
  const expected = {
    id: "text:not-null:no-default",
    installationId: "text:not-null:default",
    createdAt: "timestamp without time zone:not-null:default",
  };
  const actual = Object.fromEntries(rows.map((row) => [row.column_name, columnSignature(row)]));
  if (Object.keys(expected).length !== Object.keys(actual).length
    || Object.entries(expected).some(([name, signature]) => actual[name] !== signature)) return false;
  const installationDefault = rows.find((row) => row.column_name === "installationId")?.column_default;
  const createdAtDefault = rows.find((row) => row.column_name === "createdAt")?.column_default;
  if (!/^\(?gen_random_uuid\(\)\)?::text$/.test(normalizeSql(installationDefault))
    || normalizeSql(createdAtDefault) !== "current_timestamp") return false;
  const identity = await client.query(
    `SELECT "id", "installationId" FROM ${quoteIdentifier(schema)}."AssetRuntimeIdentity"`,
  );
  if (identity.rowCount !== 1 || identity.rows[0].id !== "primary"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity.rows[0].installationId)) return false;
  const attributes = await client.query(`
    SELECT attname, attnum FROM pg_attribute a
    JOIN pg_class r ON r.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
    WHERE n.nspname = $1 AND r.relname = 'AssetRuntimeIdentity'
      AND a.attnum > 0 AND NOT a.attisdropped
  `, [schema]);
  const attnum = Object.fromEntries(attributes.rows.map((row) => [row.attname, Number(row.attnum)]));
  const constraints = await client.query(`
    SELECT conname, contype, conkey::smallint[] AS keys,
      pg_get_expr(conbin, conrelid) AS expression
    FROM pg_constraint c
    JOIN pg_class r ON r.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = r.relnamespace
    WHERE n.nspname = $1 AND r.relname = 'AssetRuntimeIdentity'
  `, [schema]);
  const primary = constraints.rows.some((row) => row.conname === "AssetRuntimeIdentity_pkey"
    && row.contype === "p" && exactAttributeKeys(row.keys, [attnum.id]));
  const singleton = constraints.rows.some((row) => row.conname === "AssetRuntimeIdentity_singleton_check"
    && row.contype === "c"
    && normalizeSql(row.expression).replaceAll(" ", "").replaceAll("(", "").replaceAll(")", "") === "id='primary'::text");
  const unique = await client.query(`
    SELECT i.indisunique, i.indisvalid, i.indpred IS NULL AS no_predicate,
      i.indexprs IS NULL AS no_expression, i.indkey::smallint[] AS keys
    FROM pg_index i
    JOIN pg_class idx ON idx.oid = i.indexrelid
    JOIN pg_class tbl ON tbl.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = tbl.relnamespace
    WHERE n.nspname = $1 AND tbl.relname = 'AssetRuntimeIdentity'
      AND idx.relname = 'AssetRuntimeIdentity_installationId_key'
  `, [schema]);
  const uniqueInstallation = unique.rowCount === 1
    && unique.rows[0].indisunique && unique.rows[0].indisvalid
    && unique.rows[0].no_predicate && unique.rows[0].no_expression
    && exactAttributeKeys(unique.rows[0].keys, [attnum.installationId]);
  return primary && singleton && uniqueInstallation;
}

function exactAttributeKeys(actual, expected) {
  return Array.isArray(actual)
    && actual.length === expected.length
    && actual.every((value, index) => Number(value) === expected[index]);
}

function normalizeSql(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function readTargetSchema(connectionString) {
  const schema = new URL(connectionString).searchParams.get("schema")?.trim() || "public";
  if (!schema || schema.includes("\u0000")) throw new Error("DATABASE_URL schema is invalid");
  return schema;
}

function quoteIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkAssetCleanupMigrationState()
    .then((result) => console.log(JSON.stringify({ event: "asset_cleanup_migration_preflight", ...result })))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : "Asset cleanup migration preflight failed");
      process.exitCode = 1;
    });
}
