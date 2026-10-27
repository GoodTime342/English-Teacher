"""the CEFR level Gemini gave the words that have none

Revision ID: 0024
Revises: 0023
Create Date: 2026-11-07 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0024'
down_revision: Union[str, Sequence[str], None] = '0023'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    have = {c['name'] for c in sa.inspect(op.get_bind()).get_columns('vocab_words')}
    if 'level_ai' not in have:
        op.add_column('vocab_words', sa.Column('level_ai', sa.String(length=2), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('vocab_words', 'level_ai')
