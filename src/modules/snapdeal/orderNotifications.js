import MessageValidator from "sns-validator";
import { Router, text } from "express";
import { z } from "zod";
import { basePrisma } from "../../config/prisma.js";
import { id, OrderError } from "./orderClient.js";
import { withSellerTransaction } from "./data.js";

const validator = new MessageValidator();
const verify = envelope => new Promise(resolve=>validator.validate(envelope,err=>resolve(!err)));
const binding=z.object({
  topicArn:z.string().regex(/^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+$/),
  sellerCode:id,accountId:id,environment:z.enum(["sandbox","production"])
}).strict();
const envelopeSchema=z.object({
  Type:z.enum(["Notification","SubscriptionConfirmation"]),TopicArn:id,MessageId:id,
  Message:z.string(),Timestamp:z.string(),Signature:z.string(),SignatureVersion:z.enum(["1","2"]),
  SigningCertURL:z.string(),Subject:z.string().optional(),SubscribeURL:z.string().optional(),Token:z.string().optional()
});

function bindings(){
  try {return z.array(binding).parse(JSON.parse(process.env.SNAPDEAL_SNS_BINDINGS||"[]"));}
  catch {return [];}
}
export async function subscription(client,accountId,enable){
  if(enable && !bindings().some(b=>b.accountId===accountId && b.environment===client.environment))
    throw new OrderError("SNS_CONFIGURATION",409);
  const payload=await client.call("/notification/subscribe/seller",{},enable?"POST":"DELETE");
  if(payload.statusCode!=="OK")throw new OrderError("ACTION_REJECTED",422);
  return {success:true};
}

// Never trust a seller identifier, confirmation URL or order body before SNS verification.
// Webhooks only wake a scoped, authenticated fetch. No notification PII is persisted.
export async function receive(db,body,validate=verify,request=fetch) {
  const parsed=envelopeSchema.safeParse(body);
  if(!parsed.success) return 400;
  const env=parsed.data;
  const routes=bindings().filter(b=>b.topicArn===env.TopicArn);
  if(!routes.length) return 403;
  const host="sns."+env.TopicArn.split(":")[3]+".amazonaws.com";
  if(!env.SigningCertURL.startsWith("https://"+host+"/SimpleNotificationService-") || !await validate(env)) return 403;
  if(env.Type==="SubscriptionConfirmation"){
    if(!env.SubscribeURL||!env.Token) return 400;
    const url=new URL(env.SubscribeURL);
    if(url.origin!=="https://"+host||url.pathname!=="/"||url.username||url.password||
       url.searchParams.get("Action")!=="ConfirmSubscription"||url.searchParams.get("TopicArn")!==env.TopicArn||
       url.searchParams.get("Token")!==env.Token)return 403;
    const response=await request(url,{redirect:"error",signal:AbortSignal.timeout(10000)});
    return response.ok?204:502;
  }
  const message=JSON.parse(env.Message);
  if(message?.notificationType!=="OD05"||message.notificationSystem!=="ORDERS")return 204;
  const selected=routes.filter(b=>b.sellerCode===message.sellerCode);
  if(selected.length!==1)return 403;
  const {accountId,environment}=selected[0];
  const grant=await db.snapdealConnection.findFirst({
    where:{marketplaceAccountId:accountId,environment,status:"verified"},
    select:{id:true,userId:true,workspaceId:true},
  });
  if(!grant)return 204;
  await withSellerTransaction({actualUserId:grant.userId,workspaceId:grant.workspaceId,environment,
    grantId:grant.id,marketplaceAccountId:accountId},async(tx,scope)=>{
    const result=await tx.snapdealWebhookEvent.createMany({data:[{
      ...scope,topicArn:env.TopicArn,messageId:env.MessageId,notificationType:message.notificationType,
      receivedAt:new Date(),processedAt:new Date(),
    }],skipDuplicates:true});
    if(!result.count)return;
    const wake={notificationPending:true,nextRunAt:new Date()};
    await tx.snapdealOrderPoll.upsert({where:{grantId:grant.id},create:{grantId:grant.id,...wake},update:wake});
  },db);
  return 204;
}

export const notifications=Router();
notifications.post("/",text({type:["text/plain","application/json"],limit:"300kb"}),async(req,res)=>{
  try {res.sendStatus(await receive(basePrisma,JSON.parse(req.body)));}
  catch(err){res.sendStatus(err instanceof SyntaxError?400:503);}
});
notifications.use((_error,_req,res,_next)=>res.sendStatus(400));
