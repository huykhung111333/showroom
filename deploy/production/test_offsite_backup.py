import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location("backup", Path(__file__).with_name("offsite-backup-r2.py"))
backup = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"boto3": Mock()}):
    spec.loader.exec_module(backup)


class RetentionTest(unittest.TestCase):
    def run_upload(self, apply=False, manifest_failure=False):
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "showroom-20260906T120000Z-test.dump.cms"
            archive.write_bytes(b"encrypted fixture")
            manifest = Path(directory) / "manifest.json"
            client = Mock()
            if manifest_failure:
                client.upload_file.side_effect = [None, RuntimeError("manifest unavailable")]
            argv = ["backup", "--archive", str(archive), "--source-sha256", "a" * 64, "--manifest", str(manifest)]
            if apply:
                argv.append("--apply-retention")
            with patch.object(backup.boto3, "client", return_value=client), patch.object(backup, "list_backups", return_value=[]), patch.object(backup, "stale_daily", return_value=["postgres/daily/old.dump.cms"]), patch.dict(os.environ, {key: "fixture" for key in ["R2_BUCKET_NAME", "R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]}), patch.object(sys, "argv", argv):
                if manifest_failure:
                    with self.assertRaises(RuntimeError):
                        backup.main()
                else:
                    backup.main()
            return client, json.loads(manifest.read_text())

    def test_default_preserves_old_backups(self):
        client, manifest = self.run_upload()
        client.delete_object.assert_not_called()
        self.assertFalse(manifest["retention"]["applied"])

    def test_explicit_retention_deletes_only_manifest_candidates(self):
        client, manifest = self.run_upload(apply=True)
        client.delete_object.assert_called_once_with(Bucket="fixture", Key=manifest["retention"]["deletionCandidates"][0])

    def test_manifest_failure_prevents_deletion(self):
        client, _ = self.run_upload(apply=True, manifest_failure=True)
        client.delete_object.assert_not_called()


if __name__ == "__main__":
    unittest.main()
