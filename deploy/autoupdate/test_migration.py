import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import update
from compose_update import UpdateError
from migration import Migration
from release_bundle import validate_metadata, validate_migration

TAG = "v1.2.0"
DECLARATION = {"from": "0001", "to": "0002"}


class MigrationTests(unittest.TestCase):
    def test_manifest_declares_only_a_revision_pair(self):
        metadata = {
            "version": TAG, "commit": "a" * 40, "platform": "linux/amd64",
            "migration": DECLARATION,
        }
        validate_metadata(metadata, TAG)
        for invalid in (
            {"from": "0001", "to": "0001"},
            {"from": "0001", "to": "b" * 33},
            {"from": "0001", "to": "0002", "unexpected": "value"},
        ):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                validate_migration(invalid)

    def test_migrations_require_a_signed_release_inside_a_scheduled_window(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "release.json").write_text(json.dumps({"migration": DECLARATION}))
            with self.assertRaisesRegex(UpdateError, "signing key"):
                update.release_migration(root, {})
            with self.assertRaisesRegex(UpdateError, "scheduled maintenance"):
                update.release_migration(
                    root, {"release_public_key": "test-key", "maintenance": {"mode": "immediate"}}
                )
            self.assertEqual(
                update.release_migration(root, {"release_public_key": "test-key"}), ("0001", "0002")
            )

    def test_recovery_swaps_the_checkpoint_once_and_checks_its_revision(self):
        migration = Migration(TAG, "0001", "0002")
        previous = Mock()
        previous.revisions.return_value = {"0001"}
        with (
            patch.object(migration, "stop_migration"),
            patch.object(
                migration, "databases",
                side_effect=[{"regsys", migration.checkpoint}, {"regsys", migration.failed}],
            ),
            patch.object(migration, "sql") as sql,
        ):
            migration.restore(previous)
            migration.restore(previous)
        sql.assert_called_once()
        query = sql.call_args.args[1]
        self.assertIn(f"ALTER DATABASE regsys RENAME TO {migration.failed};", query)
        self.assertTrue(query.startswith("BEGIN;") and query.endswith("COMMIT;"))

    def test_interrupted_activation_uses_the_new_database(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            state_path = root / "state.json"
            update.save(state_path, {
                "active_dir": "old", "installed": "v1.1.0", "pending": TAG, "blocked": None,
                "migration": DECLARATION, "activating": True,
            })
            candidate = Mock()
            candidate.revisions.return_value = {"0002"}
            candidate.health.side_effect = [UpdateError("HTTPS probe failed"), None]
            with (
                patch("update.Compose", return_value=candidate),
                patch("update.Migration.discard"),
                patch("update.recover") as recover,
            ):
                with self.assertRaisesRegex(UpdateError, "HTTPS probe failed"):
                    update.update({}, root, False)
                self.assertTrue(update.read_json(state_path)["activating"])
                update.update({}, root, False)
            recover.assert_not_called()
            installed = update.read_json(state_path)
            self.assertEqual(installed["installed"], TAG)
            self.assertIsNone(installed["pending"])
            self.assertNotIn("migration", installed)

    def test_interrupted_migration_rolls_back_before_starting_old_services(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            state_path = root / "state.json"
            update.save(state_path, {
                "active_dir": "old", "installed": "v1.1.0", "pending": TAG,
                "migration": DECLARATION,
            })
            order = []
            previous = Mock()
            previous.restart.side_effect = lambda: order.append("start")
            with (
                patch("update.Compose", return_value=previous),
                patch("update.Migration.restore", side_effect=lambda _: order.append("restore")),
            ):
                update.update({}, root, False)
            self.assertEqual(order, ["restore", "start"])
            self.assertEqual(update.read_json(state_path)["blocked"], TAG)

    def test_adoption_requires_matching_revision_and_healthy_signed_release(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            ready = root / TAG
            ready.mkdir()
            asset = {"digest": "sha256:" + "a" * 64}
            (ready / "asset-digest").write_text(asset["digest"])
            settings = {"release_public_key": "test-key", "repository": "team/project"}
            active = Mock()
            active.revisions.return_value = {"0001"}
            active.call.return_value = "0002"
            with (
                patch("update.GitHubRelease") as github,
                patch("update.verify_offer") as signature,
                patch("update.trusted_local_path"),
                patch("update.Compose", return_value=active),
            ):
                github.return_value.by_tag.return_value = TAG, asset
                with self.assertRaisesRegex(UpdateError, "revisions differ"):
                    update.manual_release(settings, root, TAG, adopt=True)
                self.assertFalse((root / "state.json").exists())
                active.revisions.return_value = {"0002"}
                update.manual_release(settings, root, TAG, adopt=True)
            self.assertEqual(signature.call_count, 2)
            active.health.assert_called_once()
            state = update.read_json(root / "state.json")
            self.assertEqual(state["installed"], TAG)
            self.assertEqual(state["active_dir"], str(ready))


if __name__ == "__main__":
    unittest.main()
