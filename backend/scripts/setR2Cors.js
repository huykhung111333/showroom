#!/usr/bin/env node
/**
 * Sets CORS rules on the R2 bucket so browsers can PUT files directly
 * from dev origins (presigned upload flow).
 *
 * Usage:
 *   node scripts/setR2Cors.js
 *
 * Reads credentials from environment (via .env).
 */
import "dotenv/config";
import { S3Client, PutBucketCorsCommand, GetBucketCorsCommand } from "@aws-sdk/client-s3";

const { R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;

if (!R2_ACCOUNT_ID || !R2_BUCKET_NAME || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
  console.error("Missing R2 env vars. Ensure R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY are set.");
  process.exit(1);
}

const client = new S3Client({
  region: "auto",
  endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  },
});

const corsRules = [
  {
    // Dev origins for presigned PUT uploads from the browser
    AllowedOrigins: [
      "http://localhost:5173",
      "http://localhost:5174",
      "http://localhost:5175",
      "http://localhost:4173",
    ],
    AllowedMethods: ["GET", "PUT", "HEAD"],
    AllowedHeaders: ["*"],
    ExposeHeaders: ["ETag"],
    MaxAgeSeconds: 3600,
  },
];

console.log(`Setting CORS on bucket: ${R2_BUCKET_NAME}`);

await client.send(new PutBucketCorsCommand({
  Bucket: R2_BUCKET_NAME,
  CORSConfiguration: { CORSRules: corsRules },
}));

console.log("CORS rules applied. Verifying...");

const { CORSRules } = await client.send(new GetBucketCorsCommand({ Bucket: R2_BUCKET_NAME }));
console.log("Active CORS rules:", JSON.stringify(CORSRules, null, 2));
