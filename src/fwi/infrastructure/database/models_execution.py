"""Additive production execution observations, not yield or reportable waste."""
from datetime import datetime
from uuid import UUID, uuid4
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, Integer, String, UniqueConstraint, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from fwi.infrastructure.database.models import Base

class Execution(Base):
    __tablename__ = "p1_executions"
    __table_args__ = (
        ForeignKeyConstraint(["site_id","organization_id"],["sites.site_id","sites.organization_id"]),
        UniqueConstraint("batch_id",name="execution_batch_identity"),
        CheckConstraint("revision > 0",name="execution_revision"),
        CheckConstraint("actual_portions IS NULL OR actual_portions >= 0",name="execution_portions"))
    execution_id: Mapped[UUID] = mapped_column(Uuid,primary_key=True,default=uuid4)
    batch_id: Mapped[UUID] = mapped_column(ForeignKey("p1_production_batches.batch_id"))
    plan_id: Mapped[UUID] = mapped_column(ForeignKey("p1_service_plans.plan_id"))
    plan_revision: Mapped[int] = mapped_column(Integer)
    organization_id: Mapped[UUID] = mapped_column(Uuid)
    site_id: Mapped[UUID] = mapped_column(Uuid)
    revision: Mapped[int] = mapped_column(Integer)
    actual_portions: Mapped[int | None] = mapped_column(Integer)
    provenance: Mapped[str] = mapped_column(String(1000))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class ExecutionInput(Base):
    __tablename__ = "p1_execution_inputs"
    execution_id: Mapped[UUID] = mapped_column(ForeignKey("p1_executions.execution_id"),primary_key=True)
    io_id: Mapped[UUID] = mapped_column(ForeignKey("p1_batch_io.io_id"),primary_key=True)
    movement_id: Mapped[UUID] = mapped_column(ForeignKey("p1_inventory_movements.movement_id"),unique=True)
    __table_args__ = (UniqueConstraint("io_id"),)
    provenance: Mapped[str] = mapped_column(String(1000))

class ExecutionDispatch(Base):
    __tablename__ = "p1_execution_dispatches"
    __table_args__ = (
        CheckConstraint("dispatched_portions IS NULL OR dispatched_portions >= 0",name="execution_dispatch_count"),
        CheckConstraint("served_portions IS NULL OR served_portions >= 0",name="execution_served_count"),
        CheckConstraint("dispatch_revision IS NULL OR dispatch_revision >= 0",name="dispatch_revision_nonnegative"),
        CheckConstraint("(finalized_at IS NULL AND finalized_by IS NULL AND finalization_provenance IS NULL) OR "
                        "(finalized_at IS NOT NULL AND finalized_by IS NOT NULL AND finalization_provenance IS NOT NULL "
                        "AND length(trim(finalization_provenance)) > 0)",name="dispatch_finalization_consistent"),
        ForeignKeyConstraint(["finalized_by"],["auth_principals.principal_id"],name="fk_dispatch_finalized_by"))
    dispatch_id: Mapped[UUID] = mapped_column(Uuid,primary_key=True,default=uuid4)
    execution_id: Mapped[UUID] = mapped_column(ForeignKey("p1_executions.execution_id"),index=True)
    recipient_ref: Mapped[str] = mapped_column(String(120))
    dispatched_portions: Mapped[int | None] = mapped_column(Integer)
    served_portions: Mapped[int | None] = mapped_column(Integer)
    dispatch_revision: Mapped[int | None] = mapped_column(Integer)
    finalized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finalized_by: Mapped[UUID | None] = mapped_column(Uuid)
    finalization_provenance: Mapped[str | None] = mapped_column(String(1000))
    leftover_event_id: Mapped[UUID | None] = mapped_column(ForeignKey("waste_events.event_id"))
    provenance: Mapped[str] = mapped_column(String(1000))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class ExecutionOperation(Base):
    __tablename__ = "p1_execution_operations"
    __table_args__ = (
        UniqueConstraint("execution_id","business_operation_ref",name="execution_operation_identity"),
        CheckConstraint("action IN ('create','inputs','portions','dispatch','observe','finalize')",name="execution_operation_action"))
    operation_id: Mapped[UUID] = mapped_column(Uuid,primary_key=True,default=uuid4)
    execution_id: Mapped[UUID] = mapped_column(ForeignKey("p1_executions.execution_id"),index=True)
    action: Mapped[str] = mapped_column(String(16))
    business_operation_ref: Mapped[str] = mapped_column(String(120))
    payload_sha256: Mapped[str] = mapped_column(String(64))
    actor_principal_id: Mapped[UUID] = mapped_column(ForeignKey("auth_principals.principal_id"))
    provenance: Mapped[str] = mapped_column(String(1000))
    before: Mapped[dict | None] = mapped_column(JSONB)
    result: Mapped[dict] = mapped_column(JSONB)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class DispatchObservation(Base):
    """Immutable cumulative count snapshot / event reference; never an added dispatch."""
    __tablename__ = "p1_dispatch_observations"
    __table_args__ = (
        UniqueConstraint("dispatch_id","dispatch_revision",name="dispatch_observation_revision"),
        CheckConstraint("dispatch_revision > 0",name="dispatch_observation_positive_revision"),
        CheckConstraint("served_portions IS NULL OR served_portions >= 0",name="dispatch_observed_served"),
        CheckConstraint("served_portions IS NOT NULL OR leftover_event_id IS NOT NULL",name="dispatch_observation_has_fact"))
    observation_id: Mapped[UUID] = mapped_column(Uuid,primary_key=True,default=uuid4)
    dispatch_id: Mapped[UUID] = mapped_column(ForeignKey("p1_execution_dispatches.dispatch_id"),index=True)
    dispatch_revision: Mapped[int] = mapped_column(Integer)
    business_operation_ref: Mapped[str] = mapped_column(String(120))
    served_portions: Mapped[int | None] = mapped_column(Integer)
    leftover_event_id: Mapped[UUID | None] = mapped_column(ForeignKey("waste_events.event_id"))
    provenance: Mapped[str] = mapped_column(String(1000))
    actor_principal_id: Mapped[UUID] = mapped_column(ForeignKey("auth_principals.principal_id"))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
