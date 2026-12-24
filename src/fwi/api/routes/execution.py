"""Authenticated production execution boundary; existing permission model."""
from uuid import UUID
from datetime import date
from fastapi import APIRouter, Depends, Request, Response
from fwi.api.routes.auth import authenticated
from fwi.api.routes.p1 import invoke
from fwi.api.schemas_service_plans import Reference
from fwi.api import schemas_execution as schemas
from fwi.application import execution
router=APIRouter(prefix="/p1/v0.1/executions",tags=["production execution"],dependencies=[Depends(authenticated)])

def write(request,response,action,*args):
    result=invoke(request,action,*args)
    response.status_code=200 if result["deduplicated"] else 201
    return result

@router.post("")
def create(body:schemas.CreateExecution,request:Request,response:Response):
    return write(request,response,execution.create,body.model_dump())

@router.get("/lookup")
def lookup(site_id:UUID,batch_id:UUID,business_operation_ref:Reference,intent_id:UUID,request:Request):
    return invoke(request,execution.lookup,site_id,batch_id,business_operation_ref,intent_id)

@router.get("/{execution_id}")
def read(execution_id:UUID,site_id:UUID,operation_date:date,request:Request):
    return invoke(request,execution.read,execution_id,site_id,operation_date)

@router.post("/{execution_id}/inputs")
def inputs(execution_id:UUID,body:schemas.Inputs,request:Request,response:Response):
    return write(request,response,execution.change,execution_id,"inputs",body.model_dump())

@router.post("/{execution_id}/portions")
def portions(execution_id:UUID,body:schemas.ActualPortions,request:Request,response:Response):
    return write(request,response,execution.change,execution_id,"portions",body.model_dump())

@router.post("/{execution_id}/dispatches")
def dispatch(execution_id:UUID,body:schemas.Dispatch,request:Request,response:Response):
    return write(request,response,execution.change,execution_id,"dispatch",body.model_dump())


@router.post("/{execution_id}/dispatches/{dispatch_id}/observations")
def observe(execution_id:UUID,dispatch_id:UUID,body:schemas.DispatchObservation,request:Request,response:Response):
    return write(request,response,execution.observe_dispatch,execution_id,dispatch_id,"observe",body.model_dump())

@router.post("/{execution_id}/dispatches/{dispatch_id}/finalize")
def finalize_dispatch(execution_id:UUID,dispatch_id:UUID,body:schemas.DispatchCommand,request:Request,response:Response):
    return write(request,response,execution.observe_dispatch,execution_id,dispatch_id,"finalize",body.model_dump())
