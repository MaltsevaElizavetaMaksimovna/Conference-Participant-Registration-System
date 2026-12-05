"""Текст согласия на онлайн-запись для отдельной конференции."""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("conference", sa.Column("signup_consent_text", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("conference", "signup_consent_text")
