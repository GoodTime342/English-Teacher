"""teachers to choose from, the full data of each turn, AI usage logs, the examiner's findings, mistake cards, learner memory, background jobs

Revision ID: 0030
Revises: 0029
Create Date: 2026-11-07 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0030'
down_revision: Union[str, Sequence[str], None] = '0029'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'teacher_personas',
        sa.Column('id', sa.String(40), primary_key=True),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(80), nullable=False),
        sa.Column('gender', sa.String(10), nullable=False),
        sa.Column('age_band', sa.String(10), nullable=False),
        sa.Column('personality', sa.Text(), nullable=False),
        sa.Column('switch_greeting', sa.Text(), nullable=False),
        sa.Column('address', sa.JSON(), nullable=False),
        sa.Column('fillers', sa.JSON(), nullable=False),
        sa.Column('voice', sa.JSON(), nullable=True),
        sa.Column('avatar_key', sa.String(200), nullable=True),
        sa.Column('status', sa.String(12), nullable=False),
        sa.Column('reviewed_by', sa.String(120), nullable=True),
        sa.Column('reviewed_at', TS, nullable=True),
        sa.Column('updated_at', TS, nullable=False),
    )
    op.create_index('ix_teacher_personas_status', 'teacher_personas', ['status'])

    with op.batch_alter_table('users') as batch:
        batch.add_column(sa.Column('age_band', sa.String(10), nullable=True))
        batch.add_column(sa.Column('gender', sa.String(10), nullable=True))
        batch.add_column(sa.Column('persona_id', sa.String(40), nullable=True))
        batch.create_foreign_key('fk_users_persona', 'teacher_personas', ['persona_id'], ['id'], ondelete='SET NULL')

    with op.batch_alter_table('sessions') as batch:
        batch.alter_column('scenario_id', existing_type=sa.String(60), nullable=True)
        batch.add_column(sa.Column('channel', sa.String(10), nullable=False, server_default='text'))
        batch.add_column(sa.Column('mode', sa.String(12), nullable=False, server_default='scenario'))
        batch.add_column(sa.Column('persona_id', sa.String(40), nullable=True))
        batch.add_column(sa.Column('prompt_version', sa.String(160), nullable=True))
        batch.add_column(sa.Column('snapshot', sa.JSON(), nullable=True))
        batch.create_foreign_key('fk_sessions_persona', 'teacher_personas', ['persona_id'], ['id'], ondelete='SET NULL')

    with op.batch_alter_table('messages') as batch:
        batch.add_column(sa.Column('content', sa.JSON(), nullable=True))
        batch.add_column(sa.Column('turn_id', sa.String(40), nullable=True))
        batch.add_column(sa.Column('guard_flags', sa.JSON(), nullable=True))
        batch.add_column(sa.Column('tool_statuses', sa.JSON(), nullable=True))
        batch.add_column(sa.Column('created_at', TS, nullable=True))
        batch.add_column(sa.Column('persona_id', sa.String(40), nullable=True))
        batch.create_foreign_key('fk_messages_persona', 'teacher_personas', ['persona_id'], ['id'], ondelete='SET NULL')
    op.create_index('ix_messages_turn_id', 'messages', ['turn_id'])

    op.create_table(
        'ai_usage_logs',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('session_id', sa.Uuid(), sa.ForeignKey('sessions.id', ondelete='SET NULL'), nullable=True),
        sa.Column('turn_id', sa.String(40), nullable=True),
        sa.Column('role', sa.String(12), nullable=False),
        sa.Column('provider', sa.String(40), nullable=False),
        sa.Column('model', sa.String(80), nullable=False),
        sa.Column('prompt_version', sa.String(160), nullable=True),
        sa.Column('channel', sa.String(10), nullable=True),
        sa.Column('mode', sa.String(12), nullable=True),
        sa.Column('input_tokens', sa.Integer(), nullable=False),
        sa.Column('output_tokens', sa.Integer(), nullable=False),
        sa.Column('cache_read_tokens', sa.Integer(), nullable=False),
        sa.Column('cache_write_tokens', sa.Integer(), nullable=False),
        sa.Column('cost_usd', sa.Float(), nullable=True),
        sa.Column('ttft_ms', sa.Integer(), nullable=True),
        sa.Column('total_ms', sa.Integer(), nullable=True),
        sa.Column('stop_reason', sa.String(20), nullable=True),
        sa.Column('fallback_used', sa.Boolean(), nullable=False),
        sa.Column('cancelled', sa.Boolean(), nullable=False),
        sa.Column('guard_flags', sa.JSON(), nullable=True),
        sa.Column('created_at', TS, nullable=False),
    )
    op.create_index('ix_ai_usage_logs_session_id', 'ai_usage_logs', ['session_id'])
    op.create_index('ix_ai_usage_logs_user_created', 'ai_usage_logs', ['user_id', 'created_at'])

    op.create_table(
        'language_feedback',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('message_id', sa.Integer(), sa.ForeignKey('messages.id', ondelete='CASCADE'), nullable=False, unique=True),
        sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('edits', sa.JSON(), nullable=False),
        sa.Column('scores', sa.JSON(), nullable=True),
        sa.Column('better_version', sa.Text(), nullable=True),
        sa.Column('target_structure_used', sa.Boolean(), nullable=True),
        sa.Column('transcript_suspect', sa.Boolean(), nullable=False),
        sa.Column('prompt_version', sa.String(160), nullable=True),
        sa.Column('model', sa.String(80), nullable=True),
        sa.Column('created_at', TS, nullable=False),
    )
    op.create_index('ix_language_feedback_user_id', 'language_feedback', ['user_id'])

    op.create_table(
        'mistake_cards',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('type', sa.String(20), nullable=False),
        sa.Column('subtype', sa.String(60), nullable=False),
        sa.Column('original', sa.Text(), nullable=False),
        sa.Column('corrected', sa.Text(), nullable=False),
        sa.Column('corrected_key', sa.String(200), nullable=False),
        sa.Column('explanation_vi', sa.Text(), nullable=False),
        sa.Column('explanation_version', sa.Integer(), nullable=True),
        sa.Column('seen_count', sa.Integer(), nullable=False),
        sa.Column('status', sa.String(12), nullable=False),
        sa.Column('first_message_id', sa.Integer(), sa.ForeignKey('messages.id', ondelete='SET NULL'), nullable=True),
        sa.Column('created_at', TS, nullable=False),
        sa.Column('updated_at', TS, nullable=False),
    )
    op.create_index('uq_mistake_card', 'mistake_cards', ['user_id', 'subtype', 'corrected_key'], unique=True)

    op.create_table(
        'learner_memory',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('key', sa.String(40), nullable=False),
        sa.Column('value', sa.JSON(), nullable=False),
        sa.Column('kind', sa.String(10), nullable=False),
        sa.Column('evidence', sa.JSON(), nullable=False),
        sa.Column('confidence', sa.Float(), nullable=False),
        sa.Column('updated_at', TS, nullable=False),
    )
    op.create_index('uq_learner_memory', 'learner_memory', ['user_id', 'key'], unique=True)

    op.create_table(
        'llm_jobs',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('job_name', sa.String(40), nullable=False),
        sa.Column('key', sa.String(120), nullable=False, unique=True),
        sa.Column('payload', sa.JSON(), nullable=False),
        sa.Column('status', sa.String(10), nullable=False),
        sa.Column('attempts', sa.Integer(), nullable=False),
        sa.Column('run_after', TS, nullable=False),
        sa.Column('last_error', sa.Text(), nullable=True),
        sa.Column('created_at', TS, nullable=False),
        sa.Column('updated_at', TS, nullable=False),
    )
    op.create_index('ix_llm_jobs_pending', 'llm_jobs', ['status', 'run_after'])


def downgrade() -> None:
    """Downgrade schema."""
    for table in ('llm_jobs', 'learner_memory', 'mistake_cards', 'language_feedback', 'ai_usage_logs'):
        op.drop_table(table)
    op.drop_index('ix_messages_turn_id', table_name='messages')
    with op.batch_alter_table('messages') as batch:
        batch.drop_constraint('fk_messages_persona', type_='foreignkey')
        for column in ('persona_id', 'created_at', 'tool_statuses', 'guard_flags', 'turn_id', 'content'):
            batch.drop_column(column)
    with op.batch_alter_table('sessions') as batch:
        batch.drop_constraint('fk_sessions_persona', type_='foreignkey')
        for column in ('snapshot', 'prompt_version', 'persona_id', 'mode', 'channel'):
            batch.drop_column(column)
        batch.alter_column('scenario_id', existing_type=sa.String(60), nullable=False)
    with op.batch_alter_table('users') as batch:
        batch.drop_constraint('fk_users_persona', type_='foreignkey')
        for column in ('persona_id', 'gender', 'age_band'):
            batch.drop_column(column)
    op.drop_table('teacher_personas')
