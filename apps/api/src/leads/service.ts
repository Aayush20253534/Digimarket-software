import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@digimarket/db";
import {leadCycleTimestampRange,agencyToday,meetingDiscoveryDataSchema,businessTypePatch} from "@digimarket/contracts";
import type { LeadCreateInput, LeadUpdateInput, LeadListQuery, LeadBulkDeleteInput, FollowUpListQuery, LeadTemperature, MeetingListQuery, MeetingConflictQuery, MeetingDiscoverySave } from "@digimarket/contracts";
import type { Principal } from "../auth/service";
import { AuthError, forbidden, invalid } from "../auth/errors";
import { canonicalPhone, phoneVariants, classifySignal, classifyAmbiguous, isTestMessage, signalKey, type WhatsAppSignal, type IntakeSource, type Classification } from "../whatsapp/classification";

import {decideTriage,explicitIntent,nextQuestion,sourceEvidence,triageEnabled,triageTextHash,type Origin,type TriageReply} from "../whatsapp/triage";

const deny=(actor:Principal,key:string)=>{if(!actor.permissions.has(key))throw forbidden();};
const missing=()=>new AuthError(404,"NOT_FOUND","Lead not found");
const clash=()=>new AuthError(409,"VERSION_CONFLICT","Lead changed; refresh before editing");
const clean=(s:string)=>s.trim().replace(/\s+/g," ").toLocaleLowerCase("en-US");
function phone(value?:string){
  if(!value?.trim())return null;
  const digits=value.replace(/\D/g,"");
  if(digits.length<7||digits.length>15)throw invalid("Phone number must contain 7 to 15 digits");
  return digits;
}
// Meeting form fields use agency-local civil time in Asia/Kolkata (UTC+05:30).
const indiaOffset=330*60_000;
const meetingLocal=(instant:Date)=>{
 const local=new Date(instant.getTime()+indiaOffset).toISOString();
 return {on:local.slice(0,10),time:local.slice(11,16)};
};
function meetingInstant(on:string,time:string){
 const [year,month,day]=on.split("-").map(Number);
 const [hour,minute]=time.split(":").map(Number);
 const result=new Date(Date.UTC(year,month-1,day,hour,minute)-indiaOffset);
 const roundtrip=meetingLocal(result);
 if(roundtrip.on!==on||roundtrip.time!==time)throw invalid("Invalid meeting date or time");
 return result;
}
const safeCSV=(s:string)=>'"'+(/^[\s]*[=+@\-\t\r]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';
const urlOrNull=(s?:string)=>s?.trim()||null;
const keyFor=(batch:string,i:number)=>{
  const h=createHash("sha256").update(batch+":"+i).digest("hex");
  return [h.slice(0,8),h.slice(8,12),"4"+h.slice(13,16),"8"+h.slice(17,20),h.slice(20,32)].join("-");
};
type Tx=Prisma.TransactionClient;
// Verified attribution and configured exact Meta starters both qualify for
// automatic CRM intake. Preserve the attribution distinction in the record.
const metaAutoEligible=(row:{source:string;adId:string|null;intent:string;resolution:string;method:string;evidence:string|null})=>
 row.resolution==="PENDING"&&row.intent!=="NON_LEAD"&&(
 (row.source==="META_VERIFIED"&&!!row.adId)||
 (row.source==="META_PROBABLE"&&row.intent==="ENQUIRY"&&row.method==="RULE"&&row.evidence==="Exact Meta Ads starter"));

export class LeadsService {
 constructor(private readonly db:PrismaClient){}
 private canEdit(a:Principal,_r:{assignedToId:string|null;createdById:string}){
   void _r;
   return a.permissions.has("leads.edit") || a.permissions.has("leads.edit.own");
 }
 private async find(a:Principal,id:string){
   deny(a,"leads.read");
   const r=await this.db.lead.findFirst({where:{id,organizationId:a.organizationId,deletedAt:null}});
   if(!r)throw missing();
   return r;
 }
 private async addIn(tx:Tx,a:Principal,input:LeadCreateInput,importKey?:string,initialStatus?:"PENDING"|"AWAITING_REPLY"){
   const normalizedPhone=phone(input.phone);
   // Both manual and webhook paths use the same transaction lock to prevent
   // duplicate leads when two messages or form submissions arrive concurrently.
   if(normalizedPhone)await this.lockWhatsApp(tx,a.organizationId,normalizedPhone);
   if(await tx.lead.findFirst({where:{organizationId:a.organizationId,normalizedPhone:normalizedPhone?{in:phoneVariants(normalizedPhone)}:null}}))
     throw new AuthError(409,"LEAD_ALREADY_EXISTS","This phone number already belongs to a lead");
   const r=await tx.lead.create({data:{
     organizationId:a.organizationId,businessName:"Lead "+normalizedPhone,
     normalizedBusinessName:"lead "+normalizedPhone,contactName:null,
     phone:input.phone.trim(),normalizedPhone,
     createdById:a.userId,importKey:importKey??null,
     source:input.source??"COLD_CALL",
     status:initialStatus??(input.source==="COLD_MESSAGE"?"AWAITING_REPLY":"PENDING"),
   }});
   await tx.leadActivity.create({data:{leadId:r.id,actorId:a.userId,kind:"CREATED"}});
   await this.flagDuplicates(tx,a.organizationId,r.id,r.normalizedPhone,r.normalizedBusinessName);
   await tx.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,
     action:"leads.created",entityType:"Lead",entityId:r.id,
     afterRedacted:{status:r.status}}});
   return r;
 }
 private async flagDuplicates(tx:Tx,org:string,id:string,normalizedPhone:string|null,normalizedBusinessName:string){
   const clauses:Prisma.LeadWhereInput[]=[{normalizedBusinessName}];
   if(normalizedPhone)clauses.push({normalizedPhone});
   const others=await tx.lead.findMany({where:{organizationId:org,deletedAt:null,id:{not:id},OR:clauses},
     select:{id:true,normalizedPhone:true,normalizedBusinessName:true},take:100});
   if(others.length){
     await tx.leadDuplicateCandidate.createMany({data:others.map(o=>({
       organizationId:org,leadId:id<o.id?id:o.id,candidateId:id<o.id?o.id:id,
       reason:normalizedPhone&&o.normalizedPhone===normalizedPhone?"PHONE_MATCH":"BUSINESS_MATCH",
     })),skipDuplicates:true});
   }
 }
 async metrics(a:Principal,cycle?:string){
   deny(a,"leads.read");
   const where={organizationId:a.organizationId,deletedAt:null,...(cycle?{createdAt:leadCycleTimestampRange(cycle)}:{})};
   const [total,pending,yetToCall,meetingProcess,decisionPending,agreementPending,followUp,approved,rejected,converted,callNotPicking,callBusy,expired,dormant,awaitingReply]=await Promise.all([
     this.db.lead.count({where}),
     this.db.lead.count({where:{...where,status:"PENDING"}}),
     this.db.lead.count({where:{...where,status:"YET_TO_CALL"}}),
     this.db.lead.count({where:{...where,status:"MEETING_PROCESS"}}),
     this.db.lead.count({where:{...where,status:"DECISION_PENDING"}}),
     this.db.lead.count({where:{...where,status:"AGREEMENT_PENDING"}}),
     this.db.lead.count({where:{...where,status:"FOLLOW_UP"}}),
     this.db.lead.count({where:{...where,status:"APPROVED"}}),
     this.db.lead.count({where:{...where,status:"REJECTED"}}),
     this.db.client.count({where:{organizationId:a.organizationId,
       sourceLead:{...where,status:{in:["APPROVED","EXPIRED"]}}}}),
     this.db.lead.count({where:{...where,status:"CALL_NOT_PICKING"}}),
     this.db.lead.count({where:{...where,status:"CALL_BUSY"}}),
     this.db.lead.count({where:{...where,status:"EXPIRED"}}),
     this.db.lead.count({where:{...where,status:"DORMANT"}}),
     this.db.lead.count({where:{...where,status:"AWAITING_REPLY"}}),
   ]);
   return {total,pending,yetToCall,meetingProcess,decisionPending,agreementPending,followUp,approved,rejected,converted,callNotPicking,callBusy,expired,dormant,awaitingReply,
     conversionRatePercent:total?Math.round(converted/total*10000)/100:0};
 }
 async delete(a:Principal,id:string,version:number){
   await this.bulkDelete(a,{leads:[{id,version}]});
   return {id,deleted:true};
 }
 async bulkDelete(a:Principal,input:LeadBulkDeleteInput){
   deny(a,"leads.read");
   if(!a.roles.some(role=>role==="FOUNDER"||role==="ADMIN"||role==="SUPER_ADMIN"))throw forbidden();
   const expected=new Map(input.leads.map(lead=>[lead.id,lead.version]));
   if(!expected.size||expected.size>100||expected.size!==input.leads.length)throw invalid("Select 1–100 unique leads");
   const ids=[...expected.keys()].sort();
   return this.db.$transaction(async tx=>{
     const existing=await tx.lead.findMany({where:{id:{in:ids},organizationId:a.organizationId,deletedAt:null},
       select:{id:true,normalizedPhone:true}});
     if(existing.length!==ids.length)throw missing();
     // Consistent lock ordering prevents two bulk requests deadlocking. Match
     // manual creation and ingestion's tenant+phone locks before locking rows.
     const phones=[...new Set(existing.flatMap(row=>row.normalizedPhone?phoneVariants(row.normalizedPhone):[]))].sort();
     for(const phone of phones)await tx.$queryRaw`SELECT 1 AS acquired FROM (SELECT pg_advisory_xact_lock(hashtextextended(${a.organizationId+":"+phone},0))) AS lock_row`;
     const rows=await tx.$queryRaw<{id:string;version:number}[]>`
       SELECT "id","version" FROM "Lead"
       WHERE "id" IN (${Prisma.join(ids.map(id=>Prisma.sql`${id}::uuid`))})
         AND "organizationId"=${a.organizationId}::uuid AND "deletedAt" IS NULL
       ORDER BY "id" FOR UPDATE
     `;
     if(rows.length!==ids.length)throw missing();
     if(rows.some(row=>row.version!==expected.get(row.id)))throw clash();
     // Validate the whole selection before any deletion. Clients survive.
     await tx.client.updateMany({where:{organizationId:a.organizationId,sourceLeadId:{in:ids}},data:{sourceLeadId:null}});
     await tx.leadDuplicateCandidate.deleteMany({where:{organizationId:a.organizationId,
       OR:[{leadId:{in:ids}},{candidateId:{in:ids}}]}});
     await tx.leadActivity.deleteMany({where:{leadId:{in:ids},lead:{organizationId:a.organizationId}}});
     const deleted=await tx.lead.deleteMany({where:{id:{in:ids},organizationId:a.organizationId}});
     if(deleted.count!==ids.length)throw clash();
     await tx.auditLog.createMany({data:ids.map(id=>({organizationId:a.organizationId,actorId:a.userId,
       action:"leads.deleted",entityType:"Lead",entityId:id,afterRedacted:{hardDeleted:true,batchSize:ids.length}}))});
     return {deletedCount:deleted.count,ids};
   },{maxWait:5_000,timeout:30_000});
 }
 async assignees(a:Principal){
   deny(a,"leads.assign");
   return this.db.user.findMany({where:{organizationId:a.organizationId,status:"ACTIVE"},
     select:{id:true,displayName:true,loginId:true,status:true},orderBy:{displayName:"asc"},take:500});
 }
 async create(a:Principal,input:LeadCreateInput){
   deny(a,"leads.create");
   const normalized=phone(input.phone)!;
   const existing=await this.db.lead.findFirst({where:{organizationId:a.organizationId,normalizedPhone:normalized}});
   if(existing)throw new AuthError(409,"LEAD_ALREADY_EXISTS","This phone number already belongs to a lead");
   return this.db.$transaction(tx=>this.addIn(tx,a,input));
 }
 // Legacy explicit-source import helper; webhook delivery now uses classified intake.
 async ingestWhatsApp(organizationId:string,createdById:string,rawPhone:string,source:NonNullable<LeadCreateInput["source"]>){
   const normalized=phone(rawPhone);
   if(!normalized)throw invalid("WhatsApp sender phone is required");
   const user=await this.db.user.findFirst({where:{id:createdById,organizationId,status:"ACTIVE"},select:{id:true}});
   if(!user)throw new AuthError(503,"WHATSAPP_CONFIG_INVALID","WhatsApp integration actor is not configured");
   const actor:Principal={userId:createdById,organizationId,sessionId:"whatsapp",
     roles:["FOUNDER"],permissions:new Set(["leads.create"])};
   return this.db.$transaction(async tx=>{
     // One sender can trigger concurrent Meta deliveries; serialize by tenant and phone.
     await this.lockWhatsApp(tx,organizationId,normalized);
     const previous=await tx.lead.findFirst({where:{organizationId,normalizedPhone:{in:phoneVariants(normalized)}}});
     if(previous)return {id:previous.id,created:false};
     let client=await tx.client.findFirst({where:{organizationId,OR:[
       {phone:"+"+normalized},{phone:normalized},
     ]},select:{id:true}});
     // Converted clients may retain formatted numbers such as "+91 98765 43210".
     // Deduplicate against them before creating a new lead.
     if(!client){
       const matches=await tx.$queryRaw<{id:string}[]>`
         SELECT "id" FROM "Client"
         WHERE "organizationId"=${organizationId}::uuid
           AND REGEXP_REPLACE(COALESCE("phone",''),'[^0-9]','','g')=${normalized}
         LIMIT 1
       `;
       client=matches[0]??null;
     }
     if(client)return {id:client.id,created:false};
     const lead=await this.addIn(tx,actor,{phone:"+"+normalized,source});
     return {id:lead.id,created:true};
   });
 }

 // Intake is deliberately independent of CRM lead counts. A signed provider
 // event records evidence; only a reviewed or explicit high-confidence enquiry is promoted.
 private async findKnownWhatsApp(tx:Tx,organizationId:string,normalized:string){
   const variants=phoneVariants(normalized);
   const existing=await tx.lead.findFirst({where:{organizationId,normalizedPhone:{in:variants}},select:{id:true}});
   if(existing)return {leadId:existing.id,known:true};
   const clients=await tx.$queryRaw<{id:string}[]>`
       SELECT "id" FROM "Client" WHERE "organizationId"=${organizationId}::uuid
         AND (REGEXP_REPLACE(COALESCE("phone",''),'[^0-9]','','g') IN (${Prisma.join(variants)})
         OR EXISTS (SELECT 1 FROM "ClientContact" cc WHERE cc."clientId"="Client"."id" AND REGEXP_REPLACE(COALESCE(cc."phone",''),'[^0-9]','','g') IN (${Prisma.join(variants)}))) LIMIT 1`;
   return {leadId:null,known:clients.length>0};
 }
 private async lockWhatsApp(tx:Tx,organizationId:string,normalized:string){
   for(const variant of phoneVariants(normalized))await tx.$queryRaw`SELECT 1 AS acquired FROM (SELECT pg_advisory_xact_lock(hashtextextended(${organizationId+":"+variant},0))) AS lock_row`;
 }
 private intakeLeadSource(source:string,evidence:string|null):NonNullable<LeadCreateInput["source"]>{
   return source==="META_VERIFIED"||source==="META_PROBABLE"?"META_LEADS":source==="GOOGLE_PROBABLE"?"GOOGLE_ADS":source==="OTHER_UNKNOWN"&&evidence==="Outbound WhatsApp message (source unknown)"?"COLD_MESSAGE":"WHATSAPP_OTHER";
 }
 private async acceptIntake(tx:Tx,actor:Principal,row:{id:string;normalizedPhone:string;source:string;adId:string|null;evidence:string|null;firstSeenAt:Date;lastSeenAt:Date},source?:NonNullable<LeadCreateInput["source"]>){
   const known=await this.findKnownWhatsApp(tx,actor.organizationId,row.normalizedPhone);
   if(known.known)return tx.whatsAppIntake.update({where:{id:row.id},data:{resolution:"EXISTING",leadId:known.leadId,version:{increment:1}}});
   const selectedSource=source??this.intakeLeadSource(row.source,row.evidence);
   // An inbound reply recorded before review means the prospect is no longer waiting for its first reply.
   const initialStatus=selectedSource==="COLD_MESSAGE"&&row.evidence==="Outbound WhatsApp message (source unknown)"&&row.lastSeenAt>row.firstSeenAt?"PENDING":undefined;
   const lead=await this.addIn(tx,actor,{phone:"+"+row.normalizedPhone,source:selectedSource},undefined,initialStatus);
   await tx.leadActivity.create({data:{leadId:lead.id,actorId:actor.userId,kind:"DETAILS_UPDATED",metadata:{whatsappIntakeId:row.id,sourceEvidence:row.source,providerAdId:row.adId,evidence:row.evidence}}});
   return tx.whatsAppIntake.update({where:{id:row.id},data:{resolution:"ACCEPTED",leadId:lead.id,version:{increment:1}}});
 }
 async ingestClassifiedWhatsApp(organizationId:string,createdById:string,signal:WhatsAppSignal){
   if(signal.text&&isTestMessage(signal.text))return {received:true,processed:false};
   const normalized=canonicalPhone(signal.phone);
   if(!/^\d{7,15}$/.test(normalized))return {received:true,processed:false};
   const actorUser=await this.db.user.findFirst({where:{id:createdById,organizationId,status:"ACTIVE"},select:{id:true}});
   if(!actorUser)throw new AuthError(503,"WHATSAPP_CONFIG_INVALID","WhatsApp integration actor is not configured");
   const actor:Principal={userId:createdById,organizationId,sessionId:"whatsapp-intake",roles:["FOUNDER"],permissions:new Set(["leads.create"])};
   const hash=signalKey(signal.eventId);
   if(await this.db.whatsAppIntakeReceipt.findUnique({where:{organizationId_eventHash:{organizationId,eventHash:hash}}}))return {received:true,processed:false};
   const initial=signal.outbound?classifySignal({ ...signal,text:undefined,verifiedMeta:false }):triageEnabled()?classifySignal(signal):await classifyAmbiguous(signal);
   const track=!signal.outbound&&triageEnabled()&&signal.triageEligible&&!!signal.text;
   const tracking=track?{triageTextHash:triageTextHash(signal.text!,process.env.VGRAPLE_TRIAGE_SECRET!),triageEventHash:hash}:{};
   return this.db.$transaction(async tx=>{
     await this.lockWhatsApp(tx,organizationId,normalized);
     const receipt=await tx.whatsAppIntakeReceipt.createMany({data:[{organizationId,eventHash:hash}],skipDuplicates:true});
     if(!receipt.count)return {received:true,processed:false};
     const known=await this.findKnownWhatsApp(tx,organizationId,normalized);
     const stored=await tx.whatsAppIntake.findUnique({where:{organizationId_normalizedPhone:{organizationId,normalizedPhone:normalized}}});
     // A team-initiated contact with no existing CRM or intake row enters manual
     // review. Outbound echoes from automation or an existing conversation must
     // not replace inbound evidence, reopen dismissed rows, or trigger AI.
     if(signal.outbound){
       if(!stored&&!known.known)await tx.whatsAppIntake.create({data:{
         organizationId,normalizedPhone:normalized,source:"OTHER_UNKNOWN",intent:"REVIEW",
         resolution:"PENDING",method:"RULE",reason:"Business-initiated WhatsApp conversation; confirm lead manually",
         preview:"",evidence:"Outbound WhatsApp message (source unknown)",triageState:"HANDOFF",leadId:null,
         firstSeenAt:signal.occurredAt,lastSeenAt:signal.occurredAt
       }});
       return {received:true,processed:true};
     }
     // Dismissal is permanent for the same contact, including later ad events.
     // Preserve the audit record without displaying or promoting it again.
     if(stored?.resolution==="DISMISSED"||stored?.resolution==="EXISTING")return {received:true,processed:true};
     if(stored?.resolution==="ACCEPTED"){
       if(track&&stored.triageState==="AWAIT_SOURCE"&&signal.occurredAt>=stored.lastSeenAt&&!signal.verifiedMeta){
         await tx.whatsAppIntake.update({where:{id:stored.id},data:{...tracking,preview:initial.preview,lastSeenAt:signal.occurredAt,version:{increment:1}}});
       }
       // A later signed referral can strengthen attribution on an already
       // imported starter match; do not create another lead or change CRM fields.
       if((stored.source==="META_PROBABLE"||(stored.source==="OTHER_UNKNOWN"&&!!stored.triageHandledHash&&["AWAIT_SOURCE","DONE"].includes(stored.triageState)))&&initial.source==="META_VERIFIED"&&signal.adId){
         const evidence=signal.evidence??"Verified Meta referral";
         if(stored.source==="OTHER_UNKNOWN"&&stored.leadId){
           const changed=await tx.lead.updateMany({where:{id:stored.leadId,organizationId,source:"WHATSAPP_OTHER",deletedAt:null},data:{source:"META_LEADS",version:{increment:1}}});
           if(changed.count)await tx.leadActivity.create({data:{leadId:stored.leadId,actorId:createdById,kind:"DETAILS_UPDATED",metadata:{whatsappIntakeId:stored.id,sourceEvidence:"META_VERIFIED",providerAdId:signal.adId,evidence}}});
         }
         await tx.whatsAppIntake.update({where:{id:stored.id},data:{source:"META_VERIFIED",adId:signal.adId,campaignId:signal.campaignId??stored.campaignId,evidence,triageState:"DONE",lastSeenAt:stored.lastSeenAt>signal.occurredAt?stored.lastSeenAt:signal.occurredAt,version:{increment:1}}});
       }
       return {received:true,processed:true};
     }
     // A delayed ordinary-message delivery must not replace newer text
     // already bound to a triage fingerprint. Signed ad evidence can still win.
     if(track&&stored&&signal.occurredAt<stored.lastSeenAt&&initial.source==="OTHER_UNKNOWN")return {received:true,processed:true};
     const previous=stored;
     let source:IntakeSource=previous?.source as IntakeSource??initial.source;
     if(source==="OTHER_UNKNOWN"&&initial.source!=="OTHER_UNKNOWN")source=initial.source;
     // Actual referral beats an inferred starter; it never alters an already accepted CRM record.
     if(initial.source==="META_VERIFIED")source="META_VERIFIED";
     const lastPreview=initial.preview||previous?.preview||"";
     let classified:Classification=initial;
     if(!signal.text&&previous?.preview){classified=classifySignal({...signal,text:previous.preview,verifiedMeta:source==="META_VERIFIED"});
       if(classified.intent==="REVIEW"&&previous.intent!=="REVIEW")classified={...classified,intent:previous.intent as Classification["intent"],reason:previous.reason,method:previous.method as Classification["method"]};
     }else if(source==="META_VERIFIED"&&signal.text&&initial.intent==="REVIEW")classified=classifySignal({...signal,verifiedMeta:true});
     // A later "hello" or metadata-only ping must not erase known sales intent;
     // an explicit opt-out can still supersede a pending enquiry.
     if(previous&&classified.intent==="REVIEW"&&previous.intent!=="REVIEW")classified={...classified,intent:previous.intent as Classification["intent"],reason:previous.reason,method:previous.method as Classification["method"]};
     const evidence=signal.verifiedMeta?signal.evidence??"Verified Meta referral":previous?.evidence??(source==="GOOGLE_PROBABLE"?"Exact Google Ads starter":source==="META_PROBABLE"?"Exact Meta Ads starter":null);
     const data={source,intent:classified.intent,reason:classified.reason,method:classified.method,preview:lastPreview,
       adId:signal.adId??previous?.adId??null,campaignId:signal.campaignId??previous?.campaignId??null,evidence,
       resolution:known.known?"EXISTING":"PENDING",leadId:known.leadId,lastSeenAt:previous&&previous.lastSeenAt>signal.occurredAt?previous.lastSeenAt:signal.occurredAt};
     const trackData=source==="OTHER_UNKNOWN"&&!known.known&&(!stored||signal.occurredAt>=stored.lastSeenAt)?tracking:{};
     const row=stored?await tx.whatsAppIntake.update({where:{id:stored.id},data:{...data,...trackData,version:{increment:1}}}):await tx.whatsAppIntake.create({data:{organizationId,normalizedPhone:normalized,firstSeenAt:signal.occurredAt,...data,...trackData}});
     if(metaAutoEligible(row))await this.acceptIntake(tx,actor,row);
     else if(track&&row.resolution==="PENDING"&&source==="OTHER_UNKNOWN"&&explicitIntent(signal.text!)==="NON_LEAD"){
       await tx.whatsAppIntake.update({where:{id:row.id},data:{resolution:"DISMISSED",intent:"NON_LEAD",reason:"Clear non-lead detected from inbound message",method:"RULE",triageState:"DONE",version:{increment:1}}});
       await tx.auditLog.create({data:{organizationId,actorId:createdById,action:"whatsapp.intake.auto_dismissed",entityType:"WhatsAppIntake",entityId:row.id,afterRedacted:{method:"RULE"}}});
     }
     return {received:true,processed:true};
   });
 }
 // Accept only a recent, already signed VGraple event for this contact and
 // message. The flow callback is a decision interface, never a messaging API.
 async triageFlowDecision(organizationId:string,createdById:string,phone:string,text:string,secret:string):Promise<TriageReply>{
   const normalized=canonicalPhone(phone);
   if(!/^\d{7,15}$/.test(normalized)||isTestMessage(text)||!triageEnabled())return "SILENT";
   const fingerprint=triageTextHash(text,secret);
   const where={organizationId_normalizedPhone:{organizationId,normalizedPhone:normalized}};
   let row=await this.db.whatsAppIntake.findUnique({where});
   for(let i=0;i<5&&(!row||row.triageTextHash!==fingerprint)&&(!row||row.resolution==="PENDING"||row.triageState==="AWAIT_SOURCE");i++){
     await new Promise(resolve=>setTimeout(resolve,350));row=await this.db.whatsAppIntake.findUnique({where});
   }
   if(!row||row.triageTextHash!==fingerprint||!row.triageEventHash||row.triageEventHash===row.triageHandledHash||Math.abs(Date.now()-row.lastSeenAt.getTime())>5*60_000)return "SILENT";
   const pending=row.resolution==="PENDING"&&row.source==="OTHER_UNKNOWN";
   const awaitingSource=row.resolution==="ACCEPTED"&&row.triageState==="AWAIT_SOURCE"&&row.source==="OTHER_UNKNOWN"&&!!row.leadId;
   if((!pending&&!awaitingSource)||["DONE","HANDOFF"].includes(row.triageState))return "SILENT";
   if(pending&&(await this.findKnownWhatsApp(this.db,organizationId,normalized)).known)return "SILENT";
   const user=await this.db.user.findFirst({where:{id:createdById,organizationId,status:"ACTIVE"},select:{id:true}});
   if(!user)return "SILENT";
   // Only the signed inbound preview is used for model inference. Hash matching
   // binds the fresh flow callback to that inbound; no raw file/phone/history sent.
   const decision=await decideTriage(row.preview,row.triageState,row.triageLanguage==="HI"?"HI":"EN");
   const expected=row.triageEventHash;
   const actor:Principal={userId:createdById,organizationId,sessionId:"whatsapp-ai-triage",roles:["FOUNDER"],permissions:new Set(["leads.create"])};
   return this.db.$transaction<TriageReply>(async tx=>{
     await this.lockWhatsApp(tx,organizationId,normalized);
     const current=await tx.whatsAppIntake.findUnique({where});
     if(!current||current.triageEventHash!==expected||current.triageHandledHash===expected||current.triageTextHash!==fingerprint||["DISMISSED","EXISTING"].includes(current.resolution))return "SILENT";
     const mark={triageHandledHash:expected,triageLanguage:decision.language,version:{increment:1}};
     const priorOrigin=(["META_AD","GOOGLE_AD","REFERRAL","WEBSITE","ORGANIC"] as const).find(o=>current.evidence===sourceEvidence(o));
     const origin=decision.origin!=="UNKNOWN"?decision.origin:priorOrigin??"UNKNOWN";
     const ev=sourceEvidence(origin);
     const crmSource=(o:Origin):NonNullable<LeadCreateInput["source"]>=>o==="META_AD"?"META_LEADS":o==="GOOGLE_AD"?"GOOGLE_ADS":o==="REFERRAL"?"REFERRAL":"WHATSAPP_OTHER";
     const intakeSource=(o:Origin):IntakeSource=>o==="META_AD"?"META_PROBABLE":o==="GOOGLE_AD"?"GOOGLE_PROBABLE":"OTHER_UNKNOWN";
     if(awaitingSource){
       if(current.resolution!=="ACCEPTED"||current.triageState!=="AWAIT_SOURCE"||current.source!=="OTHER_UNKNOWN"||!current.leadId)return "SILENT";
       // Update attribution only on the bot-created 'Other WhatsApp' lead;
       // never overwrite a source edited by a team member.
       if(ev&&decision.intent!=="NON_LEAD"){
         const changed=await tx.lead.updateMany({where:{id:current.leadId,organizationId,source:"WHATSAPP_OTHER",deletedAt:null},data:{source:crmSource(origin),version:{increment:1}}});
         if(changed.count)await tx.leadActivity.create({data:{leadId:current.leadId,actorId:createdById,kind:"DETAILS_UPDATED",metadata:{whatsappIntakeId:current.id,sourceEvidence:ev}}});
         await tx.whatsAppIntake.update({where:{id:current.id},data:{...mark,triageState:"DONE",source:intakeSource(origin),evidence:ev}});
       }else await tx.whatsAppIntake.update({where:{id:current.id},data:{...mark,triageState:"DONE"}});
       return "SILENT";
     }
     if(current.resolution!=="PENDING"||current.source!=="OTHER_UNKNOWN")return "SILENT";
     const known=await this.findKnownWhatsApp(tx,organizationId,normalized);
     if(known.known){
       await tx.whatsAppIntake.update({where:{id:current.id},data:{...mark,resolution:"EXISTING",leadId:known.leadId,triageState:"DONE"}});return "SILENT";
     }
     if(decision.intent==="NON_LEAD"){
       await tx.whatsAppIntake.update({where:{id:current.id},data:{...mark,resolution:"DISMISSED",intent:"NON_LEAD",method:decision.method,reason:"Clear non-lead identified by triage",triageState:"DONE"}});
       await tx.auditLog.create({data:{organizationId,actorId:createdById,action:"whatsapp.intake.auto_dismissed",entityType:"WhatsAppIntake",entityId:current.id,afterRedacted:{method:decision.method}}});return "SILENT";
     }
     if(decision.intent==="ENQUIRY"){
       // Save immediately; do not lose a genuine lead if the customer doesn't
       // answer the optional acquisition-source question.
       const prepared=await tx.whatsAppIntake.update({where:{id:current.id},data:{...mark,intent:"ENQUIRY",method:decision.method,reason:"Clear business enquiry identified by triage",source:intakeSource(origin),evidence:ev,triageState:ev||!decision.safeToAsk?"DONE":"AWAIT_SOURCE"}});
       const accepted=await this.acceptIntake(tx,actor,prepared,crmSource(origin));
       return accepted.resolution==="ACCEPTED"&&prepared.triageState==="AWAIT_SOURCE"?`ASK_SOURCE_${decision.language}`:"SILENT";
     }
     const reply=decision.safeToAsk?nextQuestion(current.triageTurns,decision.language):"HANDOFF";
     await tx.whatsAppIntake.update({where:{id:current.id},data:{...mark,intent:"REVIEW",triageTurns:current.triageTurns+(reply==="HANDOFF"?0:1),triageState:reply==="HANDOFF"?"HANDOFF":current.triageTurns===0?"AWAIT_INTENT":"AWAIT_DETAIL",...(ev?{evidence:ev}:{}),reason:reply==="HANDOFF"?"Needs team review after clarification":"Awaiting reply to clarification"}});
     return reply;
   });
 }

 // Reconcile already-received referrals and contacts added manually to CRM.
 // Re-check under the same phone lock and transaction as incoming events/review.
 async reconcileWhatsAppIntake(organizationId:string,createdById:string){
   const user=await this.db.user.findFirst({where:{id:createdById,organizationId,status:"ACTIVE"},select:{id:true}});
   if(!user)return;
   const actor:Principal={userId:createdById,organizationId,sessionId:"whatsapp-reconcile",roles:["FOUNDER"],permissions:new Set(["leads.create"])};
   let cursor:string|undefined;
   do{
     const rows=await this.db.whatsAppIntake.findMany({where:{organizationId,resolution:"PENDING"},orderBy:{id:"asc"},take:100,...(cursor?{cursor:{id:cursor},skip:1}:{}),select:{id:true,normalizedPhone:true}});
     for(const candidate of rows){
       await this.db.$transaction(async tx=>{
         await this.lockWhatsApp(tx,organizationId,candidate.normalizedPhone);
         const row=await tx.whatsAppIntake.findFirst({where:{id:candidate.id,organizationId,resolution:"PENDING"}});
         if(!row)return;
         const known=await this.findKnownWhatsApp(tx,organizationId,row.normalizedPhone);
         if(known.known)await tx.whatsAppIntake.update({where:{id:row.id},data:{resolution:"EXISTING",leadId:known.leadId,version:{increment:1}}});
         else if(metaAutoEligible(row))await this.acceptIntake(tx,actor,row);
       });
     }
     cursor=rows.length===100?rows[rows.length-1].id:undefined;
   }while(cursor);
 }
 async whatsappIntake(a:Principal,query:{source?:string;resolution?:string;intent?:string;limit:number;offset:number}){
   deny(a,"leads.read");
   const org={organizationId:a.organizationId};
   // Always hide dismissed/existing contacts, even for an explicit legacy
   // resolution filter. A manual CRM creation must also immediately remove its
   // matching pending intake while periodic reconciliation catches up.
   const knownPending=await this.db.$queryRaw<{id:string}[]>`
     SELECT i."id" FROM "WhatsAppIntake" i
     CROSS JOIN LATERAL (SELECT ARRAY[i."normalizedPhone",CASE WHEN i."normalizedPhone"~'^91[6-9][0-9]{9}$' THEN substr(i."normalizedPhone",3) ELSE i."normalizedPhone" END] AS phones) v
     WHERE i."organizationId"=${a.organizationId}::uuid AND i."resolution"='PENDING' AND (
       EXISTS(SELECT 1 FROM "Lead" l WHERE l."organizationId"=i."organizationId" AND l."normalizedPhone"=ANY(v.phones))
       OR EXISTS(SELECT 1 FROM "Client" c WHERE c."organizationId"=i."organizationId" AND (
         regexp_replace(coalesce(c."phone",''),'[^0-9]','','g')=ANY(v.phones)
         OR EXISTS(SELECT 1 FROM "ClientContact" cc WHERE cc."clientId"=c.id AND regexp_replace(coalesce(cc."phone",''),'[^0-9]','','g')=ANY(v.phones))))
     )`;
   const visible:Prisma.WhatsAppIntakeWhereInput={...org,resolution:{in:["PENDING","ACCEPTED"]},id:{notIn:knownPending.map(r=>r.id)}};
   const where:Prisma.WhatsAppIntakeWhereInput={...visible,AND:[...(query.source?[{source:query.source}]:[]),...(query.resolution?[{resolution:query.resolution}]:[]),...(query.intent?[{intent:query.intent}]:[])]};
   const [items,total,counts]=await Promise.all([this.db.whatsAppIntake.findMany({where,orderBy:[{lastSeenAt:"desc"},{id:"desc"}],skip:query.offset,take:query.limit}),this.db.whatsAppIntake.count({where}),this.db.whatsAppIntake.groupBy({by:["source","resolution","intent"],where:visible,_count:{_all:true}})]);
   return {items:items.map(row=>({
     id:row.id,normalizedPhone:row.normalizedPhone,source:row.source,intent:row.intent,resolution:row.resolution,method:row.method,reason:row.reason,preview:row.preview,adId:row.adId,campaignId:row.campaignId,evidence:row.evidence,leadId:row.leadId,firstSeenAt:row.firstSeenAt,lastSeenAt:row.lastSeenAt,version:row.version,triageState:row.triageState,triageTurns:row.triageTurns
   })),total,counts,automatic:true,aiTriage:triageEnabled()};
 }
 async reviewWhatsAppIntake(a:Principal,input:{id:string;version:number;action:"accept"|"dismiss";source?:NonNullable<LeadCreateInput["source"]>}){
   deny(a,"leads.create");
   return this.db.$transaction(async tx=>{
     const before=await tx.whatsAppIntake.findFirst({where:{id:input.id,organizationId:a.organizationId}});
     if(!before)throw missing();
     await this.lockWhatsApp(tx,a.organizationId,before.normalizedPhone);
     const current=await tx.whatsAppIntake.findFirst({where:{id:input.id,organizationId:a.organizationId}});
     if(!current||current.version!==input.version||current.resolution!=="PENDING")throw clash();
     if(input.action==="dismiss"){
       await tx.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,action:"whatsapp.intake.dismissed",entityType:"WhatsAppIntake",entityId:current.id,afterRedacted:{intent:current.intent}}});
       return tx.whatsAppIntake.update({where:{id:current.id},data:{resolution:"DISMISSED",version:{increment:1}}});
     }
     return this.acceptIntake(tx,a,current,input.source);
   });
 }

 async list(a:Principal,input:LeadListQuery){
   deny(a,"leads.read");
   const where:Prisma.LeadWhereInput={
     organizationId:a.organizationId,deletedAt:null,
     ...(input.cycle?{createdAt:leadCycleTimestampRange(input.cycle)}:{}),
     ...(input.stage?{status:input.stage}:{}),
     ...(input.temperature?{temperature:input.temperature}:{}),
     ...(input.source?{source:input.source}:{}),
     ...(input.assignedToId?{assignedToId:input.assignedToId}:{}),
     ...(input.q?{OR:[{businessName:{contains:input.q,mode:"insensitive"}},
       {contactName:{contains:input.q,mode:"insensitive"}},
       {location:{contains:input.q,mode:"insensitive"}},
       {businessType:{contains:input.q,mode:"insensitive"}},{businessSubtype:{contains:input.q,mode:"insensitive"}},
       {phone:{contains:input.q}}]}:{}),
   };
   const [total,rows]=await Promise.all([
     this.db.lead.count({where}),
     this.db.lead.findMany({where,take:input.limit+1,
     ...(input.cursor?{cursor:{id:input.cursor},skip:1}:{}),
     orderBy:[{[input.sort??"createdAt"]:input.direction??"desc"} as Prisma.LeadOrderByWithRelationInput,{id:input.direction??"desc"}],
     select:{id:true,businessName:true,contactName:true,phone:true,businessType:true,businessSubtype:true,location:true,
       websiteUrl:true,instagramUrl:true,googleMapsUrl:true,source:true,status:true,temperature:true,stageNote:true,assignedToId:true,createdById:true,
       nextFollowUpAt:true,meetingAt:true,version:true,createdAt:true,updatedAt:true,
       assignee:{select:{displayName:true}},_count:{select:{duplicateMatches:true,duplicateCandidates:true}}}}),
   ]);
   const hasMore=rows.length>input.limit;
   const page=rows.slice(0,input.limit);
   return {items:page,total,nextCursor:hasMore?page.at(-1)?.id??null:null};
 }
 // Exactly today's meeting calendar in agency-local time. Unscheduled
 // historical meetings and leads moved out of Meeting Process do not appear.
 async meetingsOn(a:Principal,on:string){
   deny(a,"leads.read");
   const start=new Date(Date.parse(on+"T00:00:00.000Z")-indiaOffset);
   const end=new Date(start.getTime()+86_400_000);
   const where:Prisma.LeadWhereInput={organizationId:a.organizationId,deletedAt:null,
     status:"MEETING_PROCESS",meetingAt:{gte:start,lt:end}};
   const [total,items]=await Promise.all([
     this.db.lead.count({where}),
     this.db.lead.findMany({where,orderBy:[{meetingAt:"asc"},{id:"asc"}],take:100,
       select:{id:true,businessName:true,contactName:true,phone:true,stageNote:true,
         meetingAt:true,assignedToId:true,assignee:{select:{displayName:true}}}}),
   ]);
   return {date:on,total,items,hasMore:total>items.length};
 }
 // Full scheduled-meeting register for the sidebar. Sorted by meeting date and
 // time (IST), independent of lead creation time; read permission and tenant scoped.
 async scheduledMeetings(a:Principal,input:MeetingListQuery){
   deny(a,"leads.read");
   const now=new Date(),today=agencyToday(now),tomorrow=new Date(new Date(today+"T00:00:00+05:30").getTime()+86400000);
   const base:Prisma.LeadWhereInput={organizationId:a.organizationId,deletedAt:null,status:"MEETING_PROCESS",meetingAt:{not:null},
     ...(input.temperature?{temperature:input.temperature}:{}),...(input.type?{meetingType:input.type}:{}),
     ...(input.q?{OR:[{businessName:{contains:input.q,mode:"insensitive"}},{contactName:{contains:input.q,mode:"insensitive"}},{location:{contains:input.q,mode:"insensitive"}},{phone:{contains:input.q}}]}:{})};
   const range:Prisma.LeadWhereInput={meetingAt:{...(input.from?{gte:new Date(input.from+"T00:00:00+05:30")}:{}),...(input.to?{lt:new Date(new Date(input.to+"T00:00:00+05:30").getTime()+86400000)}:{})}};
   const scoped:Prisma.LeadWhereInput={AND:[base,range]};
   // Mutually exclusive buckets: today's elapsed appointments need an outcome.
   const overdue:Prisma.LeadWhereInput={meetingAt:{lt:now}},due:Prisma.LeadWhereInput={meetingAt:{gte:now,lt:tomorrow}},upcoming:Prisma.LeadWhereInput={meetingAt:{gte:tomorrow}};
   const bucket=input.view==="overdue"?overdue:input.view==="today"?due:input.view==="upcoming"?upcoming:{};
   const where:Prisma.LeadWhereInput={AND:[scoped,bucket]};
   const monthStart=input.month?new Date(input.month+"-01T00:00:00+05:30"):null;
   const nextMonth=input.month?new Date(Date.UTC(Number(input.month.slice(0,4)),Number(input.month.slice(5,7)),1)).toISOString().slice(0,10):null;
   const monthEnd=nextMonth?new Date(nextMonth+"T00:00:00+05:30"):null;
   const [total,all,late,day,future,rows,days]=await Promise.all([
     this.db.lead.count({where}),this.db.lead.count({where:scoped}),this.db.lead.count({where:{AND:[scoped,overdue]}}),
     this.db.lead.count({where:{AND:[scoped,due]}}),this.db.lead.count({where:{AND:[scoped,upcoming]}}),
     this.db.lead.findMany({where,take:input.limit+1,...(input.cursor?{cursor:{id:input.cursor},skip:1}:{}),
       orderBy:[{meetingAt:"asc"},{id:"asc"}],select:{id:true,meetingAt:true,businessName:true,contactName:true,phone:true,location:true,googleMapsUrl:true,stageNote:true,temperature:true,version:true,assignedToId:true,createdById:true,meetingType:true,meetingJoinUrl:true,meetingDurationMinutes:true}}),
     monthStart&&monthEnd?this.db.lead.groupBy({by:["meetingAt"],where:{AND:[base,{meetingAt:{gte:monthStart,lt:monthEnd}}]},_count:{_all:true}}):Promise.resolve([]),
   ]);
   const calendar:Record<string,number>={};
   for(const row of days){if(row.meetingAt){const key=agencyToday(row.meetingAt);calendar[key]=(calendar[key]??0)+row._count._all;}}
   const items=rows.slice(0,input.limit).map(row=>({...row,canEdit:this.canEdit(a,row)}));
   return {items,total,today,now:now.toISOString(),summary:{all,overdue:late,today:day,upcoming:future},calendar,nextCursor:rows.length>input.limit?items.at(-1)?.id??null:null};
 }
 // History is stored in the existing immutable activity trail, in the same
 // transaction as the versioned lead change. No invented historical outcomes.
 async meetingHistory(a:Principal,input:MeetingListQuery,completedOnly=false){
   deny(a,"leads.read");
   const where:Prisma.LeadActivityWhereInput={metadata:{path:["meetingEvent"],equals:"recorded"},
     // Include older direct CRM transitions to post-meeting decision stages.
     // They predate explicit outcome selection; do not include ambiguous follow-ups,
     // arbitrary stage changes, reschedules, no-shows or dormant closures.
     ...(completedOnly?{OR:[
       ...["DECISION_PENDING","AGREEMENT_PENDING","FOLLOW_UP","APPROVED","REJECTED"].map(outcome=>({metadata:{path:["meetingOutcome"],equals:outcome}})),
       {AND:[{metadata:{path:["meetingOutcome"],equals:"STAGE_CHANGED"}},{OR:["DECISION_PENDING","AGREEMENT_PENDING","APPROVED","REJECTED"].map(status=>({metadata:{path:["toStatus"],equals:status}}))}]}
     ]}:{}),
     lead:{organizationId:a.organizationId,deletedAt:null,...(input.q?{OR:[{businessName:{contains:input.q,mode:"insensitive"}},{contactName:{contains:input.q,mode:"insensitive"}},{location:{contains:input.q,mode:"insensitive"}},{phone:{contains:input.q}}]}:{})},
     ...(input.from||input.to?{createdAt:{...(input.from?{gte:new Date(input.from+"T00:00:00+05:30")}:{}),...(input.to?{lt:new Date(new Date(input.to+"T00:00:00+05:30").getTime()+86400000)}:{})}}:{})};
   const [total,rows]=await Promise.all([this.db.leadActivity.count({where}),this.db.leadActivity.findMany({where,take:input.limit+1,
     ...(input.cursor?{cursor:{id:input.cursor},skip:1}:{}),orderBy:[{createdAt:"desc"},{id:"desc"}],select:{id:true,leadId:true,createdAt:true,note:true,metadata:true,lead:{select:{businessName:true,contactName:true,status:true}}}})]);
   const items=rows.slice(0,input.limit);
   return {items,total,nextCursor:rows.length>input.limit?items.at(-1)?.id??null:null};
 }
 /** The existing immutable activity trail stores each saved discovery revision. */
 private async discoveryRevision(db:Tx|PrismaClient,id:string,scheduledAt:string){
   return db.leadActivity.findFirst({where:{leadId:id,AND:[
     {metadata:{path:["meetingDiscovery"],equals:true}},
     {metadata:{path:["scheduledAt"],equals:scheduledAt}}
   ]},orderBy:[{createdAt:"desc"},{id:"desc"}],select:{id:true,metadata:true,createdAt:true}});
 }
 async meetingDiscovery(a:Principal,id:string,scheduledAt:string){
   const lead=await this.find(a,id);
   const active=lead.status==="MEETING_PROCESS"&&lead.meetingAt?.toISOString()===scheduledAt;
   if(!active){
     const history=await this.db.leadActivity.findFirst({where:{leadId:id,AND:[
       {metadata:{path:["meetingEvent"],equals:"recorded"}},
       {metadata:{path:["scheduledAt"],equals:scheduledAt}}
     ]},select:{id:true}});
     if(!history)throw missing();
   }
   const latest=await this.discoveryRevision(this.db,id,scheduledAt);
   const metadata=latest?.metadata as {data?:unknown}|null|undefined;
   const parsed=meetingDiscoveryDataSchema.safeParse(metadata?.data);
   return {revision:latest?.id??null,updatedAt:latest?.createdAt??null,data:parsed.success?parsed.data:{answers:[],customQuestions:[],notes:""},canEdit:active&&this.canEdit(a,lead)&&!a.roles.some(r=>r==="ADMIN"||r==="SUPER_ADMIN")};
 }
 async saveMeetingDiscovery(a:Principal,id:string,input:MeetingDiscoverySave){
   const lead=await this.find(a,id);
   if(!this.canEdit(a,lead)||a.roles.some(r=>r==="ADMIN"||r==="SUPER_ADMIN"))throw forbidden();
   return this.db.$transaction(async tx=>{
     // Row lock and optimistic revision prevent concurrent overwrites and stale schedule writes.
     const locked=await tx.lead.updateMany({where:{id,organizationId:a.organizationId,deletedAt:null,status:"MEETING_PROCESS",meetingAt:new Date(input.scheduledAt),version:lead.version},data:{version:{increment:1}}});
     if(locked.count!==1)throw clash();
     const latest=await this.discoveryRevision(tx,id,input.scheduledAt);
     if((latest?.id??null)!==input.revision)throw clash();
     const saved=await tx.leadActivity.create({data:{leadId:id,actorId:a.userId,kind:"DETAILS_UPDATED",
       metadata:{meetingDiscovery:true,scheduledAt:input.scheduledAt,data:input.data}}});
     await tx.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,action:"leads.meeting_discovery_saved",entityType:"Lead",entityId:id}});
     return {revision:saved.id,updatedAt:saved.createdAt,data:input.data,canEdit:true};
   });
 }
 async meetingConflicts(a:Principal,input:MeetingConflictQuery){
   const lead=await this.find(a,input.id);if(!this.canEdit(a,lead))throw forbidden();
   const start=meetingInstant(input.on,input.time),end=new Date(start.getTime()+input.duration*60000);
   const rows=await this.db.lead.findMany({where:{organizationId:a.organizationId,deletedAt:null,status:"MEETING_PROCESS",id:{not:input.id},meetingAt:{gt:new Date(start.getTime()-480*60000),lt:end}},select:{meetingAt:true,meetingDurationMinutes:true}});
   return {count:rows.filter(row=>row.meetingAt&&row.meetingAt.getTime()+row.meetingDurationMinutes*60000>start.getTime()).length};
 }
 // All acquisition cycles share one live schedule. UTC calendar-day storage
 // is deliberate: the date represents an Indian civil day, not an instant.
 async scheduledFollowUps(a:Principal,input:FollowUpListQuery){
   deny(a,"leads.read");
   const today=agencyToday(),start=new Date(today+"T00:00:00Z"),tomorrow=new Date(start.getTime()+86400000);
   const base:Prisma.LeadWhereInput={organizationId:a.organizationId,deletedAt:null,status:"FOLLOW_UP",
     nextFollowUpAt:{not:null},...(input.temperature?{temperature:input.temperature}:{}),
     ...(input.q?{OR:[{businessName:{contains:input.q,mode:"insensitive"}},{contactName:{contains:input.q,mode:"insensitive"}},{phone:{contains:input.q}}]}:{})};
   const range:Prisma.LeadWhereInput={nextFollowUpAt:{...(input.from?{gte:new Date(input.from+"T00:00:00Z")}:{}),
     ...(input.to?{lt:new Date(new Date(input.to+"T00:00:00Z").getTime()+86400000)}:{})}};
   const scoped:Prisma.LeadWhereInput={AND:[base,range]};
   const overdue:Prisma.LeadWhereInput={nextFollowUpAt:{lt:start}};
   const due:Prisma.LeadWhereInput={nextFollowUpAt:{gte:start,lt:tomorrow}};
   const upcoming:Prisma.LeadWhereInput={nextFollowUpAt:{gte:tomorrow}};
   const bucket=input.view==="overdue"?overdue:input.view==="today"?due:input.view==="upcoming"?upcoming:{};
   const where:Prisma.LeadWhereInput={AND:[scoped,bucket]};
   const priority:LeadTemperature[]=["HOT","WARM","COLD","UNCLASSIFIED"];
   const anchor=input.cursor?await this.db.lead.findFirst({where:{AND:[where,{id:input.cursor}]},
     select:{id:true,nextFollowUpAt:true,temperature:true}}):null;
   // Four bounded streams avoid relying on enum declaration order or raw SQL.
   // Merge globally by due date, temperature priority, then stable UUID.
   const streams=await Promise.all(priority.map((temperature,i)=>{
     if(input.temperature&&input.temperature!==temperature)return Promise.resolve([]);
     const at=anchor?.nextFollowUpAt;
     const after:Prisma.LeadWhereInput=at&&anchor?{OR:[{nextFollowUpAt:{gt:at}},
       ...(i>priority.indexOf(anchor.temperature)?[{nextFollowUpAt:at}]:i===priority.indexOf(anchor.temperature)?[{nextFollowUpAt:at,id:{gt:anchor.id}}]:[])]}:{};
     return this.db.lead.findMany({where:{AND:[where,{temperature},after]},take:input.limit+1,
       orderBy:[{nextFollowUpAt:"asc"},{id:"asc"}],
       select:{id:true,nextFollowUpAt:true,phone:true,businessName:true,contactName:true,stageNote:true,temperature:true,version:true,assignedToId:true,createdById:true}});
   }));
   const rows=streams.flat().sort((x,y)=>(x.nextFollowUpAt?.getTime()??0)-(y.nextFollowUpAt?.getTime()??0)
     ||priority.indexOf(x.temperature)-priority.indexOf(y.temperature)||(x.id<y.id?-1:x.id>y.id?1:0));
   const monthStart=input.month?new Date(input.month+"-01T00:00:00Z"):null;
   const monthEnd=monthStart?new Date(Date.UTC(monthStart.getUTCFullYear(),monthStart.getUTCMonth()+1,1)):null;
   const [total,all,overdueCount,todayCount,upcomingCount,days]=await Promise.all([
     this.db.lead.count({where}),this.db.lead.count({where:scoped}),
     this.db.lead.count({where:{AND:[scoped,overdue]}}),
     this.db.lead.count({where:{AND:[scoped,due]}}),
     this.db.lead.count({where:{AND:[scoped,upcoming]}}),
     monthStart&&monthEnd?this.db.lead.groupBy({by:["nextFollowUpAt"],where:{AND:[base,{nextFollowUpAt:{gte:monthStart,lt:monthEnd}}]},_count:{_all:true}}):Promise.resolve([]),
   ]);
   const calendar:Record<string,number>={};
   for(const day of days){const key=day.nextFollowUpAt?.toISOString().slice(0,10);if(key)calendar[key]=(calendar[key]??0)+day._count._all;}
   const items=rows.slice(0,input.limit).map(row=>({...row,canEdit:this.canEdit(a,row)}));
   return {items,total,today,summary:{all,overdue:overdueCount,today:todayCount,upcoming:upcomingCount},calendar,
     nextCursor:rows.length>input.limit?items.at(-1)?.id??null:null};
 }
 // Exact scheduled-day query, independent of lead creation or last-update sorting.
 // Dates use the same UTC calendar-day representation as nextFollowUpAt.
 async followUpsOn(a:Principal,on:string){
   deny(a,"leads.read");
   const start=new Date(on+"T00:00:00.000Z");
   const end=new Date(start.getTime()+86400000);
   const where:Prisma.LeadWhereInput={organizationId:a.organizationId,deletedAt:null,
     status:"FOLLOW_UP",nextFollowUpAt:{gte:start,lt:end}};
   const [total,items]=await Promise.all([
     this.db.lead.count({where}),
     this.db.lead.findMany({where,orderBy:[{nextFollowUpAt:"asc"},{id:"asc"}],take:100,
       select:{id:true,businessName:true,contactName:true,phone:true,source:true,status:true,
         stageNote:true,nextFollowUpAt:true,assignedToId:true,assignee:{select:{displayName:true}}}}),
   ]);
   return {date:on,total,items,hasMore:total>items.length};
 }
 async detail(a:Principal,id:string){
   const lead=await this.find(a,id);
   const editable=this.canEdit(a,lead);
   const mayExpire=editable&&a.permissions.has("clients.read")&&a.permissions.has("clients.edit")&&lead.status==="APPROVED";
   const client=mayExpire?await this.db.client.findFirst({where:{organizationId:a.organizationId,sourceLeadId:id},select:{id:true,status:true,agreementEndedOn:true}}):null;
   const basic={...lead,canEdit:editable,canExpire:!!(client?.status==="EXPIRED"&&client.agreementEndedOn),linkedClientId:client?.id??null};
   if(!editable)return {...basic,activities:[],duplicates:[]};
   const [activities,duplicates]=await Promise.all([
     this.db.leadActivity.findMany({where:{leadId:id},
       orderBy:{createdAt:"desc"},take:100,
       include:{actor:{select:{displayName:true}}}}),
     this.db.leadDuplicateCandidate.findMany({where:{organizationId:a.organizationId,
       OR:[{leadId:id},{candidateId:id}]},take:50,
       include:{lead:{select:{id:true,businessName:true,phone:true}},
         candidate:{select:{id:true,businessName:true,phone:true}}}}),
   ]);
   return {...basic,activities,duplicates};
 }
 async update(a:Principal,id:string,input:LeadUpdateInput){
   const current=await this.find(a,id);
   if(!this.canEdit(a,current))throw forbidden();
   const {version,stageNote,followUpOn,meetingOn:meetingOnInput,meetingTime:meetingTimeInput,meetingOutcome,...changes}=input;
   const stageChanged=changes.status!==undefined&&changes.status!==current.status;
   const targetStatus=changes.status??current.status;
   // A follow-up is a calendar-day appointment. Do not accept a status without a date.
   // An existing follow-up can be edited without resending its unchanged date.
   const scheduledOn=followUpOn===undefined?current.nextFollowUpAt?.toISOString().slice(0,10):followUpOn;
   if(targetStatus==="FOLLOW_UP"&&!scheduledOn)throw invalid("Choose a follow-up date before saving Follow Up status");
   if(targetStatus!=="FOLLOW_UP"&&followUpOn)throw invalid("A follow-up date requires Follow Up status");
   const oldMeeting=current.meetingAt?meetingLocal(current.meetingAt):null;
   const meetingOn=meetingOnInput===undefined?oldMeeting?.on:meetingOnInput;
   const meetingTime=meetingTimeInput===undefined?oldMeeting?.time:meetingTimeInput;
   if(targetStatus==="MEETING_PROCESS"&&(!meetingOn||!meetingTime))
     throw invalid("Choose both a meeting date and time before saving Meeting Process status");
   if(targetStatus!=="MEETING_PROCESS"&&(meetingOnInput||meetingTimeInput))
     throw invalid("A meeting schedule requires Meeting Process status");
   if(meetingOutcome){
     if(current.status!=="MEETING_PROCESS"||!current.meetingAt)throw invalid("An outcome requires an existing scheduled meeting");
     const expected=meetingOutcome==="RESCHEDULED"?"MEETING_PROCESS":meetingOutcome==="NO_SHOW"?"FOLLOW_UP":meetingOutcome;
     if(targetStatus!==expected)throw invalid("Meeting outcome and lead stage do not match");
     if(meetingOutcome==="RESCHEDULED"&&(!meetingOnInput||!meetingTimeInput||meetingInstant(meetingOnInput,meetingTimeInput).getTime()===current.meetingAt.getTime()))throw invalid("Choose a different meeting date or time");
   }
   if(targetStatus!=="MEETING_PROCESS"&&(changes.meetingType!==undefined||changes.meetingJoinUrl!==undefined||changes.meetingDurationMinutes!==undefined))throw invalid("Meeting details require Meeting Process status");
   if(current.status==="EXPIRED"&&stageChanged)
     throw new AuthError(409,"LEAD_EXPIRED","Expired leads cannot return to the pipeline");
   if(current.status==="APPROVED"&&stageChanged&&targetStatus!=="EXPIRED")
     throw new AuthError(409,"ALREADY_APPROVED","Approved leads cannot return to the lead pipeline");
   if(stageChanged&&targetStatus==="EXPIRED"){
     if(current.status!=="APPROVED")throw invalid("Only approved leads can become Expired");
     deny(a,"clients.read");deny(a,"clients.edit");
   }
   if(changes.status==="APPROVED"&&!a.permissions.has("leads.convert"))throw forbidden();
   if(Object.keys(changes).length===0&&followUpOn===undefined&&meetingOnInput===undefined&&meetingTimeInput===undefined&&!stageNote?.trim())throw invalid("No changes provided");
   const data:Prisma.LeadUpdateManyMutationInput={version:{increment:1}};
   if(changes.businessName!==undefined){
     const name=changes.businessName.trim()||"Lead "+current.normalizedPhone;
     data.businessName=name;data.normalizedBusinessName=clean(name);
   }
   if(changes.contactName!==undefined)data.contactName=urlOrNull(changes.contactName);
   Object.assign(data,businessTypePatch(changes,current));
   if(changes.location!==undefined)data.location=urlOrNull(changes.location);
   if(changes.googleMapsUrl!==undefined)data.googleMapsUrl=urlOrNull(changes.googleMapsUrl);
   if(changes.source!==undefined)data.source=changes.source;
   if(changes.status!==undefined)data.status=changes.status;
   if(changes.temperature!==undefined)data.temperature=changes.temperature;
   // Store selected YYYY-MM-DD at UTC noon to preserve the calendar day across browsers.
   // Leaving FOLLOW_UP removes its schedule, so it cannot appear on a later overview.
   if(targetStatus==="FOLLOW_UP")data.nextFollowUpAt=new Date(scheduledOn!+"T12:00:00.000Z");
   else if(current.nextFollowUpAt)data.nextFollowUpAt=null;
   if(targetStatus==="MEETING_PROCESS"){
     data.meetingAt=meetingInstant(meetingOn!,meetingTime!);
     if(changes.meetingType!==undefined)data.meetingType=changes.meetingType;
     if(changes.meetingDurationMinutes!==undefined)data.meetingDurationMinutes=changes.meetingDurationMinutes;
     const type=changes.meetingType??current.meetingType;
     if(changes.meetingJoinUrl&&type!=="GOOGLE_MEET")throw invalid("A joining link requires Google Meet");
     if(changes.meetingJoinUrl!==undefined)data.meetingJoinUrl=urlOrNull(changes.meetingJoinUrl);
     if(type!=="GOOGLE_MEET"&&current.meetingJoinUrl)data.meetingJoinUrl=null;
   }else if(current.meetingAt){data.meetingAt=null;data.meetingType="UNSPECIFIED";data.meetingJoinUrl=null;data.meetingDurationMinutes=60;}
   if(stageNote!==undefined)data.stageNote=stageNote;
   return this.db.$transaction(async tx=>{
     if(stageChanged&&targetStatus==="EXPIRED"){
       const ended=await tx.client.findFirst({where:{organizationId:a.organizationId,sourceLeadId:id,status:"EXPIRED",agreementEndedOn:{not:null}},select:{id:true}});
       if(!ended)throw new AuthError(409,"AGREEMENT_NOT_ENDED","Manually end the linked client agreement before marking the lead Expired");
     }
     const changedCount=await tx.lead.updateMany({where:{id,organizationId:a.organizationId,deletedAt:null,version},data});
     if(changedCount.count!==1)throw clash();
     const changed=await tx.lead.findUniqueOrThrow({where:{id}});
     const scheduleChanged=(current.nextFollowUpAt?.toISOString().slice(0,10)??null)!==
       (changed.nextFollowUpAt?.toISOString().slice(0,10)??null);
     const meetingChanged=(current.meetingAt?.getTime()??null)!==(changed.meetingAt?.getTime()??null);
     await tx.leadActivity.create({data:{leadId:id,actorId:a.userId,
       kind:stageChanged?"STAGE_CHANGED":scheduleChanged?"FOLLOW_UP_SET":stageNote?.trim()?"NOTE":"DETAILS_UPDATED",
       note:stageNote?.trim()||null,
       metadata:{fromStatus:current.status,toStatus:changed.status,version:changed.version,
         ...(changes.temperature!==undefined&&current.temperature!==changed.temperature?{fromTemperature:current.temperature,toTemperature:changed.temperature}:{}),
         ...(scheduleChanged?{followUpOn:changed.nextFollowUpAt?.toISOString().slice(0,10)??null,previousFollowUpAt:current.nextFollowUpAt?.toISOString()??null}:{}),
         ...(current.status==="MEETING_PROCESS"&&current.meetingAt&&(meetingChanged||meetingOutcome)?{
           meetingEvent:"recorded",scheduledAt:current.meetingAt.toISOString(),meetingType:current.meetingType??"UNSPECIFIED",
           meetingDurationMinutes:current.meetingDurationMinutes??60,
           meetingOutcome:meetingOutcome??(changed.meetingAt?"RESCHEDULED":"STAGE_CHANGED"),
           nextMeetingAt:changed.meetingAt?.toISOString()??null,temperature:changed.temperature??"UNCLASSIFIED",
         }:{}),
         ...(meetingChanged?{meetingOn:changed.meetingAt?meetingLocal(changed.meetingAt).on:null,
           meetingTime:changed.meetingAt?meetingLocal(changed.meetingAt).time:null}:{})}}});
     if(changes.status==="APPROVED"){
       const existing=await tx.client.findUnique({where:{sourceLeadId:id}});
       if(!existing){
         const client=await tx.client.create({data:{
           organizationId:a.organizationId,sourceLeadId:id,createdById:a.userId,
           businessName:changed.businessName,businessType:changed.businessType,businessSubtype:changed.businessSubtype,businessTypeOriginal:changed.businessTypeOriginal,
           phone:changed.phone,
           ...(changed.contactName?{contacts:{create:{
             name:changed.contactName,phone:changed.phone,isPrimary:true,
           }}}:{}),
         }});
         await tx.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,
           action:"leads.converted_to_client",entityType:"Lead",entityId:id,
           afterRedacted:{clientId:client.id}}});
         await tx.outboxEvent.create({data:{organizationId:a.organizationId,
           eventKey:"lead-converted:"+id,kind:"lead.converted",
           aggregateType:"Client",aggregateId:client.id,payloadMinimal:{leadId:id,clientId:client.id}}});
       }
     }
     await this.flagDuplicates(tx,a.organizationId,id,changed.normalizedPhone,changed.normalizedBusinessName);
     await tx.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,
       action:"leads.updated",entityType:"Lead",entityId:id,
       afterRedacted:{stage:changed.status,version:changed.version,
         ...(changes.temperature!==undefined?{temperature:changed.temperature}:{})}}});
     return changed;
   });
 }

 async assign(a:Principal,id:string,version:number,assignedToId:string|null){
   deny(a,"leads.assign");
   await this.find(a,id);
   if(assignedToId){
     const owner=await this.db.user.findFirst({where:{id:assignedToId,
       organizationId:a.organizationId,status:"ACTIVE"},select:{id:true}});
     if(!owner)throw invalid("Assignee must be an active staff member in this workspace");
   }
   return this.db.$transaction(async tx=>{
     const changed=await tx.lead.updateMany({where:{id,organizationId:a.organizationId,deletedAt:null,version},
       data:{assignedToId,version:{increment:1}}});
     if(changed.count!==1)throw clash();
     await tx.leadActivity.create({data:{leadId:id,actorId:a.userId,kind:"OWNER_ASSIGNED",
       metadata:{assignedToId}}});
     await tx.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,
       action:"leads.assigned",entityType:"Lead",entityId:id,afterRedacted:{assignedToId}}});
     return tx.lead.findUniqueOrThrow({where:{id}});
   });
 }
 // Autosaved notes do not increment the lead's details form version.
 async saveStageNote(a:Principal,id:string,note:string){
   const current=await this.find(a,id);
   if(!this.canEdit(a,current))throw forbidden();
   if(current.stageNote===note)return current;
   return this.db.$transaction(async tx=>{
     const updated=await tx.lead.updateMany({where:{id,organizationId:a.organizationId,deletedAt:null},data:{stageNote:note}});
     if(updated.count!==1)throw missing();
     await tx.leadActivity.create({data:{leadId:id,actorId:a.userId,kind:"NOTE",
       note:note.trim()||null,metadata:{field:"stageNote",autoSaved:true}}});
     await tx.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,
       action:"leads.stage_note_saved",entityType:"Lead",entityId:id}});
     return tx.lead.findUniqueOrThrow({where:{id}});
   });
 }
 async note(a:Principal,id:string,note:string){
   const r=await this.find(a,id);
   if(!this.canEdit(a,r))throw forbidden();
   return this.db.$transaction(async tx=>{
     const activity=await tx.leadActivity.create({data:{leadId:id,actorId:a.userId,kind:"NOTE",note}});
     await tx.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,
       action:"leads.note_added",entityType:"Lead",entityId:id}});
     return activity;
   });
 }
 async duplicates(a:Principal){
   deny(a,"leads.duplicates.review");
   return this.db.leadDuplicateCandidate.findMany({where:{organizationId:a.organizationId,lead:{deletedAt:null},candidate:{deletedAt:null}},
     orderBy:{createdAt:"desc"},take:100,
     include:{lead:{select:{id:true,businessName:true,phone:true}},
       candidate:{select:{id:true,businessName:true,phone:true}}}});
 }
 async resolveDuplicate(a:Principal,id:string,resolution:"CONFIRMED"|"DISMISSED"){
   deny(a,"leads.duplicates.review");
   return this.db.$transaction(async tx=>{
     const changed=await tx.leadDuplicateCandidate.updateMany({where:{id,organizationId:a.organizationId,resolution:"OPEN"},
       data:{resolution,resolvedById:a.userId,resolvedAt:new Date()}});
     if(changed.count!==1)throw new AuthError(409,"NOT_OPEN","Duplicate signal not found or already reviewed");
     const r=await tx.leadDuplicateCandidate.findUniqueOrThrow({where:{id}});
     await tx.leadActivity.create({data:{leadId:r.leadId,actorId:a.userId,kind:"DUPLICATE_REVIEWED",
       metadata:{otherLeadId:r.candidateId,resolution}}});
     await tx.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,
       action:"leads.duplicate_reviewed",entityType:"LeadDuplicateCandidate",entityId:id,
       afterRedacted:{resolution}}});
     return r;
   });
 }
 async import(a:Principal,batchId:string,rows:LeadCreateInput[]){
   deny(a,"leads.bulk");
   deny(a,"leads.create");
   const keys=rows.map((_,i)=>keyFor(batchId,i));
   const existing=await this.db.lead.count({where:{organizationId:a.organizationId,importKey:{in:keys}}});
   if(existing)throw new AuthError(409,"BATCH_ALREADY_USED","Import batch already exists");
   try{return await this.db.$transaction(async tx=>{
     const created=[];
     for(let i=0;i<rows.length;i++)created.push(await this.addIn(tx,a,rows[i],keys[i]));
     await tx.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,
       action:"leads.bulk_import",entityType:"LeadImport",entityId:batchId,
       afterRedacted:{count:created.length}}});
     return {count:created.length,ids:created.map(r=>r.id)};
   },{timeout:20000});}
   catch(e){if((e as {code?:string}).code==="P2002")throw new AuthError(409,"BATCH_ALREADY_USED","Import batch already exists");throw e;}
 }
 async export(a:Principal,cycle?:string){
   deny(a,"leads.bulk");
   deny(a,"leads.read");
   const rows=await this.db.lead.findMany({where:{organizationId:a.organizationId,deletedAt:null,...(cycle?{createdAt:leadCycleTimestampRange(cycle)}:{})},
     orderBy:{createdAt:"desc"},take:5001});
   if(rows.length>5000)throw invalid("Export limit is 5,000 rows");
   const head=["id","business_name","contact_name","phone","business_type","business_subtype","location","website_url","instagram_url",
     "source","stage","next_follow_up","created_at","temperature"];
   const csv=[head.join(","),...rows.map(r=>[
     r.id,r.businessName,r.contactName??"",r.phone??"",r.businessType??"",r.businessSubtype??"",r.location??"",r.websiteUrl??"",
     r.instagramUrl??"",r.source??"",r.status,r.nextFollowUpAt?.toISOString()??"",
     r.createdAt.toISOString(),r.temperature??"UNCLASSIFIED",
   ].map(safeCSV).join(","))].join("\r\n")+"\r\n";
   await this.db.auditLog.create({data:{organizationId:a.organizationId,actorId:a.userId,
     action:"leads.exported",entityType:"LeadExport",entityId:a.userId,
     afterRedacted:{count:rows.length,cycle:cycle??"total"}}});
   return {filename:cycle?"digimarket-leads-"+cycle+".csv":"digimarket-leads.csv",csv};
 }
}
