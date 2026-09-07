#!/usr/bin/env python3
"""Upload an already encrypted PostgreSQL archive to the private R2 backup bucket.

This program deliberately never receives a plaintext database dump.  It writes a
retention manifest before deleting only the named encrypted objects in that
manifest, so remote cleanup remains auditable.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import boto3

DAILY_PREFIX = "postgres/daily/"
WEEKLY_PREFIX = "postgres/weekly/"
STAMP_RE = re.compile(r"showroom-(\d{8}T\d{6}Z)-.+\.dump\.cms$")


def required(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"{name} is required")
    return value


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def backup_time(key: str) -> datetime:
    match = STAMP_RE.search(key)
    if not match:
        raise RuntimeError(f"unexpected backup object key: {key}")
    return datetime.strptime(match.group(1), "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)


def list_backups(client, bucket: str, prefix: str) -> list[dict]:
    paginator = client.get_paginator("list_objects_v2")
    rows: list[dict] = []
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        rows.extend(item for item in page.get("Contents", []) if item["Key"].endswith(".dump.cms"))
    return rows


def stale_daily(rows: list[dict]) -> list[str]:
    ordered = sorted(rows, key=lambda row: row["LastModified"], reverse=True)
    return [row["Key"] for row in ordered[14:]]


def stale_weekly(rows: list[dict]) -> list[str]:
    keep_weeks: set[tuple[int, int]] = set()
    stale: list[str] = []
    for row in sorted(rows, key=lambda row: row["LastModified"], reverse=True):
        iso = backup_time(row["Key"]).isocalendar()
        week = (iso.year, iso.week)
        if week in keep_weeks or len(keep_weeks) >= 8:
            stale.append(row["Key"])
        else:
            keep_weeks.add(week)
    return stale


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--archive", required=True, type=Path)
    parser.add_argument("--source-sha256", required=True)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--weekly", action="store_true")
    parser.add_argument("--apply-retention", action="store_true")
    args = parser.parse_args()
    if not args.archive.is_file():
        raise RuntimeError("encrypted archive is missing")
    if not re.fullmatch(r"[a-f0-9]{64}", args.source_sha256):
        raise RuntimeError("source checksum is invalid")

    bucket = required("R2_BUCKET_NAME")
    client = boto3.client(
        "s3",
        endpoint_url=required("R2_ENDPOINT"),
        aws_access_key_id=required("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=required("R2_SECRET_ACCESS_KEY"),
        region_name="auto",
    )
    now = datetime.now(timezone.utc)
    archive_key = f"{DAILY_PREFIX}{args.archive.name}"
    client.upload_file(str(args.archive), bucket, archive_key, ExtraArgs={"ContentType": "application/pkcs7-mime"})
    weekly_key = None
    if args.weekly:
        weekly_key = f"{WEEKLY_PREFIX}{now:%G-W%V}/{args.archive.name}"
        client.copy_object(Bucket=bucket, Key=weekly_key, CopySource={"Bucket": bucket, "Key": archive_key})

    daily = list_backups(client, bucket, DAILY_PREFIX)
    weekly = list_backups(client, bucket, WEEKLY_PREFIX)
    candidates = sorted(set(stale_daily(daily) + stale_weekly(weekly)))
    manifest = {
        "version": 1,
        "createdAt": now.isoformat(),
        "bucket": bucket,
        "uploaded": {"daily": archive_key, "weekly": weekly_key, "encryptedSha256": sha256(args.archive), "sourceSha256": args.source_sha256},
        "retention": {"dailyKeep": 14, "weeklyKeep": 8, "deletionCandidates": candidates, "applied": args.apply_retention},
    }
    args.manifest.parent.mkdir(parents=True, exist_ok=True)
    args.manifest.write_text(json.dumps(manifest, sort_keys=True) + "\n", encoding="utf-8")
    manifest_key = f"manifests/retention/{args.manifest.name}"
    client.upload_file(str(args.manifest), bucket, manifest_key, ExtraArgs={"ContentType": "application/json"})
    deletions = candidates if args.apply_retention else []
    for key in deletions:
        client.delete_object(Bucket=bucket, Key=key)
    print(json.dumps({"uploaded": True, "daily": archive_key, "weekly": weekly_key is not None, "deleted": len(deletions), "manifest": manifest_key}))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"offsite backup failed: {error}", file=sys.stderr)
        raise SystemExit(1)
