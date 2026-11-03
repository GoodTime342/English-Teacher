"""the arena: XP for every kind of practice, friends, vocabulary duels

Revision ID: 0029
Revises: 0028
Create Date: 2026-11-03 15:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0029'
down_revision: Union[str, Sequence[str], None] = '0028'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    insp = sa.inspect(op.get_bind())
    if 'invite_code' not in {c['name'] for c in insp.get_columns('users')}:
        op.add_column('users', sa.Column('invite_code', sa.String(12), nullable=True))
        op.create_index('ix_users_invite_code', 'users', ['invite_code'], unique=True)
    tables = insp.get_table_names()
    if 'xp_events' not in tables:
        op.create_table(
            'xp_events',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('kind', sa.String(12), nullable=False),
            sa.Column('amount', sa.Integer(), nullable=False),
            sa.Column('day', sa.Date(), nullable=False),
            sa.Column('at', sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index('ix_xp_events_user_day', 'xp_events', ['user_id', 'day'])
    if 'friendships' not in tables:
        op.create_table(
            'friendships',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('friend_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('accepted_at', sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index('ix_friendships_user_id', 'friendships', ['user_id'])
        op.create_index('ix_friendships_friend_id', 'friendships', ['friend_id'])
    if 'duels' not in tables:
        op.create_table(
            'duels',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('challenger_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('opponent_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('source', sa.String(60), nullable=False),
            sa.Column('questions', sa.JSON(), nullable=False),
            sa.Column('status', sa.String(10), nullable=False),
            sa.Column('winner_id', sa.Uuid(), nullable=True),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('expires_at', sa.DateTime(timezone=True), nullable=True),
            sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index('ix_duels_challenger_id', 'duels', ['challenger_id'])
        op.create_index('ix_duels_opponent_id', 'duels', ['opponent_id'])
    if 'duel_plays' not in tables:
        op.create_table(
            'duel_plays',
            sa.Column('duel_id', sa.Integer(), sa.ForeignKey('duels.id', ondelete='CASCADE'), primary_key=True),
            sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
            sa.Column('answers', sa.JSON(), nullable=False),
            sa.Column('shown_at', sa.DateTime(timezone=True), nullable=True),
            sa.Column('score', sa.Integer(), nullable=False),
            sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
        )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('duel_plays')
    op.drop_table('duels')
    op.drop_table('friendships')
    op.drop_table('xp_events')
    op.drop_index('ix_users_invite_code', table_name='users')
    op.drop_column('users', 'invite_code')
