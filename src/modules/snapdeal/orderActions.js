import {z} from "zod";
import {allowed, id, modes, OrderError, parse, readHandovers, routeFor} from "./orderClient.js";
import {packages} from "./orderImport.js";

const base={mode:z.enum(modes),confirm:z.literal(true)};
const pack={...base,packageReferenceCode:id};
const sheet={...base,handOverCode:id};
const action=(name,shape)=>z.object({action:z.literal(name),...shape}).strict();
export const actionInput=z.discriminatedUnion("action",[
  action("imei",{...pack,suborderCode:id,value:id}),
  action("outOfStock",{...pack,suborderCode:id}),
  action("invoice",{...pack,invoiceCode:id}),
  action("invoiceSeries",{...base,invoiceCodes:z.array(id).nonempty()}),
  action("tracking",{...pack,courierName:id,trackingNumber:id,trackingLink:z.url({protocol:/^https?$/})}),
  action("delivered",{...pack,comment:id}),
  action("print",{...pack,thermalEnabled:z.boolean().optional()}),
  action("reprint",{...pack,thermalEnabled:z.boolean().optional(),source:z.enum(["new","completed","handover"]).default("new"),handOverCode:id.optional()}),
  action("handover",{...pack,packed:z.literal(true),handOverCode:id.optional()}),
  action("printHandover",sheet),action("reprintHandover",sheet),
]);

function requireState(ok,code="STATE_NOT_ALLOWED") {
  if(!ok) throw new OrderError(code,409);
}

export async function detail(client,mode,source,code,handOverCode) {
  let path,query={fModes:mode};
  if(source==="handover"){
    requireState(handOverCode && routeFor[mode]);
    path=routeFor[mode].base+"/"+encodeURIComponent(handOverCode)+"/orders";
    query={};
  } else if(source==="postManifest"){
    // Reference title and requestedURI agree. The generated OpenAPI key differs in case.
    path="/suborders/allCancelledOrders";
    query.suborderCode=code;
    source="cancelled";
  } else if(source==="cancelled") path="/suborders/cancelled/"+encodeURIComponent(code);
  else if(["new","completed"].includes(source)) path="/orders/"+source+"/"+encodeURIComponent(code);
  else throw new OrderError("INVALID_SOURCE");
  const result=packages(await client.call(path,query),source,[mode]);
  const found=result.find(p=>source==="cancelled"?p.items.some(i=>i.suborderCode===code):p.packageReferenceCode===code);
  if(!found) throw new OrderError("ORDER_NOT_FOUND",404);
  return found;
}

function documentLink(payload) {
  let url;
  try { url=new URL(payload.downloadLink); } catch { throw new OrderError("DOCUMENT_UNAVAILABLE",502); }
  const hosts=["sdl-seller-api.s3.amazonaws.com","sdstg.s3.amazonaws.com",
    ...(process.env.SNAPDEAL_DOCUMENT_HOSTS||"").split(",").map(h=>h.trim()).filter(Boolean)];
  if(url.protocol!=="https:" || url.username || url.password || url.port || !hosts.includes(url.hostname))
    throw new OrderError("DOCUMENT_HOST",502);
  return {downloadLink:url.href};
}
function accepted(record) {
  if(record?.operationSuccessful!==true) throw new OrderError("ACTION_REJECTED",422);
}
async function sheetFor(client,mode,code,printed) {
  for(let page=1;page<=100;page++) {
    const rows=await readHandovers(client,mode,page,printed?"PRINTED":"UNPRINTED");
    const found=rows.find(r=>r.code===code);
    if(found){
      requireState(printed ? ["PRINTED","CLOSED"].includes(found.status) : !["PRINTED","CLOSED"].includes(found.status));
      return found;
    }
    if(rows.length<10) break;
  }
  throw new OrderError("HANDOVER_NOT_FOUND",409);
}

