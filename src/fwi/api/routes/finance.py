"""Explicit finance roles; nominal recording is not financial approval or posting."""
from uuid import UUID
from fastapi import APIRouter,Depends,Request,Response
from fwi.api.routes.auth import authenticated
from fwi.api.routes.p1 import invoke
from fwi.api import schemas_finance as schemas
from fwi.api.schemas_service_plans import Reference
from fwi.application import finance
router=APIRouter(prefix='/p2/v0.1/finance',tags=['Nominal finance facts'],dependencies=[Depends(authenticated)])
def write(request,response,action,body,identifier=None):
    result=invoke(request,finance.command,action,body.model_dump(),identifier)
    response.status_code=200 if result['deduplicated'] else 201
    return result
@router.post('/facts')
def create(body:schemas.Create,request:Request,response:Response):return write(request,response,'create',body)
@router.post('/facts/{identifier}/revisions')
def revise(identifier:UUID,body:schemas.Revise,request:Request,response:Response):return write(request,response,'revise',body,identifier)
@router.post('/facts/{identifier}/bindings')
def bind(identifier:UUID,body:schemas.Bind,request:Request,response:Response):return write(request,response,'bind',body,identifier)
@router.post('/facts/{identifier}/reviews')
def review(identifier:UUID,body:schemas.Review,request:Request,response:Response):return write(request,response,'review',body,identifier)
@router.get('/facts/{identifier}')
def read(identifier:UUID,site_id:UUID,request:Request):return invoke(request,finance.read,identifier,site_id)
@router.get('/lookup')
def lookup(site_id:UUID,business_operation_ref:Reference,intent_id:UUID,request:Request):return invoke(request,finance.lookup,site_id,business_operation_ref,intent_id)
