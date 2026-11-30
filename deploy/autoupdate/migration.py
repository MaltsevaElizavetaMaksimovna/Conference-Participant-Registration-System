"""Checkpoint the application database before changing its Alembic revision."""

import re

from compose_update import UpdateError, run
from release_bundle import version


class Migration:
    def __init__(self, tag, source, target):
        suffix = "_".join(str(part) for part in version(tag))
        self.checkpoint = f"regsys_checkpoint_{suffix}"
        self.failed = f"regsys_failed_{suffix}"
        self.container = f"regsys-prod-schema-{suffix}"
        self.source = source
        self.target = target

    def sql(self, compose, query, *, timeout=30):
        return compose.call(
            "manage migration checkpoint",
            "exec", "-T", "-e", f"PGOPTIONS=-c statement_timeout={(timeout - 5) * 1000}",
            "db", "psql", "-XAt", "-v", "ON_ERROR_STOP=1",
            "-U", "regsys", "-d", "postgres", "-c", query,
            timeout=timeout,
        )

    def databases(self, compose):
        return set(
            self.sql(
                compose,
                f"SELECT datname FROM pg_database WHERE datname IN "
                f"('regsys', '{self.checkpoint}', '{self.failed}')",
            ).splitlines()
        )

    def check_snapshot_source(self, current):
        if current.revisions() != {self.source} or self.databases(current) != {"regsys"}:
            raise UpdateError("Unexpected database state before migration checkpoint")
        compatible = self.sql(
            current,
            "SELECT datacl IS NULL AND datconnlimit = -1 "
            "AND pg_get_userbyid(datdba) = current_user "
            "AND NOT EXISTS (SELECT FROM pg_db_role_setting WHERE setdatabase = pg_database.oid) "
            "FROM pg_database WHERE datname = 'regsys'",
        )
        if compatible != "t":
            raise UpdateError("Database-specific grants or settings require a manual migration")

    def snapshot(self, current):
        self.check_snapshot_source(current)
        self.sql(current, f"CREATE DATABASE {self.checkpoint} TEMPLATE regsys", timeout=900)

    def migrate(self, candidate):
        candidate.call(
            "apply declared Alembic migration",
            "run", "-T", "--rm", "--no-deps", "--pull", "never",
            "--name", self.container, "--label", "org.regsys.updater.migration=true",
            "--volume", "/home/app",
            "api", "python", "-m", "app.cli", "migrate",
            timeout=900,
        )
        if candidate.revisions() != {self.target}:
            raise UpdateError("Database did not reach the declared target revision")

    def stop_migration(self):
        container = run(
            "locate unfinished migration container", "docker", "ps", "-aq",
            "--filter", f"name=^/{self.container}$",
            "--filter", "label=org.regsys.updater.migration=true",
            "--filter", "label=com.docker.compose.project=regsys-prod",
        )
        if container:
            if not re.fullmatch(r"[a-f0-9]{12,64}", container):
                raise UpdateError("Unexpected migration container identity")
            run("stop unfinished migration container", "docker", "rm", "-f", container)

    def restore(self, previous):
        self.stop_migration()
        previous.stop_writers()
        databases = self.databases(previous)
        if databases == {"regsys", self.checkpoint}:
            # One transaction makes the swap atomic, including on agent interruption.
            self.sql(
                previous,
                f"BEGIN; ALTER DATABASE regsys RENAME TO {self.failed}; "
                f"ALTER DATABASE {self.checkpoint} RENAME TO regsys; COMMIT;",
            )
        elif databases != {"regsys", self.failed}:
            raise UpdateError("Migration checkpoint is missing or inconsistent")
        if previous.revisions() != {self.source}:
            raise UpdateError("Database revision did not match the rollback checkpoint")

    def discard(self, compose):
        self.sql(compose, f"DROP DATABASE IF EXISTS {self.checkpoint}")
