"""Exercise migration and repeatable recovery in the disposable CI Compose project."""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "autoupdate"))

from compose_update import Compose
from migration import Migration


def main():
    if os.environ.get("COMPOSE_PROJECT_NAME") != "regsys-backup-ci":
        raise SystemExit("This test only runs in the disposable regsys-backup-ci project")
    compose = Compose.__new__(Compose)
    compose.command = ["docker", "compose"]
    source_revision = "0003"
    target_revision = "0004"
    compose.stop_writers()
    compose.call(
        "prepare old schema",
        "run", "-T", "--rm", "--no-deps", "api", "python", "-m", "alembic",
        "downgrade", source_revision,
    )
    count = conference_count(compose)
    assert int(count) > 0
    migration = Migration("v0.0.1", source_revision, target_revision)
    migration.snapshot(compose)
    migration.migrate(compose)
    assert compose.revisions() == {target_revision}
    migration.restore(compose)
    migration.restore(compose)
    assert compose.revisions() == {source_revision}
    assert conference_count(compose) == count
    print("Alembic transition and repeated database rollback passed")


def conference_count(compose):
    return compose.call(
        "count existing conferences", "exec", "-T", "db", "psql", "-XAt",
        "-v", "ON_ERROR_STOP=1", "-U", "regsys", "-d", "regsys", "-c",
        "SELECT count(*) FROM conference",
    )


if __name__ == "__main__":
    main()
