"""Synthetic procurement HTTP boundary; existing reader/writer permissions."""
from datetime import date
from uuid import UUID
from fastapi import APIRouter, Depends, Request, Response
from fwi.api.routes.auth import authenticated
from fwi.api.routes.p1 import invoke
from fwi.api import schemas_procurement as schemas
from fwi.application import procurement
router=APIRouter(prefix="/p1/v0.1/procurement/orders",tags=["procurement"],dependencies=[Depends(authenticated)])

def write(request,response,operation,*args):
    result=invoke(request,operation,*args)
    response.status_code=200 if result["deduplicated"] else 201
    return result

@router.get("/lookup")
def lookup(site_id:UUID,order_ref:schemas.Reference,business_operation_ref:schemas.Reference,intent_id:UUID,request:Request,action:schemas.LookupAction="create",subject_ref:schemas.Subject=""):
    return invoke(request,procurement.lookup,site_id,order_ref,business_operation_ref,intent_id,action,subject_ref)

@router.post("")
def create(body:schemas.CreateOrder,request:Request,response:Response):
    return write(request,response,procurement.create_order,body.model_dump())

@router.get("/{order_id}")
def read(order_id:UUID,site_id:UUID,operation_date:date,request:Request):
    return invoke(request,procurement.read_order,order_id,site_id,operation_date)

@router.post("/{order_id}/lines/{line_id}")
def change(order_id:UUID,line_id:UUID,body:schemas.ChangeLine,request:Request,response:Response):
    return write(request,response,procurement.change_line,order_id,line_id,body.model_dump())

@router.post("/{order_id}/finalize")
def finalize(order_id:UUID,body:schemas.RevisionCommand,request:Request,response:Response):
    return write(request,response,procurement.transition,order_id,"finalize",body.model_dump())

@router.post("/{order_id}/cancel")
def cancel(order_id:UUID,body:schemas.RevisionCommand,request:Request,response:Response):
    return write(request,response,procurement.transition,order_id,"cancel",body.model_dump())

@router.post("/{order_id}/receipts")
def receive(order_id:UUID,body:schemas.Receive,request:Request,response:Response):
    return write(request,response,procurement.receive,order_id,body.model_dump())


@router.post("/{order_id}/lines")
def add_line(order_id:UUID,body:schemas.AddLine,request:Request,response:Response):
    return write(request,response,procurement.add_line,order_id,body.model_dump())
