"""Время и место конференции, привязка терминала, заявки на подключение.

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-28
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("conference", sa.Column("time_from", sa.Time(), nullable=True))
    op.add_column("conference", sa.Column("time_to", sa.Time(), nullable=True))
    op.add_column("conference", sa.Column("venue", sa.Text(), nullable=True))
    op.add_column("conference", sa.Column("pairing_code_hash", sa.Text(), nullable=True))
    op.add_column(
        "conference",
        sa.Column("pairing_code_created_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "uq_conference_pairing_code_hash",
        "conference",
        ["pairing_code_hash"],
        unique=True,
    )

    op.add_column("printer", sa.Column("pairing_code_hash", sa.Text(), nullable=True))
    op.add_column(
        "printer",
        sa.Column("pairing_code_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "uq_printer_pairing_code_hash",
        "printer",
        ["pairing_code_hash"],
        unique=True,
    )

    op.add_column("terminal", sa.Column("conference_id", sa.BigInteger(), nullable=True))
    op.create_foreign_key(
        "fk_terminal_conference_id_conference",
        "terminal",
        "conference",
        ["conference_id"],
        ["id"],
    )
    op.create_index("ix_terminal_conference_id", "terminal", ["conference_id"], unique=False)
    # Старые терминалы продолжают работать с той конференцией, что была активной.
    op.execute(
        "UPDATE terminal SET conference_id = "
        "(SELECT id FROM conference WHERE is_active LIMIT 1)"
    )

    op.create_table(
        "terminal_pairing",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("conference_id", sa.BigInteger(), nullable=False),
        sa.Column("terminal_id", sa.BigInteger(), nullable=True),
        sa.Column("printer_id", sa.BigInteger(), nullable=True),
        sa.Column("requested_name", sa.Text(), nullable=False),
        sa.Column("secret_hash", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default=sa.text("'pending'"), nullable=False),
        sa.Column("ip", sa.Text(), nullable=True),
        sa.Column("user_agent", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approved_by_user_id", sa.BigInteger(), nullable=True),
        sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'rejected', 'claimed', 'expired')",
            name="ck_terminal_pairing_status",
        ),
        sa.ForeignKeyConstraint(
            ["conference_id"],
            ["conference.id"],
            name="fk_terminal_pairing_conference_id_conference",
        ),
        sa.ForeignKeyConstraint(
            ["terminal_id"],
            ["terminal.id"],
            name="fk_terminal_pairing_terminal_id_terminal",
        ),
        sa.ForeignKeyConstraint(
            ["printer_id"],
            ["printer.id"],
            name="fk_terminal_pairing_printer_id_printer",
        ),
        sa.ForeignKeyConstraint(
            ["approved_by_user_id"],
            ["staff_user.id"],
            name="fk_terminal_pairing_approved_by_user_id_staff_user",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_terminal_pairing"),
    )
    op.create_index(
        "ix_terminal_pairing_conference_status",
        "terminal_pairing",
        ["conference_id", "status", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_terminal_pairing_expires_at",
        "terminal_pairing",
        ["expires_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_terminal_pairing_expires_at", table_name="terminal_pairing")
    op.drop_index("ix_terminal_pairing_conference_status", table_name="terminal_pairing")
    op.drop_table("terminal_pairing")

    op.drop_index("ix_terminal_conference_id", table_name="terminal")
    op.drop_constraint("fk_terminal_conference_id_conference", "terminal", type_="foreignkey")
    op.drop_column("terminal", "conference_id")

    op.drop_index("uq_printer_pairing_code_hash", table_name="printer")
    op.drop_column("printer", "pairing_code_expires_at")
    op.drop_column("printer", "pairing_code_hash")

    op.drop_index("uq_conference_pairing_code_hash", table_name="conference")
    op.drop_column("conference", "pairing_code_created_at")
    op.drop_column("conference", "pairing_code_hash")
    op.drop_column("conference", "venue")
    op.drop_column("conference", "time_to")
    op.drop_column("conference", "time_from")
