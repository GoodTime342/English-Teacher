"""words a learner knows (word sets) and when a word joined a list

Revision ID: 0012
Revises: 0011
Create Date: 2026-10-26 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0012'
down_revision: Union[str, Sequence[str], None] = '0011'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('user_vocab', sa.Column('added_at', sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        'known_words',
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('word_id', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['word_id'], ['vocab_words.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id', 'word_id'),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('known_words')
    op.drop_column('user_vocab', 'added_at')
