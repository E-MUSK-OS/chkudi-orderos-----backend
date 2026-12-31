import { Router } from "express";
import { z } from "zod";
import { verifyCsrfAndOrigin } from "../../middleware/csrf.middleware.js";
import { allowed, id, modes, OrderError, readHandovers, routeFor, sellerClient } from "./orderClient.js";
import { detail, executeAction } from "./orderActions.js";
import { packages } from "./orderImport.js";
import { configurePolling, syncOrders } from "./orderSync.js";
import { subscription } from "./orderNotifications.js";

const page=z.coerce.number().int().min(1).max(1000000).default(1);
const mode=z.enum(modes);
const sheetCode=id.optional();
const valid=(schema,input)=>{
  const result=schema.safeParse(input);
  if(!result.success)throw new OrderError("INVALID_INPUT");
  return result.data;
};
function summary(p) {
  return {packageReferenceCode:p.packageReferenceCode,mode:p.mode,awbNo:p.awbNo,manifestCode:p.manifestCode,
    invoiceNumber:p.invoiceNumber,centreCode:p.centreCode,shippedDate:p.shippedDate,items:p.items.map(i=>({
      suborderCode:i.suborderCode,siReferenceCode:i.siReferenceCode,orderCode:i.orderCode,skuCode:i.skuCode,
      supc:i.supc,productName:i.productName,siStatusCode:i.siStatusCode,price:i.price,serializable:i.serializable,
      hasSerial:!!i.serializedUniqueId,cancellationReason:i.cancellationReason,
    }))};
}

export function orderRoutes(db,request=fetch) {
  const api=Router({mergeParams:true});
  const actor=req=>({workspaceId:req.workspaceId,actualUserId:req.actualUserId});
  const client=req=>sellerClient(db,actor(req),req.params.id,request);
  api.use((req,res,next)=>req.method==="GET"?next():verifyCsrfAndOrigin(req,res,next));

  api.get("/",async(req,res)=>{
    const number=valid(page,req.query.page);
    const c=await client(req);
    const result=await c.run(async(tx,scope)=>{
      const config=await tx.snapdealSellerConfiguration.findFirst({where:scope,select:{fulfilmentModes:true,fetchedAt:true}});
      const poll=await tx.snapdealOrderPoll.findUnique({where:{grantId:c.grantId},select:{intervalMinutes:true,nextRunAt:true,leaseUntil:true}});
      const rows=await tx.snapdealOrderData.findMany({where:scope,orderBy:[{sourceUpdatedAt:"desc"},{orderId:"asc"}],
        skip:(number-1)*25,take:26,select:{
          packageReferenceCode:true,manifestCode:true,invoiceNumber:true,shippedDate:true,centreCode:true,
          order:{select:{status:true,trackingId:true,fulfillmentChannel:true,orderNumber:true}},
          items:{select:{suborderCode:true,orderCode:true,siStatusCode:true,siReferenceCode:true,price:true,supc:true,
            cancelled:true,completed:true,cancellationReason:true,item:{select:{productName:true,sellerSku:true}}}},
        }});
      return {config,poll,orders:rows.slice(0,25),more:rows.length>25};
    });
    res.json(result);
  });

  api.get("/configuration",async(req,res)=>{
    const c=await client(req);
    res.json({modes:await c.configuration()});
  });

  api.get("/live",async(req,res)=>{
    const input=valid(z.object({feed:z.enum(["new","pending","processing","completed","cancelled"]),
      mode:mode.optional(),page}),req.query);
    const c=await client(req);
    const permitted=allowed(await c.configuration(),input.mode);
    const stream=["pending","processing"].includes(input.feed)?"new":input.feed;
    const query={fModes:permitted.join(","),pageSize:10,pageNumber:input.page};
    if(input.feed==="pending")query.orderStatus="PFF";
    if(input.feed==="processing")query.orderStatus="PRNT";
    const payload=await c.call(stream==="cancelled"?"/suborders/cancelled":"/orders/"+stream,query);
    const rows=packages(payload,stream,permitted);
    res.json({packages:rows.map(summary),more:(payload.items||payload.packages).length===10});
  });

  api.get("/detail",async(req,res)=>{
    const q=valid(z.object({source:z.enum(["new","completed","cancelled","postManifest","handover"]),mode,code:id,handOverCode:sheetCode}),req.query);
    const c=await client(req);
    allowed(await c.configuration(),q.mode);
    res.json(summary(await detail(c,q.mode,q.source,q.code,q.handOverCode)));
  });

  api.get("/handovers",async(req,res)=>{
    const q=valid(z.object({mode,page,handOverCode:sheetCode,status:z.enum(["ALL","PRINTED","UNPRINTED"]).default("ALL")}),req.query);
    const c=await client(req);
    allowed(await c.configuration(),q.mode);
    if(!routeFor[q.mode])throw new OrderError("MODE_UNAVAILABLE",409);
    if(!q.handOverCode)return res.json({sheets:await readHandovers(c,q.mode,q.page,q.status)});
    const payload=await c.call(routeFor[q.mode].base+"/"+encodeURIComponent(q.handOverCode)+"/orders");
    res.json({packages:packages(payload,"handover",[q.mode]).map(summary)});
  });

  api.patch("/polling",async(req,res)=>{
    const {intervalMinutes}=valid(z.object({intervalMinutes:z.int().min(1).max(1440).nullable()}).strict(),req.body);
    await configurePolling(await client(req),intervalMinutes);
    res.sendStatus(204);
  });

  api.post("/backfill",async(req,res)=>{
    const input=valid(z.object({from:z.int().nonnegative(),to:z.int().positive()}).strict()
      .refine(x=>x.from<x.to && x.to<=Date.now()),req.body);
    const {status,...response}=await syncOrders(db,actor(req),req.params.id,{trigger:"backfill",...input},request);
    res.status(status).json(response);
  });
  api.post("/actions",async(req,res)=>{
    res.json(await executeAction(await client(req),req.body));
  });
  api.post("/notifications",async(req,res)=>{
    const {enabled}=valid(z.object({enabled:z.boolean()}).strict(),req.body);
    res.json(await subscription(await client(req),req.params.id,enabled));
  });
  api.use((err,_req,res,_next)=>{
    if(err instanceof OrderError)return res.status(err.status).json({code:err.message,httpStatus:err.upstream});
    res.status(503).json({code:"DATABASE"});
  });
  return api;
}
