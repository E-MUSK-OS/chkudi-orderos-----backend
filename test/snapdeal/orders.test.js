import test from "node:test";
import assert from "node:assert/strict";
import { executeAction } from "../../src/modules/snapdeal/orderActions.js";
import { packages } from "../../src/modules/snapdeal/orderImport.js";
import { allowed } from "../../src/modules/snapdeal/orderClient.js";
import { receive, subscription } from "../../src/modules/snapdeal/orderNotifications.js";

const link="https://sdl-seller-api.s3.amazonaws.com/doc.pdf";
function provider(mode,state,option="NONE",overrides={}) {
  const calls=[];
  const line={suborderCode:"sub",siReferenceCode:"ref",siStatusCode:state,skuCode:"SKU",supc:"supc",price:1200,productName:"item",...overrides};
  const client={
    calls,
    configuration:async()=>[{fulfilmentModelCode:mode,invoiceOption:option}],
    async call(path,query,method="GET",body){
      if(method==="GET"){
        if(path.endsWith("/package"))return {packages:[{packageReferenceCode:"package",fulfillmentModelCode:mode+"_MODEL",centreCode:"A",awbNo:"awb",items:[line]}]};
        return {handoverSheets:[{hosCode:"sheet",oneshipCentreCode:"A",status:state}]};
      }
      calls.push({path,method,body});
      const success={operationSuccessful:true};
      const result={package:success};
      return {...success,downloadLink:link,orderDetails:result,handOverCode:"sheet",handOverDetails:result,
        invoiceUpdatesResponse:result,imeiUpdatesResponse:{sub:success},subOrderStatusUpdatesResponse:{ref:success},
        orderStatusUpdatesResponse:result,trackingDetailsUpdatesResponse:result};
    }
  };
  return client;
}
const cmd=(action,mode="DROPSHIP",data={})=>({action,mode,confirm:true,packageReferenceCode:"package",...data});

test("mode policy fails closed for SD+, read-only FC_VOI, mixed or unconfigured modes",async()=>{
  assert.throws(()=>allowed([{fulfilmentModelCode:"SD+"}]));
  assert.throws(()=>packages({packages:[{packageReferenceCode:"a",fulfillmentModelCode:"ONESHIP_MODEL",items:[
    {suborderCode:"b",skuCode:"sku",supc:"s",productName:"p",price:1}
  ]}]},"new",["DROPSHIP"]),/MODE_MISMATCH/);
  const client=provider("FC_VOI","PFF");
  await assert.rejects(executeAction(client,cmd("print","FC_VOI")),/MODE_UNAVAILABLE/);
  await assert.rejects(executeAction(client,cmd("print","SD+")),/INVALID_ACTION/);
  await assert.rejects(executeAction(client,cmd("print","VENDOR_SELF")),/MODE_UNAVAILABLE/);
  assert.equal(client.calls.length,0);
});

test("PFF checks serialization and invoice requirements and uses the correct identifiers",async()=>{
  const c=provider("DROPSHIP","PFF","MANUAL",{serializable:"IMEI"});
  await assert.rejects(executeAction(c,cmd("print")),/IMEI_REQUIRED/);
  await assert.rejects(executeAction(provider("DROPSHIP","PFF","MANUAL"),cmd("print")),/INVOICE_REQUIRED/);
  await executeAction(c,cmd("imei","DROPSHIP",{suborderCode:"sub",value:"serial"}));
  await executeAction(c,cmd("invoice","DROPSHIP",{invoiceCode:"I1"}));
  await executeAction(c,cmd("outOfStock","DROPSHIP",{suborderCode:"sub"}));
  assert.deepEqual(c.calls.map(x=>x.body),[
    {imeiUpdates:{sub:"serial"}},{invoiceUpdates:{package:{invoiceCode:"I1",fulfillmentType:"DROPSHIP"}}},
    {subOrderStatusUpdates:{ref:"OOS"}}
  ]);
  assert.equal((await executeAction(provider("DROPSHIP","PFF"),cmd("print"))).downloadLink,link);
  await assert.rejects(executeAction(provider("DROPSHIP","PRNT"),cmd("print")),/STATE_NOT_ALLOWED/);
  assert.equal((await executeAction(provider("DROPSHIP","PRNT"),cmd("reprint"))).downloadLink,link);
});

