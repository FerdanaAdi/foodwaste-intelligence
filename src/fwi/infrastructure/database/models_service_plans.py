"""Additive operational planning records; never waste/measurement or auth-site aliases."""
from datetime import date, datetime
from uuid import UUID, uuid4
from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Integer, String, UniqueConstraint, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from fwi.infrastructure.database.models import Base


class ServicePlan(Base):
    __tablename__ = "p1_service_plans"
    __table_args__ = (
        ForeignKeyConstraint(["site_id", "organization_id"], ["sites.site_id", "sites.organization_id"]),
        ForeignKeyConstraint(["menu_id", "site_id", "organization_id"],
                             ["p1_menus.menu_id", "p1_menus.site_id", "p1_menus.organization_id"]),
        UniqueConstraint("organization_id", "site_id", "operation_date", "service_ref", "menu_id",
                         name="p1_service_plan_identity"),
        CheckConstraint("total_portions IS NULL OR total_portions >= 0", name="p1_plan_total_nonnegative"),
        CheckConstraint("revision > 0", name="p1_plan_revision"),
        CheckConstraint("status IN ('draft','finalized')", name="p1_plan_status"),
        CheckConstraint("(status = 'draft' AND finalized_at IS NULL) OR "
                        "(status = 'finalized' AND total_portions IS NOT NULL AND finalized_at IS NOT NULL)",
                        name="p1_plan_finalization"),
        CheckConstraint("length(trim(service_ref)) > 0 AND length(trim(provenance)) > 0",
                        name="p1_plan_source"),
    )
    plan_id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    organization_id: Mapped[UUID] = mapped_column(Uuid)
    site_id: Mapped[UUID] = mapped_column(Uuid)
    operation_date: Mapped[date] = mapped_column(Date)
    service_ref: Mapped[str] = mapped_column(String(120))
    menu_id: Mapped[UUID] = mapped_column(Uuid)
    total_portions: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16))
    revision: Mapped[int] = mapped_column(Integer)
    provenance: Mapped[str] = mapped_column(String(1000))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finalized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ServiceAllocation(Base):
    __tablename__ = "p1_service_allocations"
    __table_args__ = (
        UniqueConstraint("plan_id", "recipient_ref", name="p1_service_allocation_identity"),
        CheckConstraint("allocated_portions IS NULL OR allocated_portions >= 0",
                        name="p1_allocation_nonnegative"),
        CheckConstraint("length(trim(recipient_ref)) > 0 AND length(trim(provenance)) > 0",
                        name="p1_allocation_source"),
    )
    allocation_id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    plan_id: Mapped[UUID] = mapped_column(ForeignKey("p1_service_plans.plan_id"), index=True)
    recipient_ref: Mapped[str] = mapped_column(String(120))
    allocated_portions: Mapped[int | None] = mapped_column(Integer)
    provenance: Mapped[str] = mapped_column(String(1000))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ServicePlanOperation(Base):
    __tablename__ = "p1_service_plan_operations"
    __table_args__ = (
        UniqueConstraint("plan_id", "action", "subject_ref", "business_operation_ref",
                         name="p1_service_operation_identity"),
        CheckConstraint("action IN ('create','total','allocate','finalize')", name="p1_plan_operation_action"),
        CheckConstraint("length(trim(business_operation_ref)) > 0 AND length(trim(provenance)) > 0",
                        name="p1_plan_operation_source"),
    )
    operation_id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    plan_id: Mapped[UUID] = mapped_column(ForeignKey("p1_service_plans.plan_id"), index=True)
    action: Mapped[str] = mapped_column(String(16))
    subject_ref: Mapped[str] = mapped_column(String(120))
    business_operation_ref: Mapped[str] = mapped_column(String(120))
    payload_sha256: Mapped[str] = mapped_column(String(64))
    actor_principal_id: Mapped[UUID] = mapped_column(ForeignKey("auth_principals.principal_id"))
    provenance: Mapped[str] = mapped_column(String(1000))
    before: Mapped[dict | None] = mapped_column(JSONB)
    result: Mapped[dict] = mapped_column(JSONB)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
