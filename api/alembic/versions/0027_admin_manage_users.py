"""suspend an account, and a record of what admins do

Revision ID: 0027
Revises: 0026
Create Date: 2026-11-14 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0027'
down_revision: Union[str, Sequence[str], None] = '0026'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    insp = sa.inspect(op.get_bind())
    if 'disabled_at' not in {c['name'] for c in insp.get_columns('users')}:
        op.add_column('users', sa.Column('disabled_at', sa.DateTime(timezone=True), nullable=True))
    if 'admin_actions' in insp.get_table_names():
        return
    op.create_table(
        'admin_actions',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('admin_ref', sa.String(length=8), nullable=False),
        sa.Column('action', sa.String(length=20), nullable=False),
        sa.Column('target_ref', sa.String(length=8), nullable=False),
        sa.Column('detail', sa.String(length=200), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_admin_actions_created_at', 'admin_actions', ['created_at'])


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('admin_actions')
    op.drop_column('users', 'disabled_at')
