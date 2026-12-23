"""Additive procurement observations; existing lots remain the stock ledger."""
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID, uuid4
from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Integer, Numeric, String, UniqueConstraint, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from fwi.infrastructure.database.models import Base

class ProcurementOrder(Base):
    __tablename__ = "p1_procurement_orders"
    __table_args__ = (
        ForeignKeyConstraint(["site_id","organization_id"],["sites.site_id","sites.organization_id"]),
        UniqueConstraint("organization_id","site_id","order_ref",name="proc_order_identity"),
        CheckConstraint("status IN ('draft','finalized','cancelled')",name="proc_order_status"),
        CheckConstraint("revision > 0",name="proc_order_revision"))
    order_id: Mapped[UUID] = mapped_column(Uuid,primary_key=True,default=uuid4)
    organization_id: Mapped[UUID] = mapped_column(Uuid)
    site_id: Mapped[UUID] = mapped_column(Uuid)
    operation_date: Mapped[date] = mapped_column(Date)
    order_ref: Mapped[str] = mapped_column(String(120))
    supplier_ref: Mapped[str] = mapped_column(String(120))
    provenance: Mapped[str] = mapped_column(String(1000))
    source_status: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(16))
    revision: Mapped[int] = mapped_column(Integer)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class ProcurementLine(Base):
    __tablename__ = "p1_procurement_lines"
    __table_args__ = (
        UniqueConstraint("order_id","line_ref",name="proc_line_identity"),
        CheckConstraint("ordered_quantity IS NULL OR ordered_quantity >= 0",name="proc_line_nonnegative"))
    line_id: Mapped[UUID] = mapped_column(Uuid,primary_key=True,default=uuid4)
    order_id: Mapped[UUID] = mapped_column(ForeignKey("p1_procurement_orders.order_id"),index=True)
    line_ref: Mapped[str] = mapped_column(String(120))
    item_code: Mapped[str] = mapped_column(String(120))
    item_version: Mapped[str | None] = mapped_column(String(40))
    original_unit: Mapped[str] = mapped_column(String(120))
    mass_basis: Mapped[str | None] = mapped_column(String(24))
    ordered_quantity: Mapped[Decimal | None] = mapped_column(Numeric)
    provenance: Mapped[str] = mapped_column(String(1000))

class ProcurementAllocation(Base):
    __tablename__ = "p1_procurement_allocations"
    __table_args__ = (
        UniqueConstraint("line_id","plan_id",name="proc_allocation_identity"),
        CheckConstraint("quantity IS NULL OR quantity >= 0",name="proc_allocation_nonnegative"))
    allocation_id: Mapped[UUID] = mapped_column(Uuid,primary_key=True,default=uuid4)
    line_id: Mapped[UUID] = mapped_column(ForeignKey("p1_procurement_lines.line_id"),index=True)
    plan_id: Mapped[UUID] = mapped_column(ForeignKey("p1_service_plans.plan_id"))
    plan_revision: Mapped[int] = mapped_column(Integer)
    quantity: Mapped[Decimal | None] = mapped_column(Numeric)
    provenance: Mapped[str] = mapped_column(String(1000))

class ProcurementReceiptLine(Base):
    __tablename__ = "p1_procurement_receipt_lines"
    __table_args__ = (
        UniqueConstraint("line_id","receipt_id",name="proc_receipt_line_identity"),
        CheckConstraint("received_quantity IS NULL OR received_quantity >= 0",name="proc_received_nonnegative"))
    receipt_line_id: Mapped[UUID] = mapped_column(Uuid,primary_key=True,default=uuid4)
    line_id: Mapped[UUID] = mapped_column(ForeignKey("p1_procurement_lines.line_id"),index=True)
    receipt_id: Mapped[UUID] = mapped_column(ForeignKey("p1_receipts.receipt_id"))
    received_quantity: Mapped[Decimal | None] = mapped_column(Numeric)
    original_unit: Mapped[str] = mapped_column(String(120))
    provenance: Mapped[str] = mapped_column(String(1000))
    source_status: Mapped[str] = mapped_column(String(120))

class ProcurementReceiptLot(Base):
    __tablename__ = "p1_procurement_receipt_lots"
    receipt_line_id: Mapped[UUID] = mapped_column(ForeignKey("p1_procurement_receipt_lines.receipt_line_id"),primary_key=True)
    lot_id: Mapped[UUID] = mapped_column(ForeignKey("p1_lots.lot_id"),primary_key=True,unique=True)

class ProcurementOperation(Base):
    __tablename__ = "p1_procurement_operations"
    __table_args__ = (UniqueConstraint("order_id","action","subject_ref","business_operation_ref",name="proc_operation_identity"),)
    operation_id: Mapped[UUID] = mapped_column(Uuid,primary_key=True,default=uuid4)
    order_id: Mapped[UUID] = mapped_column(ForeignKey("p1_procurement_orders.order_id"),index=True)
    action: Mapped[str] = mapped_column(String(16))
    subject_ref: Mapped[str] = mapped_column(String(120))
    business_operation_ref: Mapped[str] = mapped_column(String(120))
    payload_sha256: Mapped[str] = mapped_column(String(64))
    actor_principal_id: Mapped[UUID] = mapped_column(ForeignKey("auth_principals.principal_id"))
    provenance: Mapped[str] = mapped_column(String(1000))
    before: Mapped[dict | None] = mapped_column(JSONB)
    result: Mapped[dict] = mapped_column(JSONB)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
