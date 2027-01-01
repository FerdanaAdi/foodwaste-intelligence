"""Additive staged dispatch observations and permanent per-dispatch finalization."""
from alembic import op
import sqlalchemy as sa
revision="obs_0012"
down_revision="exec_0011"
branch_labels=None
depends_on=None

def upgrade():
    # Nullable for existing history; no invented observations, counts or finalization.
    op.add_column("p1_execution_dispatches",sa.Column("dispatch_revision",sa.Integer(),nullable=True))
    op.add_column("p1_execution_dispatches",sa.Column("finalized_at",sa.DateTime(timezone=True),nullable=True))
    op.add_column("p1_execution_dispatches",sa.Column("finalized_by",sa.Uuid(),nullable=True))
    op.add_column("p1_execution_dispatches",sa.Column("finalization_provenance",sa.String(1000),nullable=True))
    op.create_foreign_key("fk_dispatch_finalized_by","p1_execution_dispatches","auth_principals",["finalized_by"],["principal_id"])
    op.create_check_constraint("dispatch_revision_nonnegative","p1_execution_dispatches","dispatch_revision IS NULL OR dispatch_revision >= 0")
    op.create_check_constraint("dispatch_finalization_consistent","p1_execution_dispatches",
        "(finalized_at IS NULL AND finalized_by IS NULL AND finalization_provenance IS NULL) OR "
        "(finalized_at IS NOT NULL AND finalized_by IS NOT NULL AND finalization_provenance IS NOT NULL AND length(trim(finalization_provenance)) > 0)")
    # Replace only the named action CHECK, widening it transactionally; no history DML.
    op.drop_constraint("execution_operation_action","p1_execution_operations",type_="check")
    op.create_check_constraint("execution_operation_action","p1_execution_operations",
        "action IN ('create','inputs','portions','dispatch','observe','finalize')")
    op.create_table("p1_dispatch_observations",
        sa.Column("observation_id",sa.Uuid(),primary_key=True),
        sa.Column("dispatch_id",sa.Uuid(),nullable=False),
        sa.Column("dispatch_revision",sa.Integer(),nullable=False),
        sa.Column("business_operation_ref",sa.String(120),nullable=False),
        sa.Column("served_portions",sa.Integer(),nullable=True),
        sa.Column("leftover_event_id",sa.Uuid(),nullable=True),
        sa.Column("provenance",sa.String(1000),nullable=False),
        sa.Column("actor_principal_id",sa.Uuid(),nullable=False),
        sa.Column("occurred_at",sa.DateTime(timezone=True),nullable=False),
        sa.Column("recorded_at",sa.DateTime(timezone=True),nullable=False),
        sa.ForeignKeyConstraint(["dispatch_id"],["p1_execution_dispatches.dispatch_id"]),
        sa.ForeignKeyConstraint(["leftover_event_id"],["waste_events.event_id"]),
        sa.ForeignKeyConstraint(["actor_principal_id"],["auth_principals.principal_id"]),
        sa.UniqueConstraint("dispatch_id","dispatch_revision",name="dispatch_observation_revision"),
        sa.CheckConstraint("dispatch_revision > 0",name="dispatch_observation_positive_revision"),
        sa.CheckConstraint("served_portions IS NULL OR served_portions >= 0",name="dispatch_observed_served"),
        sa.CheckConstraint("served_portions IS NOT NULL OR leftover_event_id IS NOT NULL",name="dispatch_observation_has_fact"))
    op.create_index("ix_p1_dispatch_observations_dispatch_id","p1_dispatch_observations",["dispatch_id"])

def downgrade():
    raise RuntimeError("Dispatch observations and finalization history protected; use a forward fix")
