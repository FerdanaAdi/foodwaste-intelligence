"""Append-only CCP facts, explicit approval grants, no automatic food release."""
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID, uuid4
from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Integer, Numeric, String, UniqueConstraint, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from fwi.infrastructure.database.models import Base

class CCPAuthority(Base):
    __tablename__='p1_ccp_authorities'
    __table_args__=(CheckConstraint("action IN ('approve_sop','verify')",name='ccp_authority_action'),)
    principal_id: Mapped[UUID]=mapped_column(ForeignKey('auth_principals.principal_id'),primary_key=True)
    site_id: Mapped[UUID]=mapped_column(ForeignKey('sites.site_id'),primary_key=True)
    action: Mapped[str]=mapped_column(String(16),primary_key=True)

class CCPSop(Base):
    __tablename__='p1_ccp_sop_versions'
    __table_args__=(ForeignKeyConstraint(['site_id','organization_id'],['sites.site_id','sites.organization_id']),
        UniqueConstraint('site_id','sop_ref','version',name='ccp_sop_version_identity'),
        CheckConstraint('version > 0',name='ccp_sop_positive_version'),
        CheckConstraint("stage IN ('receiving','storage','preparation','cooking','holding','distribution','consumption')",name='ccp_sop_stage'),
        CheckConstraint("(lower_limit IS NULL OR lower_limit NOT IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric)) AND (upper_limit IS NULL OR upper_limit NOT IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric))",name='ccp_sop_finite'),
        CheckConstraint("validation_status IN ('needs_validation','invalid')",name='ccp_sop_initial_status'),
        CheckConstraint('effective_until IS NULL OR effective_until >= effective_from',name='ccp_sop_dates'),
        CheckConstraint('lower_limit IS NULL OR upper_limit IS NULL OR lower_limit <= upper_limit',name='ccp_sop_limits'))
    sop_version_id: Mapped[UUID]=mapped_column(Uuid,primary_key=True,default=uuid4)
    organization_id: Mapped[UUID]=mapped_column(Uuid)
    site_id: Mapped[UUID]=mapped_column(Uuid,index=True)
    sop_ref: Mapped[str]=mapped_column(String(120))
    version: Mapped[int]=mapped_column(Integer)
    source_ref: Mapped[str]=mapped_column(String(1000))
    service_ref: Mapped[str]=mapped_column(String(120))
    stage: Mapped[str]=mapped_column(String(20))
    original_unit: Mapped[str]=mapped_column(String(120))
    effective_from: Mapped[date]=mapped_column(Date)
    effective_until: Mapped[date | None]=mapped_column(Date)
    validation_status: Mapped[str]=mapped_column(String(24))
    lower_limit: Mapped[Decimal | None]=mapped_column(Numeric)
    upper_limit: Mapped[Decimal | None]=mapped_column(Numeric)
    actor_principal_id: Mapped[UUID]=mapped_column(ForeignKey('auth_principals.principal_id'))
    provenance: Mapped[str]=mapped_column(String(1000))
    recorded_at: Mapped[datetime]=mapped_column(DateTime(timezone=True))

