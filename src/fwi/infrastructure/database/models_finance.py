"""Immutable nominal facts and lineage links; no cost/stock ledger duplication."""
from datetime import datetime
from decimal import Decimal
from uuid import UUID,uuid4
from sqlalchemy import CheckConstraint,DateTime,ForeignKey,ForeignKeyConstraint,Integer,Numeric,String,UniqueConstraint,Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped,mapped_column
from fwi.infrastructure.database.models import Base
class FinanceAuthority(Base):
    __tablename__='p2_finance_authorities'
    __table_args__=(CheckConstraint("action IN ('read','record','review')",name='finance_authority_action'),)
    principal_id:Mapped[UUID]=mapped_column(ForeignKey('auth_principals.principal_id'),primary_key=True)
    site_id:Mapped[UUID]=mapped_column(ForeignKey('sites.site_id'),primary_key=True)
    action:Mapped[str]=mapped_column(String(12),primary_key=True)
class FinanceFact(Base):
    __tablename__='p2_finance_facts'
    __table_args__=(ForeignKeyConstraint(['site_id','organization_id'],['sites.site_id','sites.organization_id']),
        UniqueConstraint('site_id','fact_ref',name='finance_fact_ref'),
        UniqueConstraint('site_id','category','cost_origin_ref',name='finance_origin_once'),
        UniqueConstraint('site_id','category','source_identity_sha256',name='finance_document_once'),
        CheckConstraint("category IN ('ACTUAL','ESTIMATE','BUDGET','COMMITMENT','PAYMENT')",name='finance_fact_category'),
        CheckConstraint("currency ~ '^[A-Z]{3}$'",name='finance_fact_currency'))
    fact_id:Mapped[UUID]=mapped_column(Uuid,primary_key=True,default=uuid4)
    organization_id:Mapped[UUID]=mapped_column(Uuid)
    site_id:Mapped[UUID]=mapped_column(Uuid,index=True)
    fact_ref:Mapped[str]=mapped_column(String(120))
    cost_origin_ref:Mapped[str]=mapped_column(String(120))
    category:Mapped[str]=mapped_column(String(16))
    source_document_ref:Mapped[str]=mapped_column(String(1000))
    source_line_ref:Mapped[str]=mapped_column(String(120))
    source_identity_sha256:Mapped[str]=mapped_column(String(64))
    currency:Mapped[str]=mapped_column(String(3))
    original_unit:Mapped[str|None]=mapped_column(String(120))
    mass_basis:Mapped[str|None]=mapped_column(String(120))
    actor_principal_id:Mapped[UUID]=mapped_column(ForeignKey('auth_principals.principal_id'))
    provenance:Mapped[str]=mapped_column(String(1000))
    recorded_at:Mapped[datetime]=mapped_column(DateTime(timezone=True))
class FinanceEntry(Base):
    __tablename__='p2_finance_entries'
    __table_args__=(UniqueConstraint('fact_id','revision',name='finance_entry_revision'),
        CheckConstraint("kind IN ('nominal','binding','review')",name='finance_entry_kind'),
        CheckConstraint('revision > 0',name='finance_revision_positive'),
        CheckConstraint("amount IS NULL OR amount NOT IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric)",name='finance_amount_finite'),
        CheckConstraint("quantity IS NULL OR (quantity>=0 AND quantity NOT IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric))",name='finance_quantity_finite'),
        CheckConstraint("kind='nominal' OR (amount IS NULL AND quantity IS NULL)",name='finance_non_nominal_no_amount'))
    entry_id:Mapped[UUID]=mapped_column(Uuid,primary_key=True,default=uuid4)
    fact_id:Mapped[UUID]=mapped_column(ForeignKey('p2_finance_facts.fact_id'),index=True)
    revision:Mapped[int]=mapped_column(Integer)
    kind:Mapped[str]=mapped_column(String(12))
    amount:Mapped[Decimal|None]=mapped_column(Numeric)
    quantity:Mapped[Decimal|None]=mapped_column(Numeric)
    reviewed_revision:Mapped[int|None]=mapped_column(Integer)
    reason:Mapped[str]=mapped_column(String(1000))
    occurred_at:Mapped[datetime]=mapped_column(DateTime(timezone=True))
    occurred_offset:Mapped[str]=mapped_column(String(6))
    actor_principal_id:Mapped[UUID]=mapped_column(ForeignKey('auth_principals.principal_id'))
    provenance:Mapped[str]=mapped_column(String(1000))
    recorded_at:Mapped[datetime]=mapped_column(DateTime(timezone=True))
class FinanceBinding(Base):
    __tablename__='p2_finance_bindings'
    __table_args__=(UniqueConstraint('fact_id','target_type','target_id',name='finance_binding_once'),
        CheckConstraint("(target_type='order_line' AND order_line_id IS NOT NULL AND target_id=order_line_id AND receipt_line_id IS NULL AND lot_id IS NULL AND io_id IS NULL) OR (target_type='receipt_line' AND receipt_line_id IS NOT NULL AND target_id=receipt_line_id AND order_line_id IS NULL AND lot_id IS NULL AND io_id IS NULL) OR (target_type='lot' AND lot_id IS NOT NULL AND target_id=lot_id AND order_line_id IS NULL AND receipt_line_id IS NULL AND io_id IS NULL) OR (target_type='input' AND io_id IS NOT NULL AND target_id=io_id AND order_line_id IS NULL AND receipt_line_id IS NULL AND lot_id IS NULL)",name='finance_binding_target'))
    binding_id:Mapped[UUID]=mapped_column(Uuid,primary_key=True,default=uuid4)
    fact_id:Mapped[UUID]=mapped_column(ForeignKey('p2_finance_facts.fact_id'),index=True)
    entry_id:Mapped[UUID]=mapped_column(ForeignKey('p2_finance_entries.entry_id'))
    target_type:Mapped[str]=mapped_column(String(16))
    target_id:Mapped[UUID]=mapped_column(Uuid)
    order_line_id:Mapped[UUID|None]=mapped_column(ForeignKey('p1_procurement_lines.line_id'))
    receipt_line_id:Mapped[UUID|None]=mapped_column(ForeignKey('p1_procurement_receipt_lines.receipt_line_id'))
    lot_id:Mapped[UUID|None]=mapped_column(ForeignKey('p1_lots.lot_id'))
    io_id:Mapped[UUID|None]=mapped_column(ForeignKey('p1_batch_io.io_id'))
    root_ref:Mapped[str]=mapped_column(String(80))
    context:Mapped[dict]=mapped_column(JSONB)
class FinanceOperation(Base):
    __tablename__='p2_finance_operations'
    __table_args__=(UniqueConstraint('site_id','business_operation_ref',name='finance_operation_identity'),)
    operation_id:Mapped[UUID]=mapped_column(Uuid,primary_key=True,default=uuid4)
    site_id:Mapped[UUID]=mapped_column(ForeignKey('sites.site_id'),index=True)
    business_operation_ref:Mapped[str]=mapped_column(String(120))
    action:Mapped[str]=mapped_column(String(12))
    payload_sha256:Mapped[str]=mapped_column(String(64))
    actor_principal_id:Mapped[UUID]=mapped_column(ForeignKey('auth_principals.principal_id'))
    result:Mapped[dict]=mapped_column(JSONB)
    recorded_at:Mapped[datetime]=mapped_column(DateTime(timezone=True))
