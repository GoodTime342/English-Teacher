"""payments: PayOS orders, the credit book, and credits / premium_until on users

Revision ID: 0033
Revises: 0032
Create Date: 2026-11-30 12:00:00.000000

Kept on purpose after the payment code was taken out again (PR 135 was merged before review): the deploy may already have run it on the
database, and a database at a revision the code does not know stops `alembic upgrade head`. It only adds users.credits, users.premium_until
and the payment_orders and credit_entries tables, which nothing uses until the payment code returns.

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0033'
down_revision: Union[str, Sequence[str], None] = '0032'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('users', sa.Column('credits', sa.Integer(), server_default='0', nullable=False))
    op.add_column('users', sa.Column('premium_until', sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        'payment_orders',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=True),
        sa.Column('order_code', sa.BigInteger(), nullable=False),
        sa.Column('product', sa.String(length=30), nullable=False),
        sa.Column('credits', sa.Integer(), nullable=False),
        sa.Column('premium_days', sa.Integer(), nullable=False),
        sa.Column('amount', sa.Integer(), nullable=False),
        sa.Column('status', sa.String(length=10), nullable=False),
        sa.Column('payment_link_id', sa.String(length=64), nullable=True),
        sa.Column('checkout_url', sa.String(length=300), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('paid_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_payment_orders_user_id'), 'payment_orders', ['user_id'], unique=False)
    op.create_index(op.f('ix_payment_orders_order_code'), 'payment_orders', ['order_code'], unique=True)
    op.create_table(
        'credit_entries',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('delta', sa.Integer(), nullable=False),
        sa.Column('reason', sa.String(length=60), nullable=False),
        sa.Column('order_id', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['order_id'], ['payment_orders.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_credit_entries_user_id'), 'credit_entries', ['user_id'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f('ix_credit_entries_user_id'), table_name='credit_entries')
    op.drop_table('credit_entries')
    op.drop_index(op.f('ix_payment_orders_order_code'), table_name='payment_orders')
    op.drop_index(op.f('ix_payment_orders_user_id'), table_name='payment_orders')
    op.drop_table('payment_orders')
    op.drop_column('users', 'premium_until')
    op.drop_column('users', 'credits')