class CCPObservation(Base):
    __tablename__='p1_ccp_observations'
    __table_args__=(ForeignKeyConstraint(['site_id','organization_id'],['sites.site_id','sites.organization_id']),
        UniqueConstraint('site_id','observation_ref',name='ccp_observation_identity'),
        CheckConstraint("stage IN ('receiving','storage','preparation','cooking','holding','distribution','consumption')",name='ccp_observation_stage'),
        CheckConstraint("value IS NULL OR value NOT IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric)",name='ccp_observation_finite'),
        CheckConstraint("assessment_status IN ('needs_validation','missing','outside_validated_limits','within_validated_limits')",name='ccp_observation_assessment'))
    observation_id: Mapped[UUID]=mapped_column(Uuid,primary_key=True,default=uuid4)
    organization_id: Mapped[UUID]=mapped_column(Uuid)
    site_id: Mapped[UUID]=mapped_column(Uuid,index=True)
    observation_ref: Mapped[str]=mapped_column(String(120))
    operation_date: Mapped[date]=mapped_column(Date)
    service_ref: Mapped[str]=mapped_column(String(120))
    stage: Mapped[str]=mapped_column(String(20))
    value: Mapped[Decimal | None]=mapped_column(Numeric)
    original_unit: Mapped[str]=mapped_column(String(120))
    observed_at: Mapped[datetime]=mapped_column(DateTime(timezone=True))
    observed_offset: Mapped[str]=mapped_column(String(6))
    instrument_ref: Mapped[str | None]=mapped_column(String(120))
    calibration_ref: Mapped[str | None]=mapped_column(String(1000))
    calibrated_at: Mapped[datetime | None]=mapped_column(DateTime(timezone=True))
    calibration_valid_until: Mapped[datetime | None]=mapped_column(DateTime(timezone=True))
    lot_id: Mapped[UUID | None]=mapped_column(ForeignKey('p1_lots.lot_id'))
    batch_id: Mapped[UUID | None]=mapped_column(ForeignKey('p1_production_batches.batch_id'))
    dispatch_id: Mapped[UUID | None]=mapped_column(ForeignKey('p1_execution_dispatches.dispatch_id'))
    sop_version_id: Mapped[UUID | None]=mapped_column(ForeignKey('p1_ccp_sop_versions.sop_version_id'))
    assessment_status: Mapped[str]=mapped_column(String(32))
    actor_principal_id: Mapped[UUID]=mapped_column(ForeignKey('auth_principals.principal_id'))
    provenance: Mapped[str]=mapped_column(String(1000))
    recorded_at: Mapped[datetime]=mapped_column(DateTime(timezone=True))

class CCPEntry(Base):
    __tablename__='p1_ccp_entries'
    __table_args__=(CheckConstraint("kind IN ('sop_approval','deviation','correction','verification')",name='ccp_entry_kind'),
        CheckConstraint("(kind='sop_approval' AND sop_version_id IS NOT NULL AND observation_id IS NULL) OR (kind!='sop_approval' AND observation_id IS NOT NULL AND sop_version_id IS NULL)",name='ccp_entry_target'),
        CheckConstraint('revision > 0',name='ccp_entry_revision'),
        UniqueConstraint('observation_id','revision',name='ccp_entry_observation_revision'),
        UniqueConstraint('sop_version_id',name='ccp_sop_single_approval'))
    entry_id: Mapped[UUID]=mapped_column(Uuid,primary_key=True,default=uuid4)
    sop_version_id: Mapped[UUID | None]=mapped_column(ForeignKey('p1_ccp_sop_versions.sop_version_id'))
    observation_id: Mapped[UUID | None]=mapped_column(ForeignKey('p1_ccp_observations.observation_id'),index=True)
    parent_entry_id: Mapped[UUID | None]=mapped_column(ForeignKey('p1_ccp_entries.entry_id'))
    kind: Mapped[str]=mapped_column(String(20))
    revision: Mapped[int]=mapped_column(Integer)
    detail: Mapped[str]=mapped_column(String(1000))
    actor_principal_id: Mapped[UUID]=mapped_column(ForeignKey('auth_principals.principal_id'))
    provenance: Mapped[str]=mapped_column(String(1000))
    occurred_at: Mapped[datetime]=mapped_column(DateTime(timezone=True))
    recorded_at: Mapped[datetime]=mapped_column(DateTime(timezone=True))

class CCPOperation(Base):
    __tablename__='p1_ccp_operations'
    __table_args__=(UniqueConstraint('site_id','business_operation_ref',name='ccp_business_identity'),)
    operation_id: Mapped[UUID]=mapped_column(Uuid,primary_key=True,default=uuid4)
    site_id: Mapped[UUID]=mapped_column(ForeignKey('sites.site_id'),index=True)
    business_operation_ref: Mapped[str]=mapped_column(String(120))
    action: Mapped[str]=mapped_column(String(24))
    payload_sha256: Mapped[str]=mapped_column(String(64))
    actor_principal_id: Mapped[UUID]=mapped_column(ForeignKey('auth_principals.principal_id'))
    result: Mapped[dict]=mapped_column(JSONB)
    recorded_at: Mapped[datetime]=mapped_column(DateTime(timezone=True))
