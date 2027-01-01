"""Additive service planning; no historical allocation inference or backfill."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "plan_0009"
down_revision = "p0_0008"
branch_labels = None
depends_on = None


def upgrade():
    op.create_unique_constraint("p1_menu_scope_key", "p1_menus", ["menu_id", "site_id", "organization_id"])
    op.create_table("p1_service_plans",
        sa.Column("plan_id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("site_id", sa.Uuid(), nullable=False),
        sa.Column("operation_date", sa.Date(), nullable=False),
        sa.Column("service_ref", sa.String(120), nullable=False),
        sa.Column("menu_id", sa.Uuid(), nullable=False),
        sa.Column("total_portions", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("provenance", sa.String(1000), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finalized_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["site_id", "organization_id"], ["sites.site_id", "sites.organization_id"]),
        sa.ForeignKeyConstraint(["menu_id", "site_id", "organization_id"],
                                ["p1_menus.menu_id", "p1_menus.site_id", "p1_menus.organization_id"]),
        sa.UniqueConstraint("organization_id", "site_id", "operation_date", "service_ref", "menu_id",
                            name="p1_service_plan_identity"),
        sa.CheckConstraint("total_portions IS NULL OR total_portions >= 0", name="p1_plan_total_nonnegative"),
        sa.CheckConstraint("revision > 0", name="p1_plan_revision"),
        sa.CheckConstraint("status IN ('draft','finalized')", name="p1_plan_status"),
        sa.CheckConstraint("(status = 'draft' AND finalized_at IS NULL) OR (status = 'finalized' AND total_portions IS NOT NULL AND finalized_at IS NOT NULL)", name="p1_plan_finalization"),
        sa.CheckConstraint("length(trim(service_ref)) > 0 AND length(trim(provenance)) > 0", name="p1_plan_source"))
    op.create_table("p1_service_allocations",
        sa.Column("allocation_id", sa.Uuid(), primary_key=True),
        sa.Column("plan_id", sa.Uuid(), sa.ForeignKey("p1_service_plans.plan_id"), nullable=False),
        sa.Column("recipient_ref", sa.String(120), nullable=False),
        sa.Column("allocated_portions", sa.Integer(), nullable=True),
        sa.Column("provenance", sa.String(1000), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("plan_id", "recipient_ref", name="p1_service_allocation_identity"),
        sa.CheckConstraint("allocated_portions IS NULL OR allocated_portions >= 0", name="p1_allocation_nonnegative"),
        sa.CheckConstraint("length(trim(recipient_ref)) > 0 AND length(trim(provenance)) > 0", name="p1_allocation_source"))
    op.create_index("ix_p1_service_allocations_plan_id", "p1_service_allocations", ["plan_id"])
    op.create_table("p1_service_plan_operations",
        sa.Column("operation_id", sa.Uuid(), primary_key=True),
        sa.Column("plan_id", sa.Uuid(), sa.ForeignKey("p1_service_plans.plan_id"), nullable=False),
        sa.Column("action", sa.String(16), nullable=False),
        sa.Column("subject_ref", sa.String(120), nullable=False),
        sa.Column("business_operation_ref", sa.String(120), nullable=False),
        sa.Column("payload_sha256", sa.String(64), nullable=False),
        sa.Column("actor_principal_id", sa.Uuid(), sa.ForeignKey("auth_principals.principal_id"), nullable=False),
        sa.Column("provenance", sa.String(1000), nullable=False),
        sa.Column("before", postgresql.JSONB(), nullable=True),
        sa.Column("result", postgresql.JSONB(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("plan_id", "action", "subject_ref", "business_operation_ref", name="p1_service_operation_identity"),
        sa.CheckConstraint("action IN ('create','total','allocate','finalize')", name="p1_plan_operation_action"),
        sa.CheckConstraint("length(trim(business_operation_ref)) > 0 AND length(trim(provenance)) > 0", name="p1_plan_operation_source"))
    op.create_index("ix_p1_service_plan_operations_plan_id", "p1_service_plan_operations", ["plan_id"])


def downgrade():
    raise RuntimeError("Service-plan allocation/audit history is protected; use a forward fix")
