"""words a learner adds for themselves

Revision ID: 0004
Revises: 0003
Create Date: 2026-10-25 16:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0004'
down_revision: Union[str, Sequence[str], None] = '0003'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('vocab_words', sa.Column('user_id', sa.Uuid(), nullable=True))
    op.create_foreign_key('vocab_words_user_id_fkey', 'vocab_words', 'users', ['user_id'], ['id'], ondelete='CASCADE')
    op.create_index(op.f('ix_vocab_words_user_id'), 'vocab_words', ['user_id'], unique=False)
    # (word, pos) was unique for the whole table; now it is unique for the shared list and again for each learner's own words
    op.drop_constraint('vocab_words_word_pos_key', 'vocab_words', type_='unique')
    op.create_index('uq_vocab_shared', 'vocab_words', ['word', 'pos'], unique=True, postgresql_where=sa.text('user_id IS NULL'))
    op.create_index('uq_vocab_own', 'vocab_words', ['user_id', 'word', 'pos'], unique=True, postgresql_where=sa.text('user_id IS NOT NULL'))


def downgrade() -> None:
    """Downgrade schema."""
    op.execute('DELETE FROM vocab_words WHERE user_id IS NOT NULL')
    op.drop_index('uq_vocab_own', table_name='vocab_words')
    op.drop_index('uq_vocab_shared', table_name='vocab_words')
    op.create_unique_constraint('vocab_words_word_pos_key', 'vocab_words', ['word', 'pos'])
    op.drop_index(op.f('ix_vocab_words_user_id'), table_name='vocab_words')
    op.drop_constraint('vocab_words_user_id_fkey', 'vocab_words', type_='foreignkey')
    op.drop_column('vocab_words', 'user_id')
