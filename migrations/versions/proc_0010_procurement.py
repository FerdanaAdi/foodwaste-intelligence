"""Additive procurement observations; no backfill or destructive downgrade."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
revision = "proc_0010"
down_revision = "plan_0009"
branch_labels = None
depends_on = None

def upgrade():
    op.create_table("p1_procurement_orders",
        sa.Column("order_id",sa.Uuid(),primary_key=True),
        sa.Column("organization_id",sa.Uuid(),nullable=False),
        sa.Column("site_id",sa.Uuid(),nullable=False),
        sa.Column("operation_date",sa.Date(),nullable=False),
        sa.Column("order_ref",sa.String(120),nullable=False),
        sa.Column("supplier_ref",sa.String(120),nullable=False),
        sa.Column("provenance",sa.String(1000),nullable=False),
        sa.Column("source_status",sa.String(120),nullable=False),
        sa.Column("status",sa.String(16),nullable=False),
        sa.Column("revision",sa.Integer(),nullable=False),
        sa.Column("recorded_at",sa.DateTime(timezone=True),nullable=False),
        sa.ForeignKeyConstraint(["site_id","organization_id"],["sites.site_id","sites.organization_id"]),
        sa.UniqueConstraint("organization_id","site_id","order_ref",name="proc_order_identity"),
        sa.CheckConstraint("status IN ('draft','finalized','cancelled')",name="proc_order_status"),
        sa.CheckConstraint("revision > 0",name="proc_order_revision"))
    op.create_table("p1_procurement_lines",
        sa.Column("line_id",sa.Uuid(),primary_key=True),
        sa.Column("order_id",sa.Uuid(),sa.ForeignKey("p1_procurement_orders.order_id"),nullable=False),
        sa.Column("line_ref",sa.String(120),nullable=False),
        sa.Column("item_code",sa.String(120),nullable=False),
        sa.Column("item_version",sa.String(40),nullable=True),
        sa.Column("original_unit",sa.String(120),nullable=False),
        sa.Column("mass_basis",sa.String(24),nullable=True),
        sa.Column("ordered_quantity",sa.Numeric(),nullable=True),
        sa.Column("provenance",sa.String(1000),nullable=False),
        sa.UniqueConstraint("order_id","line_ref",name="proc_line_identity"),
        sa.CheckConstraint("ordered_quantity IS NULL OR ordered_quantity >= 0",name="proc_line_nonnegative"))
    op.create_table("p1_procurement_allocations",
        sa.Column("allocation_id",sa.Uuid(),primary_key=True),
        sa.Column("line_id",sa.Uuid(),sa.ForeignKey("p1_procurement_lines.line_id"),nullable=False),
        sa.Column("plan_id",sa.Uuid(),sa.ForeignKey("p1_service_plans.plan_id"),nullable=False),
        sa.Column("plan_revision",sa.Integer(),nullable=False),
        sa.Column("quantity",sa.Numeric(),nullable=True),
        sa.Column("provenance",sa.String(1000),nullable=False),
        sa.UniqueConstraint("line_id","plan_id",name="proc_allocation_identity"),
        sa.CheckConstraint("quantity IS NULL OR quantity >= 0",name="proc_allocation_nonnegative"))
    op.create_table("p1_procurement_receipt_lines",
        sa.Column("receipt_line_id",sa.Uuid(),primary_key=True),
        sa.Column("line_id",sa.Uuid(),sa.ForeignKey("p1_procurement_lines.line_id"),nullable=False),
        sa.Column("receipt_id",sa.Uuid(),sa.ForeignKey("p1_receipts.receipt_id"),nullable=False),
        sa.Column("received_quantity",sa.Numeric(),nullable=True),
        sa.Column("original_unit",sa.String(120),nullable=False),
        sa.Column("provenance",sa.String(1000),nullable=False),
        sa.Column("source_status",sa.String(120),nullable=False),
        sa.UniqueConstraint("line_id","receipt_id",name="proc_receipt_line_identity"),
        sa.CheckConstraint("received_quantity IS NULL OR received_quantity >= 0",name="proc_received_nonnegative"))
    op.create_table("p1_procurement_receipt_lots",
        sa.Column("receipt_line_id",sa.Uuid(),sa.ForeignKey("p1_procurement_receipt_lines.receipt_line_id"),primary_key=True),
        sa.Column("lot_id",sa.Uuid(),sa.ForeignKey("p1_lots.lot_id"),primary_key=True),
        sa.UniqueConstraint("lot_id"))
    op.create_table("p1_procurement_operations",
        sa.Column("operation_id",sa.Uuid(),primary_key=True),
        sa.Column("order_id",sa.Uuid(),sa.ForeignKey("p1_procurement_orders.order_id"),nullable=False),
        sa.Column("action",sa.String(16),nullable=False),
        sa.Column("subject_ref",sa.String(120),nullable=False),
        sa.Column("business_operation_ref",sa.String(120),nullable=False),
        sa.Column("payload_sha256",sa.String(64),nullable=False),
        sa.Column("actor_principal_id",sa.Uuid(),sa.ForeignKey("auth_principals.principal_id"),nullable=False),
        sa.Column("provenance",sa.String(1000),nullable=False),
        sa.Column("before",postgresql.JSONB(),nullable=True),
        sa.Column("result",postgresql.JSONB(),nullable=False),
        sa.Column("recorded_at",sa.DateTime(timezone=True),nullable=False),
        sa.UniqueConstraint("order_id","action","subject_ref","business_operation_ref",name="proc_operation_identity"))
    for table,column in [("lines","order_id"),("allocations","line_id"),("receipt_lines","line_id"),("operations","order_id")]:
        op.create_index("ix_p1_procurement_"+table+"_"+column,"p1_procurement_"+table,[column])

def downgrade():
    raise RuntimeError("Procurement, receipt and stock history protected; use a forward fix")
