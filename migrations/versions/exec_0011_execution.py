"""Additive execution bindings; schema only, no backfill or destructive downgrade."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
revision="exec_0011"
down_revision="proc_0010"
branch_labels=None
depends_on=None


def upgrade():
    op.create_table('p1_executions',
        sa.Column('execution_id',sa.Uuid(),nullable=False,primary_key=True),
        sa.Column('batch_id',sa.Uuid(),nullable=False),
        sa.Column('plan_id',sa.Uuid(),nullable=False),
        sa.Column('plan_revision',sa.Integer(),nullable=False),
        sa.Column('organization_id',sa.Uuid(),nullable=False),
        sa.Column('site_id',sa.Uuid(),nullable=False),
        sa.Column('revision',sa.Integer(),nullable=False),
        sa.Column('actual_portions',sa.Integer(),nullable=True),
        sa.Column('provenance',sa.String(length=1000),nullable=False),
        sa.Column('recorded_at',sa.DateTime(timezone=True),nullable=False),
        sa.CheckConstraint('actual_portions IS NULL OR actual_portions >= 0',name='execution_portions'),
        sa.CheckConstraint('revision > 0',name='execution_revision'),
        sa.ForeignKeyConstraint(['site_id', 'organization_id'],['sites.site_id', 'sites.organization_id']),
        sa.ForeignKeyConstraint(['batch_id'],['p1_production_batches.batch_id']),
        sa.ForeignKeyConstraint(['plan_id'],['p1_service_plans.plan_id']),
        sa.UniqueConstraint('batch_id',name='execution_batch_identity'))
    op.create_table('p1_execution_inputs',
        sa.Column('execution_id',sa.Uuid(),nullable=False,primary_key=True),
        sa.Column('io_id',sa.Uuid(),nullable=False,primary_key=True),
        sa.Column('movement_id',sa.Uuid(),nullable=False),
        sa.Column('provenance',sa.String(length=1000),nullable=False),
        sa.ForeignKeyConstraint(['io_id'],['p1_batch_io.io_id']),
        sa.ForeignKeyConstraint(['execution_id'],['p1_executions.execution_id']),
        sa.ForeignKeyConstraint(['movement_id'],['p1_inventory_movements.movement_id']),
        sa.UniqueConstraint('io_id'),
        sa.UniqueConstraint('movement_id'))
    op.create_table('p1_execution_dispatches',
        sa.Column('dispatch_id',sa.Uuid(),nullable=False,primary_key=True),
        sa.Column('execution_id',sa.Uuid(),nullable=False),
        sa.Column('recipient_ref',sa.String(length=120),nullable=False),
        sa.Column('dispatched_portions',sa.Integer(),nullable=True),
        sa.Column('served_portions',sa.Integer(),nullable=True),
        sa.Column('leftover_event_id',sa.Uuid(),nullable=True),
        sa.Column('provenance',sa.String(length=1000),nullable=False),
        sa.Column('occurred_at',sa.DateTime(timezone=True),nullable=False),
        sa.Column('recorded_at',sa.DateTime(timezone=True),nullable=False),
        sa.CheckConstraint('dispatched_portions IS NULL OR dispatched_portions >= 0',name='execution_dispatch_count'),
        sa.CheckConstraint('served_portions IS NULL OR served_portions >= 0',name='execution_served_count'),
        sa.ForeignKeyConstraint(['execution_id'],['p1_executions.execution_id']),
        sa.ForeignKeyConstraint(['leftover_event_id'],['waste_events.event_id']))
    op.create_index('ix_p1_execution_dispatches_execution_id','p1_execution_dispatches',['execution_id'])
    op.create_table('p1_execution_operations',
        sa.Column('operation_id',sa.Uuid(),nullable=False,primary_key=True),
        sa.Column('execution_id',sa.Uuid(),nullable=False),
        sa.Column('action',sa.String(length=16),nullable=False),
        sa.Column('business_operation_ref',sa.String(length=120),nullable=False),
        sa.Column('payload_sha256',sa.String(length=64),nullable=False),
        sa.Column('actor_principal_id',sa.Uuid(),nullable=False),
        sa.Column('provenance',sa.String(length=1000),nullable=False),
        sa.Column('before',postgresql.JSONB(),nullable=True),
        sa.Column('result',postgresql.JSONB(),nullable=False),
        sa.Column('recorded_at',sa.DateTime(timezone=True),nullable=False),
        sa.CheckConstraint("action IN ('create','inputs','portions','dispatch')",name='execution_operation_action'),
        sa.ForeignKeyConstraint(['execution_id'],['p1_executions.execution_id']),
        sa.ForeignKeyConstraint(['actor_principal_id'],['auth_principals.principal_id']),
        sa.UniqueConstraint('execution_id','business_operation_ref',name='execution_operation_identity'))
    op.create_index('ix_p1_execution_operations_execution_id','p1_execution_operations',['execution_id'])


def downgrade():
    raise RuntimeError("Execution, stock and recipient history protected; use a forward fix")
