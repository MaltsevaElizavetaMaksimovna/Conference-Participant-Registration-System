"""Безопасное удаление из админки: история печати без принтера и очистка журнала изменений.

Revision ID: 0005
Revises: 0004
"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # После удаления принтера задания остаются в истории, но без ссылки на него.
    op.alter_column(
        "print_job",
        "printer_id",
        existing_type=sa.BigInteger(),
        nullable=True,
    )

    # Сотрудник остаётся в системе после удаления его роли — без роли и без входа.
    op.drop_constraint("fk_staff_user_role_id_role", "staff_user", type_="foreignkey")
    op.alter_column(
        "staff_user",
        "role_id",
        existing_type=sa.BigInteger(),
        nullable=True,
    )
    op.create_foreign_key(
        "fk_staff_user_role_id_role",
        "staff_user",
        "role",
        ["role_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # Код агента печати больше не используется: терминал и принтер подключаются
    # подтверждением заявки по коду конференции, агент получает обычный токен.
    op.drop_index("uq_printer_pairing_code_hash", table_name="printer")
    op.drop_column("printer", "pairing_code_expires_at")
    op.drop_column("printer", "pairing_code_hash")

    # Журнал изменений остаётся append-only. Удалять его строки можно только в
    # транзакции явной очистки конференции (delete_conference выставляет этот GUC).
    op.execute(
        """
        CREATE OR REPLACE FUNCTION change_log_append_only() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF TG_OP = 'DELETE'
               AND current_setting('regsys.allow_change_log_purge', true) = 'on' THEN
                RETURN OLD;
            END IF;
            RAISE EXCEPTION 'change_log is append-only (% not allowed)', TG_OP
                USING ERRCODE = 'restrict_violation';
        END;
        $$
        """
    )


def downgrade() -> None:
    op.execute(
        """
        CREATE OR REPLACE FUNCTION change_log_append_only() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'change_log is append-only (% not allowed)', TG_OP
                USING ERRCODE = 'restrict_violation';
        END;
        $$
        """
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

    op.execute(
        "UPDATE staff_user SET role_id = (SELECT min(id) FROM role) "
        "WHERE role_id IS NULL AND EXISTS (SELECT 1 FROM role)"
    )
    op.drop_constraint("fk_staff_user_role_id_role", "staff_user", type_="foreignkey")
    op.alter_column(
        "staff_user",
        "role_id",
        existing_type=sa.BigInteger(),
        nullable=False,
    )
    op.create_foreign_key(
        "fk_staff_user_role_id_role",
        "staff_user",
        "role",
        ["role_id"],
        ["id"],
    )

    op.alter_column(
        "print_job",
        "printer_id",
        existing_type=sa.BigInteger(),
        nullable=False,
    )
