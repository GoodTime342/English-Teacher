"""spaced repetition: a memory level for each word on a list

Revision ID: 0016
Revises: 0015
Create Date: 2026-10-30 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0016'
down_revision: Union[str, Sequence[str], None] = '0015'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('user_vocab', sa.Column('level', sa.Integer(), nullable=False, server_default='0'))
    op.add_column('user_vocab', sa.Column('lapses', sa.Integer(), nullable=False, server_default='0'))
    # a word reviewed n times in a row so far starts on level n (at most 6), so what was "learned" (3 in a row) still is
    op.execute("UPDATE user_vocab SET level = CASE WHEN reps > 6 THEN 6 ELSE reps END")


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('user_vocab', 'lapses')
    op.drop_column('user_vocab', 'level')
