"""Authenticated CCP boundary. No operational safety release route."""
from uuid import UUID
from fastapi import APIRouter, Depends, Request, Response
from fwi.api.routes.auth import authenticated
from fwi.api.routes.p1 import invoke
from fwi.api import schemas_ccp as schemas
from fwi.api.schemas_service_plans import Reference
from fwi.application import ccp
router=APIRouter(prefix='/p1/v0.1/ccp',tags=['CCP observations'],dependencies=[Depends(authenticated)])

def write(request,response,action,body,identifier=None):
    result=invoke(request,ccp.command,action,body.model_dump(),identifier)
    response.status_code=200 if result['deduplicated'] else 201
    return result

@router.post('/sops')
def sop(body:schemas.Sop,request:Request,response:Response):
    return write(request,response,'sop',body)

@router.post('/sops/{identifier}/approval')
def approve(identifier:UUID,body:schemas.Approval,request:Request,response:Response):
    return write(request,response,'approve_sop',body,identifier)

@router.get('/sops/{identifier}')
def read_sop(identifier:UUID,site_id:UUID,request:Request):
    return invoke(request,ccp.read_sop,identifier,site_id)

@router.post('/observations')
def observe(body:schemas.Observation,request:Request,response:Response):
    return write(request,response,'observation',body)

@router.get('/observations/{identifier}')
def read_observation(identifier:UUID,site_id:UUID,request:Request):
    return invoke(request,ccp.read_observation,identifier,site_id)

@router.post('/observations/{identifier}/deviations')
def deviation(identifier:UUID,body:schemas.Event,request:Request,response:Response):
    return write(request,response,'deviation',body,identifier)

@router.post('/observations/{identifier}/corrections')
def correction(identifier:UUID,body:schemas.Event,request:Request,response:Response):
    return write(request,response,'correction',body,identifier)

@router.post('/observations/{identifier}/verifications')
def verify(identifier:UUID,body:schemas.Event,request:Request,response:Response):
    return write(request,response,'verification',body,identifier)

@router.get('/lookup')
def lookup(site_id:UUID,business_operation_ref:Reference,intent_id:UUID,request:Request):
    return invoke(request,ccp.lookup,site_id,business_operation_ref,intent_id)
