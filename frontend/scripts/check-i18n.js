/**
 * i18n translation integrity gate: verifies vi/en namespace and key parity
 * (with plural-suffix equivalence, docs/09_I18N_SPEC.md § Key Conventions),
 * empty values, and invalid JSON. Run via `npm run check:i18n`.
 * Pure logic lives in i18nCheckLogic.js so it can be unit-tested
 * independently of the filesystem.
 */
import process from "node:process";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { flatten, coveredByCounterpart, findEmptyValues, findKeyEqualsValue } from "./i18nCheckLogic.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = join(__dirname, "..", "src", "i18n", "locales");
const ALLOWLIST_PATH = join(__dirname, "check-i18n.allowlist.json");

const LOCALES = ["vi", "en"];
const NAMESPACES = ["common", "public", "viewer", "admin", "editor", "showroomEditor", "account"];

function loadAllowlist() {
  if (!existsSync(ALLOWLIST_PATH)) return new Set();
  const raw = JSON.parse(readFileSync(ALLOWLIST_PATH, "utf8"));
  return new Set(raw.extraKeys ?? []);
}

let failed = false;
let allowlist;
try {
  allowlist = loadAllowlist();
} catch (error) {
  console.error(`FAIL  ${ALLOWLIST_PATH}  invalid JSON: ${error.message}`);
  process.exit(1);
}

const flattened = {};
for (const locale of LOCALES) {
  flattened[locale] = {};
  for (const namespace of NAMESPACES) {
    const filePath = join(LOCALES_DIR, locale, `${namespace}.json`);
    if (!existsSync(filePath)) {
      console.error(`FAIL  missing namespace file: ${filePath}`);
      failed = true;
      flattened[locale][namespace] = {};
      continue;
    }
    try {
      flattened[locale][namespace] = flatten(JSON.parse(readFileSync(filePath, "utf8")));
    } catch (error) {
      console.error(`FAIL  ${filePath}  invalid JSON: ${error.message}`);
      failed = true;
      flattened[locale][namespace] = {};
    }
  }
}

for (const namespace of NAMESPACES) {
  const en = flattened.en[namespace];
  const vi = flattened.vi[namespace];
  const enKeys = Object.keys(en);
  const viKeys = Object.keys(vi);
  const enKeySet = new Set(enKeys);
  const viKeySet = new Set(viKeys);

  for (const key of enKeys) {
    if (!coveredByCounterpart(key, viKeySet, viKeys) && !allowlist.has(`${namespace}:en:${key}`)) {
      console.error(`FAIL  [${namespace}] "${key}" exists in en but has no vi counterpart (and is not allowlisted)`);
      failed = true;
    }
  }
  for (const key of viKeys) {
    if (!coveredByCounterpart(key, enKeySet, enKeys) && !allowlist.has(`${namespace}:vi:${key}`)) {
      console.error(`FAIL  [${namespace}] "${key}" exists in vi but has no en counterpart (and is not allowlisted)`);
      failed = true;
    }
  }

  for (const locale of LOCALES) {
    for (const key of findEmptyValues(flattened[locale][namespace])) {
      console.error(`FAIL  [${namespace}:${locale}] empty value for "${key}"`);
      failed = true;
    }
    for (const key of findKeyEqualsValue(flattened[locale][namespace])) {
      console.warn(`WARN  [${namespace}:${locale}] value equals its own key path: "${key}"`);
    }
  }
}

if (failed) {
  console.error("\ni18n check FAILED — fix the issues above or add a documented allowlist entry.");
  process.exit(1);
} else {
  console.log(`All ${NAMESPACES.length} namespaces have matching vi/en keys across ${LOCALES.length} locales.`);
}