test("Vendor Self tracking and delivered actions require distinct states", async()=>{
  const info={trackingLink:"https://courier.example/track",courierName:"courier",trackingNumber:"awb"};
  const c=provider("VENDOR_SELF","PFF");
  await executeAction(c,cmd("tracking","VENDOR_SELF",info));
  assert.deepEqual(c.calls[0].body,{trackingDetailsUpdates:{package:info}});
  const delivered=cmd("delivered","VENDOR_SELF",{comment:"received"});
  await assert.rejects(executeAction(c,delivered),/STATE_NOT_ALLOWED/);
  const ship=provider("VENDOR_SELF","SHP");
  await executeAction(ship,delivered);
  assert.equal(ship.calls[0].body.orderStatusUpdates.package.fieldValue,"VENDOR_MARKED_DELIVERED");
  await assert.rejects(executeAction(provider("VENDOR_SELF",undefined),delivered),/STATE_NOT_ALLOWED/);
});

test("one package per handover, correct sheet family and state, no writes on wrong state",async()=>{
  for(const [mode,base] of [["DROPSHIP","/dropship/manifest"],["VENDOR_SELF","/vendorself/manifest"],["ONESHIP","/oneship/hos"],["OCPLUS","/ocplus/stn"]]){
    const c=provider(mode,mode==="OCPLUS"?"BARP":"PRNT");
    const add=cmd("handover",mode,{packed:true});
    await executeAction(c,add);
    assert.deepEqual(c.calls[0],{method:"POST",path:base,body:{orderCodes:["package"]}});
    await assert.rejects(executeAction(provider(mode,"PFF"),add),/STATE_NOT_ALLOWED/);
  }
  const closed=provider("ONESHIP","CLOSED");
  const action={mode:"ONESHIP",handOverCode:"sheet",confirm:true};
  await assert.rejects(executeAction(closed,{...action,action:"printHandover"}),/STATE_NOT_ALLOWED/);
  await executeAction(closed,{...action,action:"reprintHandover"});
  assert.equal(closed.calls[0].path,"/oneship/hos/reprint");
});

test("notification registration requires a binding and rejects unsigned, mismatched and untrusted events",async()=>{
  const topicArn="arn:aws:sns:ap-south-1:123456789012:events";
  const envelope={Type:"Notification",TopicArn:topicArn,MessageId:"m",Message:'{"notificationType":"OD05","notificationSystem":"ORDERS","sellerCode":"other"}',
    Timestamp:new Date().toISOString(),Signature:"invalid",SignatureVersion:"2",SigningCertURL:"https://sns.ap-south-1.amazonaws.com/SimpleNotificationService-test.pem"};
  process.env.SNAPDEAL_SNS_BINDINGS="[]";
  await assert.rejects(subscription({environment:"sandbox"},"a",true),/SNS_CONFIGURATION/);
  process.env.SNAPDEAL_SNS_BINDINGS=JSON.stringify([{topicArn,accountId:"a",environment:"sandbox",sellerCode:"code"}]);
  assert.equal(await receive({},envelope,async()=>false),403);
  assert.equal(await receive({},envelope,async()=>true),403);
  assert.equal(await receive({},{...envelope,SigningCertURL:"https://other.example/test"},async()=>true),403);
  const client={environment:"sandbox",call:async(path,q,method)=>{
    assert.equal(path,"/notification/subscribe/seller");assert.equal(method,"POST");return {statusCode:"OK"};}};
  assert.deepEqual(await subscription(client,"a",true),{success:true});
});
