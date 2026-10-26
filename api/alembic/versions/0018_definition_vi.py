"""Vietnamese meaning of a word

Revision ID: 0018
Revises: 0017
Create Date: 2026-10-31 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0018'
down_revision: Union[str, Sequence[str], None] = '0017'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    if 'definition_vi' in {c['name'] for c in sa.inspect(op.get_bind()).get_columns('vocab_words')}:
        return
    op.add_column('vocab_words', sa.Column('definition_vi', sa.Text(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('vocab_words', 'definition_vi')
