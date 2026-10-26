"""the part of speech, level and picture a learner gave a word they added

Revision ID: 0021
Revises: 0020
Create Date: 2026-11-04 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0021'
down_revision: Union[str, Sequence[str], None] = '0020'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

COLUMNS = (('my_pos', sa.String(length=20)), ('my_level', sa.String(length=2)), ('my_image_key', sa.String(length=200)), ('my_image_credit', sa.String(length=400)))


def upgrade() -> None:
    """Upgrade schema."""
    have = {c['name'] for c in sa.inspect(op.get_bind()).get_columns('user_vocab')}
    for name, kind in COLUMNS:
        if name not in have:
            op.add_column('user_vocab', sa.Column(name, kind, nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    for name, _kind in reversed(COLUMNS):
        op.drop_column('user_vocab', name)
