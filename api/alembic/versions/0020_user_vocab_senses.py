"""the meanings, definition and example a learner chose for a word they added

Revision ID: 0020
Revises: 0019
Create Date: 2026-11-03 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0020'
down_revision: Union[str, Sequence[str], None] = '0019'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    have = {c['name'] for c in sa.inspect(op.get_bind()).get_columns('user_vocab')}
    for name, kind in (('senses', sa.JSON()), ('my_definition', sa.Text()), ('my_example', sa.Text())):
        if name not in have:
            op.add_column('user_vocab', sa.Column(name, kind, nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('user_vocab', 'my_example')
    op.drop_column('user_vocab', 'my_definition')
    op.drop_column('user_vocab', 'senses')
