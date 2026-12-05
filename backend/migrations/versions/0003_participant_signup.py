"""Онлайн-запись и очередь писем."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "conference",
        sa.Column("signup_enabled", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.create_table(
        "participant_signup",
        sa.Column("participant_id", sa.BigInteger(), nullable=False),
        sa.Column("conference_id", sa.BigInteger(), nullable=False),
        sa.Column("email", sa.Text(), nullable=False),
        sa.Column("request_id", sa.Uuid(), nullable=False),
        sa.Column("request_digest", sa.Text(), nullable=False),
        sa.Column("token", sa.Text(), nullable=False),
        sa.Column("consent_text", sa.Text(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("mail_status", sa.Text(), server_default="pending", nullable=False),
        sa.Column("mail_attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column(
            "mail_next_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("participant_id"),
        sa.ForeignKeyConstraint(["participant_id"], ["participant.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["conference_id"], ["conference.id"]),
        sa.UniqueConstraint("conference_id", "email", name="uq_signup_conference_email"),
        sa.UniqueConstraint("conference_id", "request_id", name="uq_signup_conference_request"),
        sa.UniqueConstraint("token"),
    )
    op.create_index(
        "ix_signup_pending_mail",
        "participant_signup",
        ["mail_next_at"],
        postgresql_where=sa.text("mail_status = 'pending'"),
    )


def downgrade() -> None:
    op.drop_table("participant_signup")
    op.drop_column("conference", "signup_enabled")
