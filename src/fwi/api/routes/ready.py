"""Readiness probe (GET /ready), separate from the liveness-only GET /health.

/health never touches the database (ADR-001, pinned by tests). /ready answers one question for an operator or a
supervisor: can this process serve requests against its configured PostgreSQL schema right now? It runs one
``SELECT 1`` and compares the schema's Alembic revision with the code's migration head. It returns no connection
detail, no URL, no schema name and no exception text. It is read-only and never writes.
"""
from __future__ import annotations

from pathlib import Path
from typing import Literal

from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import text

router = APIRouter(tags=["health"])

_ALEMBIC_INI = Path(__file__).resolve().parents[4] / "alembic.ini"


class ReadyResponse(BaseModel):
    ready: bool
    database: Literal["not_configured", "unreachable", "migrations_behind", "ok"]
    migrations: Literal["unknown", "current", "behind"]


def _code_head() -> str | None:
    """Migration head known to this code, or None when the migration scripts are not shipped with the process."""
    try:
        if not _ALEMBIC_INI.exists():
            return None
        config = Config(str(_ALEMBIC_INI))
        config.set_main_option("script_location", str(_ALEMBIC_INI.parent / "migrations"))
        return ScriptDirectory.from_config(config).get_current_head()
    except Exception:  # pragma: no cover - defensive: an unreadable script directory means "unknown", never a crash
        return None


@router.get("/ready", response_model=ReadyResponse)
def read_ready(request: Request):
    factory = request.app.state.session_factory
    headers = {"Cache-Control": "no-store"}
    if factory is None:
        return JSONResponse(ReadyResponse(ready=False, database="not_configured", migrations="unknown").model_dump(), status_code=503, headers=headers)
    try:
        with factory() as session:
            session.execute(text("SELECT 1"))
            revision = session.execute(text("SELECT version_num FROM alembic_version")).scalar()
    except Exception:
        return JSONResponse(ReadyResponse(ready=False, database="unreachable", migrations="unknown").model_dump(), status_code=503, headers=headers)
    head = _code_head()
    if head is None:
        return JSONResponse(ReadyResponse(ready=False, database="ok", migrations="unknown").model_dump(), status_code=503, headers=headers)
    if revision != head:
        return JSONResponse(ReadyResponse(ready=False, database="migrations_behind", migrations="behind").model_dump(), status_code=503, headers=headers)
    return JSONResponse(ReadyResponse(ready=True, database="ok", migrations="current").model_dump(), headers=headers)
