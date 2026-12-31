import { randomUUID } from "node:crypto";
import { z } from "zod";
import { allowed, OrderError, sellerClient } from "./orderClient.js";
import { importPackage, packages } from "./orderImport.js";

const WEEK = 7*86400000;
const leaseEnd = () => new Date(Date.now()+120000);
const progress = z.object({page:z.int().positive(),last:z.string().optional(),
  origin:z.int().optional(),start:z.int().optional(),end:z.int().optional(),through:z.int().optional(),watermark:z.int().optional(),
  modes:z.string().optional()});

export async function configurePolling(client,intervalMinutes) {
  const options={intervalMinutes,nextRunAt:intervalMinutes ? new Date() : null};
  await client.run(tx=>tx.snapdealOrderPoll.upsert({where:{grantId:client.grantId},
    create:{grantId:client.grantId,...options}, update:options}));
}

async function claim(client,runKey,trigger) {
  return client.run(async (tx,scope)=>{
    const { grantId }=client;
    await tx.snapdealOrderPoll.createMany({data:[{grantId}],skipDuplicates:true});
    const acquired=await tx.snapdealOrderPoll.updateMany({
      where:{grantId,OR:[{leaseUntil:null},{leaseUntil:{lt:new Date()}}],
        ...(trigger==="poll" && {nextRunAt:{lte:new Date()}})},
      data:{leaseOwner:runKey,leaseUntil:leaseEnd(),notificationPending:false},
    });
    if (!acquired.count) throw new OrderError("BUSY",409);
    const poll=await tx.snapdealOrderPoll.findUnique({where:{grantId}});
    await tx.snapdealSyncLog.updateMany({where:{...scope,operation:"orders",state:"RUNNING"},
      data:{state:"FAILED",errorCode:"INTERRUPTED",finishedAt:new Date()}});
    await tx.snapdealSyncLog.create({data:{...scope,operation:"orders",grantId,runKey,startedAt:new Date()}});
    return poll;
  });
}

// Only the current lease holder can commit an import. The cursor moves in the
// same transaction as all rows in one response.
async function page(client,runKey,stream,cursor,permitted,stats) {
  const cancelled = stream==="cancelled" || stream==="backfill";
  const fModes=permitted.join(",");
  const pageNumber=cursor.modes && cursor.modes!==fModes?1:cursor.page;
  const query={fModes,pageNumber,pageSize:10};
  if(cancelled) Object.assign(query,{startDate:cursor.start,endDate:cursor.end});
  const payload=await client.call(cancelled?"/suborders/cancelled":"/orders/"+stream,query);
  const rows=packages(payload,cancelled?"cancelled":stream,permitted);
  const size=cancelled?payload.items.length:rows.length;
  const signature=JSON.stringify(rows.flatMap(r=>r.items.map(i=>i.suborderCode)).sort());
  if(size && pageNumber>1 && signature===cursor.last) throw new OrderError("REPEATED_PAGE",502);
  let next = { ...cursor, modes:fModes, page:pageNumber+1, last:signature };
  if (size<10) {
    if(cancelled && cursor.end<cursor.through) next={page:1,...(cursor.origin!==undefined && {origin:cursor.origin}),start:cursor.end+1,end:Math.min(cursor.end+WEEK,cursor.through),through:cursor.through};
    else if(stream==="cancelled") next={page:1,watermark:cursor.through};
    else next=null;
  }
  const counts=await client.run(async (tx,scope)=>{
    const owner={grantId:client.grantId,leaseOwner:runKey};
    const lease=await tx.snapdealOrderPoll.updateMany({where:owner,data:{leaseUntil:leaseEnd()}});
    if(!lease.count) throw new OrderError("LEASE_LOST",409);
    const poll=await tx.snapdealOrderPoll.findFirst({where:owner});
    const cursors={...poll.cursors};
    if(next) cursors[stream]=next; else delete cursors[stream];
    let created=0,items=0;
    for(const p of rows) {
      const result=await importPackage(tx,scope,p,cancelled?"cancelled":stream);
      created+=Number(result.created);
      items+=result.items;
    }
    await tx.snapdealOrderPoll.updateMany({where:owner,data:{cursors}});
    await tx.snapdealSyncLog.updateMany({where:{...scope,operation:"orders",runKey},data:{
      processed:{increment:rows.length},orderProgress:{...stats,stream,pageNumber,created:stats.created+created,
        items:stats.items+items,retries:client.stats.retries},
    }});
    return {created,items};
  });
  stats.created+=counts.created;
  stats.items+=counts.items;
  stats.pages++;
  stats.processed+=rows.length;
  return next?.watermark ? null : next;
}

