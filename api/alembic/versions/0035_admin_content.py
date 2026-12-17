"""admin content: which shared words and placement questions an admin changed (so the seed leaves them alone), and hidden questions

Revision ID: 0035
Revises: 0034
Create Date: 2026-12-17 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0035'
down_revision: Union[str, Sequence[str], None] = '0034'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('vocab_words', sa.Column('edited', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column('placement_questions', sa.Column('source', sa.String(length=10), nullable=False, server_default='seed'))
    op.add_column('placement_questions', sa.Column('active', sa.Boolean(), nullable=False, server_default=sa.true()))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('placement_questions', 'active')
    op.drop_column('placement_questions', 'source')
    op.drop_column('vocab_words', 'edited')
