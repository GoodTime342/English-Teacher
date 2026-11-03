"""several reasons for learning in users.goal, and the quick vocabulary test

Revision ID: 0028
Revises: 0027
Create Date: 2026-11-03 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0028'
down_revision: Union[str, Sequence[str], None] = '0027'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    insp = sa.inspect(op.get_bind())
    with op.batch_alter_table('users') as batch:
        batch.alter_column('goal', type_=sa.String(200), existing_type=sa.String(40), existing_nullable=False)
    if 'quick' not in {c['name'] for c in insp.get_columns('vocab_tests')}:
        op.add_column('vocab_tests', sa.Column('quick', sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('vocab_tests', 'quick')
    with op.batch_alter_table('users') as batch:
        batch.alter_column('goal', type_=sa.String(40), existing_type=sa.String(200), existing_nullable=False)