export async function syncOrders(db,actor,accountId,options={},request=fetch,delay) {
  const runKey=randomUUID();
  const trigger=options.trigger || "manual";
  let client,poll;
  try {
    client=await sellerClient(db,actor,accountId,request,delay);
    poll=await claim(client,runKey,trigger);
  } catch(err) {
    return {status:err.status||503,code:err instanceof OrderError?err.message:"DATABASE"};
  }
  const stats={trigger,pages:0,processed:0,created:0,items:0,retries:0,streams:{}};
  const now=Date.now();
  let failure,pending=false;
  try {
    const permitted=allowed(await client.configuration());
    stats.modes=permitted;
    const streams=options.from!==undefined?["backfill"]:["new","cancelled","completed"];
    if (options.from===undefined && poll.cursors.backfill && !streams.includes("backfill")) streams.push("backfill");
    for(const stream of streams) {
      let cursor=progress.parse(poll.cursors[stream]||{page:1});
      if(stream==="cancelled" && !cursor.end) {
        const start=Math.max(0,(cursor.watermark || now-WEEK+60001)-60000);
        cursor={page:1,start,end:Math.min(start+WEEK-1,now),through:now};
      }
      if(stream==="backfill" && options.from!==undefined) {
        if(cursor.end && (options.to!==cursor.through || options.from!==(cursor.origin??cursor.start)))
          throw new OrderError("BACKFILL_ACTIVE",409);
        if (!cursor.end)cursor={...cursor,origin:options.from,start:options.from,end:Math.min(options.from+WEEK-1,options.to),through:options.to};
      }
      // Freeze the first requested date window even if the first provider call fails.
      if (cursor.start !== undefined && !poll.cursors[stream]?.end) {
        await client.run(async tx=>{
          const where={grantId:client.grantId,leaseOwner:runKey};
          const current=await tx.snapdealOrderPoll.findFirst({where});
          if (!current) throw new OrderError("LEASE_LOST",409);
          await tx.snapdealOrderPoll.updateMany({where,data:{cursors:{...current.cursors,[stream]:cursor}}});
        });
      }
      const detail=stats.streams[stream]={page:cursor.page};
      try {
        for(let n=0;cursor && n<10;n++) {
          detail.page=cursor.page;
          if(cursor.start!==undefined) { detail.start=cursor.start; detail.end=cursor.end; }
          cursor=await page(client,runKey,stream,cursor,permitted,stats);
        }
        detail.pending=!!cursor;
        pending ||= !!cursor;
      } catch(err) {
        failure ||= err;
        detail.error=err instanceof OrderError?err.message:"DATABASE";
        if(err.message==="LEASE_LOST" || err.message==="DENIED") break;
      }
    }
  } catch(err) { failure=err; }
  stats.retries=client.stats.retries;
  const code=failure ? (failure instanceof OrderError?failure.message:"DATABASE") : null;
  const state=failure?(stats.pages?"PARTIAL":"FAILED"):pending?"PARTIAL":"SUCCEEDED";
  await client.run(async (tx,scope)=>{
    const where={grantId:client.grantId,leaseOwner:runKey};
    const current=await tx.snapdealOrderPoll.findFirst({where});
    if(!current) throw new OrderError("LEASE_LOST",409);
    const wait=current.notificationPending?0:failure?60000:pending?30000:current.intervalMinutes*60000;
    const retryNotification=poll.notificationPending && (failure || pending);
    const nextRunAt=current.notificationPending||retryNotification||current.intervalMinutes ? new Date(Date.now()+wait):null;
    await tx.snapdealOrderPoll.updateMany({where,data:{leaseOwner:null,leaseUntil:null,nextRunAt,...(retryNotification && {notificationPending:true})}});
    await tx.snapdealSyncLog.updateMany({where:{...scope,runKey,operation:"orders"},data:{
      state,finishedAt:new Date(),processed:stats.processed,failed:failure?1:0,errorCode:code,
      httpStatus:failure?.upstream||null,orderProgress:stats,
    }});
  });
  return {status:failure?(failure.status||503):200,code,processed:stats.processed,created:stats.created,pending,unlinked:0};
}

export async function pollOrders(db) {
  const due=await db.snapdealOrderPoll.findMany({
    where:{nextRunAt:{lte:new Date()},OR:[{leaseUntil:null},{leaseUntil:{lt:new Date()}}],
      grant:{status:"verified",marketplaceAccount:{isActive:true,connectionStatus:"CONNECTED",marketplace:{marketplaceCode:"SNAPDEAL",isActive:true}}}},
    select:{grant:{select:{id:true,userId:true,workspaceId:true,marketplaceAccountId:true}}},orderBy:{nextRunAt:"asc"},take:25
  });
  for(const {grant} of due) {
    try {
      await syncOrders(db,{actualUserId:grant.userId,workspaceId:grant.workspaceId,grantId:grant.id},
        grant.marketplaceAccountId,{trigger:"poll"});
    } catch { /* Database lease expiry allows another worker to resume. */ }
  }
}
