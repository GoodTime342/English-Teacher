"""personal learning paths

Revision ID: 0017
Revises: 0016
Create Date: 2026-10-30 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0017'
down_revision: Union[str, Sequence[str], None] = '0016'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    if sa.inspect(op.get_bind()).has_table('learning_paths'):
        return
    op.create_table(
        'learning_paths',
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('target_level', sa.String(length=2), nullable=False),
        sa.Column('minutes', sa.Integer(), nullable=False),
        sa.Column('start_level', sa.String(length=2), nullable=False),
        sa.Column('plan', sa.JSON(), nullable=False),
        sa.Column('source', sa.String(length=10), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id'),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('learning_paths')