// Each operation re-reads Snapdeal. Never re-send a mutation after a timeout.
export async function executeAction(client,input) {
  const parsed=actionInput.safeParse(input);
  if(!parsed.success) throw new OrderError("INVALID_ACTION");
  const data=parsed.data;
  const {action,mode,handOverCode,packageReferenceCode:code}=data;
  const settings=await client.configuration();
  allowed(settings,mode);
  const route=routeFor[mode];
  requireState(route,"MODE_UNAVAILABLE");
  const option=settings.find(s=>s.fulfilmentModelCode===mode).invoiceOption;
  const send=(path,body,method="POST")=>client.call(path,{},method,body);
  if(action==="invoiceSeries"){
    requireState(option==="BULK","INVOICE_OPTION");
    const payload=await send("/seller/invoices",{invoiceCodes:[...new Set(data.invoiceCodes)]});
    for(const number of data.invoiceCodes)accepted(payload.invoiceSeriesUploadResponse?.[number]);
    return {success:true};
  }
  if(action==="printHandover" || action==="reprintHandover"){
    const reprint=action==="reprintHandover";
    await sheetFor(client,mode,handOverCode,reprint);
    const payload=await send(route.base+(reprint?"/reprint":"/print"),{handOverCode});
    accepted(payload);
    return documentLink(payload);
  }
  const source=action==="delivered"?"completed":data.source||"new";
  const p=await detail(client,mode,source,code,handOverCode);
  const all=(...states)=>p.items.every(line=>states.includes(line.siStatusCode));
  if(action==="delivered"){
    requireState(mode==="VENDOR_SELF" && all("SHP"));
    const payload=await send("/orders/bulk/status",{orderStatusUpdates:{[code]:{fieldValue:"VENDOR_MARKED_DELIVERED",comment:data.comment}}});
    accepted(payload.orderStatusUpdatesResponse?.[code]);
  } else if(action==="handover"){
    requireState(mode==="OCPLUS"?all("BARP"):all("PRNT"));
    if(route.centre)requireState(p.centreCode,"CENTRE_UNKNOWN");
    if(handOverCode) {
      const sheet=await sheetFor(client,mode,handOverCode,false);
      if(route.centre)requireState(sheet.centre===p.centreCode,"CENTRE_MISMATCH");
    }
    const payload=await send(route.base+(handOverCode?"/"+encodeURIComponent(handOverCode):""),{orderCodes:[code]},handOverCode?"PUT":"POST");
    accepted(payload.handOverDetails?.[code]);
    return {handOverCode:parse(id,payload.handOverCode??handOverCode)};
  } else if(action==="reprint"){
    requireState(all("PRNT","BARP","AHOS","ASTN","MFG","SHP","FFD"));
    const payload=await send("/orders/reprint",{orderCode:code,thermalEnabled:data.thermalEnabled});
    accepted(payload);
    return documentLink(payload);
  } else if(action==="outOfStock"||action==="imei"){
    const line=p.items.find(i=>i.suborderCode===data.suborderCode);
    requireState(line?.siStatusCode==="PFF");
    if(action==="outOfStock"){
      const ref=parse(id,line.siReferenceCode);
      const payload=await send("/orders/suborder/bulk/status",{subOrderStatusUpdates:{[ref]:"OOS"}});
      accepted(payload.subOrderStatusUpdatesResponse?.[ref]);
    } else {
      requireState(line.serializable && !line.serializedUniqueId);
      const payload=await send("/orders/suborder/bulk/imei",{imeiUpdates:{[line.suborderCode]:data.value}});
      accepted(payload.imeiUpdatesResponse?.[line.suborderCode]);
    }
  } else {
    requireState(all("PFF"));
    if(action==="invoice"){
      requireState(["MANUAL","BULK"].includes(option),"INVOICE_OPTION");
      const payload=await send("/orders/invoice",{invoiceUpdates:{[code]:{fulfillmentType:mode,invoiceCode:data.invoiceCode}}});
      accepted(payload.invoiceUpdatesResponse?.[code]);
    } else if(action==="tracking"){
      requireState(mode==="VENDOR_SELF");
      const {courierName,trackingNumber,trackingLink}=data;
      const payload=await send("/orders/trackingDetails",{trackingDetailsUpdates:{[code]:{courierName,trackingNumber,trackingLink}}});
      accepted(payload.trackingDetailsUpdatesResponse?.[code]);
    } else if(action==="print"){
      requireState(p.items.every(line=>line.serializable!=="IMEI"||line.serializedUniqueId),"IMEI_REQUIRED");
      requireState(["NONE","AUTO"].includes(option)||p.invoiceNumber,"INVOICE_REQUIRED");
      requireState(mode!=="VENDOR_SELF"||p.awbNo,"TRACKING_REQUIRED");
      const payload=await send("/orders/print",{orderCodes:[code],fulfillmentType:mode,thermalEnabled:data.thermalEnabled});
      accepted(payload.orderDetails?.[code]);
      return documentLink(payload);
    } else throw new OrderError("INVALID_ACTION");
  }
  return {success:true};
}
