import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { config, decrypt } from "./client.js";
import { withSellerTransaction } from "./data.js";

export class OrderError extends Error {
  constructor(code, status = 400, upstream = null) {
    super(code);
    this.status = status;
    this.upstream = upstream;
  }
}

export const modes = ["DROPSHIP", "ONESHIP", "OCPLUS", "VENDOR_SELF", "FC_VOI"];
export const id = z.string().trim().min(1).max(256).refine(v => ![".","..","__proto__","constructor","prototype"].includes(v));
export function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw new OrderError("INVALID_RESPONSE",502);
  return result.data;
}
export const modeOf = value => value?.replace(/_MODEL$/, "");
export const routeFor = {
  DROPSHIP: { base:"/dropship/manifest", filter:"status", list:"manifestSheetList", code:"manifestNo" },
  VENDOR_SELF: { base:"/vendorself/manifest", filter:"status", list:"manifestSheetList", code:"manifestNo" },
  ONESHIP: { base:"/oneship/hos", filter:"statusList", list:"handoverSheets", code:"hosCode", centre:"oneshipCentreCode" },
  OCPLUS: { base:"/ocplus/stn", filter:"statusList", list:"stnSheets", code:"stnCode", centre:"ocplusCentreCode" },
};

export async function sellerClient(db, actor, accountId, request = fetch, delay = sleep) {
  const grant = await db.snapdealConnection.findFirst({
    where:{ marketplaceAccountId:accountId, userId:actor.actualUserId, workspaceId:actor.workspaceId,
      id:actor.grantId, status:"verified", marketplaceAccount:{userId:actor.workspaceId, isActive:true, connectionStatus:"CONNECTED",
      marketplace:{marketplaceCode:"SNAPDEAL",isActive:true}} },
  });
  if (!grant) throw new OrderError("ACCESS",403);
  const cfg = config(grant.environment);
  if (!cfg) throw new OrderError("CONFIGURATION",503);
  const token = decrypt(cfg,grant);
  const context = {workspaceId:grant.workspaceId, actualUserId:grant.userId, marketplaceAccountId:accountId,
    environment:grant.environment, grantId:grant.id};
  const run = work => withSellerTransaction(context,work,db);
  const stats = {retries:0};
  async function call(path, query={}, method="GET", body) {
    if(method!=="GET")await run(()=>Promise.resolve());
    const url = new URL("/seller-api"+path,cfg.gateway);
    url.search = new URLSearchParams(query).toString();
    for (let attempt=0;;attempt++) {
      let res;
      try {
        res = await request(url,{ method, redirect:"error",signal:AbortSignal.timeout(12000),
          headers:{clientId:cfg.clientId,"X-Auth-Token":cfg.partnerToken,"X-Seller-AuthZ-Token":token,
            ...(body && {"Content-Type":"application/json"})},body: body && JSON.stringify(body) });
      } catch { /* Never leak request headers or response text. */ }
      if (method==="GET" && attempt<2 && (!res || [408,429,500,502,503,504].includes(res.status))) {
        const retry = res?.headers?.get("retry-after");
        const wait = retry ? (Number.isFinite(+retry) ? +retry*1000 : Date.parse(retry)-Date.now()) : 0;
        if (wait>15000) throw new OrderError("REMOTE",502,res.status);
        stats.retries++;
        await delay(Math.max(wait||0,300*2**attempt+Math.random()*180));
        continue;
      }
      if (!res) throw new OrderError("NETWORK",502);
      if (res.status!==200) throw new OrderError([401,403].includes(res.status)?"DENIED":"REMOTE",502,res.status);
      const data = await res.json().catch(()=>null);
      if (!data?.payload || typeof data.payload!=="object") throw new OrderError("INVALID_RESPONSE",502);
      return data.payload;
    }
  }
  async function configuration() {
    const fetchedAt = new Date();
    const payload = await call("/seller/config");
    const rows = parse(z.array(z.object({ fulfilmentModelCode:id, invoiceOption:z.string().nullish(),
      specialPanelAccess:z.string().nullish() })),payload.fulfilmentModelCountSRO);
    await run((tx,scope)=>tx.snapdealSellerConfiguration.updateMany({where:{...scope,OR:[{fetchedAt:null},{fetchedAt:{lt:fetchedAt}}]},
      data:{fulfilmentModes:rows,fetchedAt}}));
    return rows;
  }
  return {run,call,configuration,stats,grantId:grant.id,environment:grant.environment};
}

export function allowed(rows, requested) {
  const active = modes.filter(mode => rows.some(r=>r.fulfilmentModelCode===mode));
  if (!active.length || (requested && !active.includes(requested))) throw new OrderError("MODE_UNAVAILABLE",409);
  return requested ? [requested] : active;
}

export async function readHandovers(client, mode, pageNumber=1, status="ALL") {
  const route = routeFor[mode];
  if (!route) throw new OrderError("MODE_UNAVAILABLE",409);
  const payload = await client.call(route.base,{ [route.filter]:status, pageNumber, pageSize:10 });
  return parse(z.array(z.object({[route.code]:id,status:id, packageCount:z.number().nullish(),
    ...(route.centre && {[route.centre]:z.string().nullish()})})),payload[route.list])
    .map(r=>({code:r[route.code],status:r.status,centre:route.centre?r[route.centre]:undefined,count:r.packageCount}));
}
