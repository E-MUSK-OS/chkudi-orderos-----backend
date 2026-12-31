import cron from "node-cron";
import { basePrisma } from "../../config/prisma.js";
import { pollOrders } from "./orderSync.js";
import { config, environments } from "./client.js";

export function startOrderPoller() {
  if (!environments.some(env=>config(env)) || process.env.SNAPDEAL_DISABLE_POLLER==="true") return;
  return cron.schedule("* * * * *",async()=>{
    try {await pollOrders(basePrisma);}
    catch {console.warn("Snapdeal poller could not read due accounts");}
  },{noOverlap:true,timezone:"UTC"});
}
