import { z } from "zod";
import { amount } from "./data.js";
import { id, modeOf, OrderError, parse } from "./orderClient.js";

const optional = z.string().nullish().transform(s => s?.trim() || undefined);
const time = z.number().int().nullish().transform(n=>n==null ? undefined : new Date(n)).pipe(z.date().optional());
const item = z.object({
  suborderCode:id, orderDate:time, productName:z.string().trim().min(1), price:z.int(), mrp:z.int().nullish(),
  supc:id, skuCode:id, siReferenceCode:optional, orderCode:optional, siStatusCode:optional, updated:time,
  customerName:optional, paymentMode:optional, cancellationReason:optional, fulfillmentModelCode:optional,
  packageReferenceCode:optional, serializable:optional, serializedUniqueId:optional,
});
const parcel = z.object({
  packageReferenceCode:id, fulfillmentModelCode:id, awbNo:optional, courierCode:optional,
  centreCode:optional, invoiceNumber:optional, manifestCode:optional, manifestByDate:time,
  shippedDate:time, updated:time, items:z.array(item).min(1),
});

export function packages(payload, stream, permitted) {
  let rows;
  if (stream==="cancelled") {
    const groups = new Map();
    for (const line of parse(z.array(z.object({packageReferenceCode:id,fulfillmentModelCode:id}).passthrough()),payload.items)) {
      const code = parse(id,line.packageReferenceCode);
      if (!groups.has(code)) groups.set(code,{packageReferenceCode:code,fulfillmentModelCode:line.fulfillmentModelCode,items:[]});
      groups.get(code).items.push(line);
    }
    rows = [...groups.values()];
  } else rows = payload.packages;
  return parse(z.array(parcel),rows).map(p=>{
    const mode = modeOf(p.fulfillmentModelCode);
    if (!permitted.includes(mode) || p.items.some(line=>
      (line.packageReferenceCode && line.packageReferenceCode!==p.packageReferenceCode) ||
      (line.fulfillmentModelCode && modeOf(line.fulfillmentModelCode)!==mode))) throw new OrderError("MODE_MISMATCH",409);
    return {...p,mode};
  });
}

function statusFor(rows) {
  if (rows.every(r=>r.cancelled)) return "CANCELLED";
  const live = rows.filter(r=>!r.cancelled);
  if (live.every(r=>r.siStatusCode==="FFD")) return "DELIVERED";
  if (live.every(r=>r.completed || ["SHP","FFD"].includes(r.siStatusCode))) return "SHIPPED";
  if (live.every(r=>["MFG","AHOS","ASTN"].includes(r.siStatusCode))) return "PACKED";
  if (live.every(r=>r.siStatusCode==="PFF")) return "PENDING";
  return "PROCESSING";
}

// One transaction contains the extension writes, core rows and the page checkpoint.
// A package may have multiple different Snapdeal order codes. Preserve each on its item.
export async function importPackage(tx,scope,p,stream) {
  const {workspaceId:userId,marketplaceAccountId,environment}=scope;
  const key = {...scope,packageReferenceCode:p.packageReferenceCode};
  const old = await tx.snapdealOrderData.findFirst({where:key});
  const cancelled = stream==="cancelled";
  const completed = stream==="completed";
  const sourceTime = p.updated || p.shippedDate || p.items.find(i=>i.updated)?.updated;
  const observed = sourceTime || new Date();
  const fresh = !old || observed >= old.sourceUpdatedAt;
  const fields = {
    centreCode:p.centreCode,invoiceNumber:p.invoiceNumber,manifestByDate:p.manifestByDate,
    manifestCode:p.manifestCode,shippedDate:p.shippedDate,courierCode:p.courierCode,
  };
  const buyer = p.items.find(i=>i.customerName)?.customerName;
  const core = {paymentMethod:p.items[0].paymentMode, trackingId:p.awbNo, purchaseDate:p.items[0].orderDate,
    fulfillmentChannel:p.fulfillmentModelCode};
  let orderId = old?.orderId;
  if (!old) {
    const created = await tx.order.create({data:{
      userId,marketplaceAccountId,salesChannel:"SNAPDEAL",customerName:buyer || "",
      orderNumber:["SNAPDEAL",environment,marketplaceAccountId,p.packageReferenceCode].join(":"),
      ...core,
    }});
    orderId = created.id;
    await tx.snapdealOrderData.create({data:{...key,...fields,orderId,sourceUpdatedAt:observed}});
  } else if (fresh && !cancelled) {
    await tx.snapdealOrderData.updateMany({where:key,data:{...fields,sourceUpdatedAt:observed}});
  }
  let changed=0;
  for (const line of p.items) {
    const where = {...scope,suborderCode:line.suborderCode};
    const existing = await tx.snapdealOrderItemData.findFirst({where});
    if (existing && existing.orderId!==orderId) throw new OrderError("PACKAGE_CONFLICT",409);
    const sourceUpdatedAt = line.updated || sourceTime || existing?.sourceUpdatedAt || observed;
    if (existing && (
      (existing.cancelled && !cancelled) || (existing.completed && !completed && !cancelled) ||
      (existing.siStatusCode==="FFD" && line.siStatusCode!=="FFD" && !cancelled) ||
      (sourceUpdatedAt<existing.sourceUpdatedAt && !cancelled && !(completed && !existing.completed))
    )) continue;
    const mapping=await tx.snapdealProductMapping.findFirst({
      where:{...scope,supc:line.supc,sellerSku:line.skuCode},select:{productVariantId:true}
    });
    const price=amount(line.price);
    const common={productName:line.productName,sku:line.skuCode,sellerSku:line.skuCode,
      productVariantId:mapping?.productVariantId,quantity:1,unitPrice:price.toNumber(),totalPrice:price.toNumber()};
    const details={siReferenceCode:line.siReferenceCode,orderCode:line.orderCode,
      siStatusCode:line.siStatusCode ?? (completed && !existing?.completed ? null : undefined),supc:line.supc,price,
      mrp:line.mrp==null ? undefined : amount(line.mrp),sourceUpdatedAt,
      cancelled:cancelled || ["OOS","CLD"].includes(line.siStatusCode),completed,
      cancellationReason:line.cancellationReason};
    if (existing) {
      await tx.snapdealOrderItemData.updateMany({where,data:details});
      await tx.orderItem.update({where:{id:existing.orderItemId,orderId},data:common});
    } else {
      const created=await tx.orderItem.create({data:{orderId,...common}});
      await tx.snapdealOrderItemData.create({data:{...where,...details,orderItemId:created.id,orderId}});
    }
    changed++;
  }
  const rows=await tx.snapdealOrderItemData.findMany({where:{...scope,orderId}});
  const codes=[...new Set(rows.map(r=>r.orderCode).filter(Boolean))];
  const total=rows.reduce((sum,r)=>sum.plus(r.price),amount(0));
  await tx.order.update({where:{id:orderId,userId,marketplaceAccountId},data:{
    ...(fresh && changed && !cancelled ? {...core,customerName:buyer} : {}),
    channelOrderId:codes.length===1?codes[0]:null, status:statusFor(rows),totalAmount:total.toNumber(),
  }});
  return {created:!old,items:changed};
}
