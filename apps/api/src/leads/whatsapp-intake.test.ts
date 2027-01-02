import {beforeEach,afterEach,describe,expect,it,vi} from "vitest";
import type {PrismaClient} from "@digimarket/db";
import type {Principal} from "../auth/service";
import {LeadsService} from "./service";
import type {WhatsAppSignal} from "../whatsapp/classification";
const org="00000000-0000-4000-8000-000000000001",user="00000000-0000-4000-8000-000000000002",rowId="00000000-0000-4000-8000-000000000003";
const actor:Principal={organizationId:org,userId:user,sessionId:"test",roles:["FOUNDER"],permissions:new Set(["leads.read","leads.create"])};
const msg=(id:string,text?:string,more:Partial<WhatsAppSignal>={}):WhatsAppSignal=>({phone:"+919876543210",eventId:id,occurredAt:new Date("2027-01-01T10:00:00Z"),text,...more});
function fixture(){
 let row:Record<string,unknown>|null=null;
 const receipts=new Set<string>();
 const tx={
  $queryRaw:vi.fn().mockResolvedValue([]),
  user:{findFirst:vi.fn().mockResolvedValue({id:user})},
  lead:{findFirst:vi.fn(async(args:unknown)=>{void args;return null as {id:string}|null;}),create:vi.fn(async({data}:{data:Record<string,unknown>})=>({status:"PENDING",...data,id:"lead-1"})),findMany:vi.fn().mockResolvedValue([]),updateMany:vi.fn().mockResolvedValue({count:1})},
  leadActivity:{create:vi.fn().mockResolvedValue({})},auditLog:{create:vi.fn().mockResolvedValue({})},leadDuplicateCandidate:{createMany:vi.fn()},
  whatsAppIntakeReceipt:{findUnique:vi.fn(async({where}:{where:{organizationId_eventHash:{eventHash:string}}})=>receipts.has(where.organizationId_eventHash.eventHash)?{}:null),createMany:vi.fn(async({data}:{data:{eventHash:string}[]})=>{if(receipts.has(data[0].eventHash))return {count:0};receipts.add(data[0].eventHash);return {count:1};})},
  whatsAppIntake:{findUnique:vi.fn(async()=>row),findFirst:vi.fn(async()=>row),create:vi.fn(async({data}:{data:Record<string,unknown>})=>row={id:rowId,version:1,triageState:"NONE",triageTurns:0,triageLanguage:"EN",triageTextHash:null,triageEventHash:null,triageHandledHash:null,...data}),update:vi.fn(async({data}:{data:Record<string,unknown>})=>{const {version,...changes}=data;void version;row={...row,...changes,version:Number(row?.version??1)+1};return row;}),findMany:vi.fn().mockResolvedValue([]),count:vi.fn().mockResolvedValue(0),groupBy:vi.fn().mockResolvedValue([])}
 };
 const db={...tx,$transaction:vi.fn(async(fn:(value:typeof tx)=>Promise<unknown>)=>fn(tx))} as unknown as PrismaClient;
 return {tx,service:new LeadsService(db),row:()=>row};
}
beforeEach(()=>{vi.stubEnv("WHATSAPP_GROQ_CLASSIFICATION","false");});
afterEach(()=>vi.unstubAllEnvs());
describe("Meta automatic intake and resolution hygiene",()=>{
 it("receives ordinary messages without inflating CRM counts, auto-adds signed referrals once",async()=>{
  const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hello!"));expect(f.row()).toMatchObject({source:"OTHER_UNKNOWN",intent:"REVIEW",resolution:"PENDING"});expect(f.tx.lead.create).not.toHaveBeenCalled();
  await f.service.ingestClassifiedWhatsApp(org,user,msg("2",undefined,{verifiedMeta:true,adId:"123",campaignId:"456"}));expect(f.row()).toMatchObject({source:"META_VERIFIED",resolution:"ACCEPTED",adId:"123",leadId:"lead-1"});expect(f.tx.lead.create).toHaveBeenCalledTimes(1);expect(f.tx.lead.create.mock.calls[0][0].data.source).toBe("META_LEADS");
  await f.service.ingestClassifiedWhatsApp(org,user,msg("2",undefined,{verifiedMeta:true,adId:"123"}));await f.service.ingestClassifiedWhatsApp(org,user,msg("3","Please share rates"));expect(f.tx.lead.create).toHaveBeenCalledTimes(1);
 });
 it("backfills a pending verified referral and excludes a manually added CRM contact",async()=>{
  const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hi"));
  Object.assign(f.row()!,{source:"META_VERIFIED",adId:"123",evidence:"Signed VGraple Click-to-Message lead"});
  f.tx.whatsAppIntake.findMany.mockResolvedValueOnce([{id:rowId,normalizedPhone:"919876543210"}]);
  await f.service.reconcileWhatsAppIntake(org,user);expect(f.row()).toMatchObject({resolution:"ACCEPTED"});expect(f.tx.lead.create).toHaveBeenCalledTimes(1);
  const g=fixture();await g.service.ingestClassifiedWhatsApp(org,user,msg("1","Hi"));
  g.tx.whatsAppIntake.findMany.mockResolvedValueOnce([{id:rowId,normalizedPhone:"919876543210"}]);g.tx.lead.findFirst.mockResolvedValueOnce({id:"existing"});
  await g.service.reconcileWhatsAppIntake(org,user);expect(g.row()).toMatchObject({resolution:"EXISTING",leadId:"existing"});expect(g.tx.lead.create).not.toHaveBeenCalled();
 });
 it("permanently suppresses dismissed contacts even after a fresh ad referral",async()=>{
  const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hi"));
  await f.service.reviewWhatsAppIntake(actor,{id:rowId,version:Number(f.row()?.version),action:"dismiss"});
  await f.service.ingestClassifiedWhatsApp(org,user,msg("2","Hello",{occurredAt:new Date("2027-01-02T11:00:00Z")}));
  await f.service.ingestClassifiedWhatsApp(org,user,msg("3","Need more information",{occurredAt:new Date("2027-01-03T11:00:00Z"),verifiedMeta:true,adId:"123"}));
  expect(f.row()).toMatchObject({resolution:"DISMISSED",source:"OTHER_UNKNOWN",adId:null});
  expect(f.tx.lead.create).not.toHaveBeenCalled();
 });
 it("auto-imports an exact Meta starter but retains honest attribution and upgrades on real referral",async()=>{
  const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hi, I saw AmplifyWorld on Facebook/Instagram. I'd like a growth review."));
  expect(f.row()).toMatchObject({source:"META_PROBABLE",resolution:"ACCEPTED",adId:null,evidence:"Exact Meta Ads starter"});
  expect(f.tx.lead.create.mock.calls[0][0].data.source).toBe("META_LEADS");
  await f.service.ingestClassifiedWhatsApp(org,user,msg("2",undefined,{verifiedMeta:true,adId:"123"}));
  expect(f.row()).toMatchObject({source:"META_VERIFIED",resolution:"ACCEPTED",adId:"123"});expect(f.tx.lead.create).toHaveBeenCalledTimes(1);
 });
 it("reconciles previous exact Meta starter matches, but not arbitrary guesses",async()=>{
  const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hi"));
  Object.assign(f.row()!,{source:"META_PROBABLE",intent:"ENQUIRY",evidence:"Exact Meta Ads starter"});
  f.tx.whatsAppIntake.findMany.mockResolvedValueOnce([{id:rowId,normalizedPhone:"919876543210"}]);
  await f.service.reconcileWhatsAppIntake(org,user);expect(f.row()).toMatchObject({resolution:"ACCEPTED"});expect(f.tx.lead.create).toHaveBeenCalledTimes(1);
 });
 it("excludes dismissed/existing and manual CRM matches from all reads and metrics",async()=>{
  const f=fixture();f.tx.$queryRaw.mockResolvedValueOnce([{id:rowId}]);
  await f.service.whatsappIntake(actor,{resolution:"PENDING",limit:24,offset:0});
  const visible={organizationId:org,resolution:{in:["PENDING","ACCEPTED"]},id:{notIn:[rowId]}};
  expect(f.tx.whatsAppIntake.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{...visible,AND:[{resolution:"PENDING"}]}}));
  expect(f.tx.whatsAppIntake.groupBy).toHaveBeenCalledWith(expect.objectContaining({where:visible}));
  await f.service.whatsappIntake(actor,{resolution:"DISMISSED",limit:24,offset:0});
  expect(f.tx.whatsAppIntake.findMany).toHaveBeenLastCalledWith(expect.objectContaining({where:expect.objectContaining({resolution:{in:["PENDING","ACCEPTED"]},AND:[{resolution:"DISMISSED"}]})}));
 });
 it("never auto-adds a signed referral with an explicit opt-out or missing ad ID",async()=>{
  const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","not interested",{verifiedMeta:true,adId:"123"}));expect(f.row()).toMatchObject({intent:"NON_LEAD",resolution:"PENDING"});expect(f.tx.lead.create).not.toHaveBeenCalled();
  const g=fixture();await g.service.ingestClassifiedWhatsApp(org,user,msg("1","Hi",{verifiedMeta:true}));expect(g.row()).toMatchObject({resolution:"PENDING"});expect(g.tx.lead.create).not.toHaveBeenCalled();
 });
 it("does not overwrite or duplicate existing leads, including local-format phone",async()=>{const f=fixture();f.tx.lead.findFirst.mockResolvedValueOnce({id:"existing-lead"});await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hi",{verifiedMeta:true,adId:"123"}));expect(f.row()).toMatchObject({resolution:"EXISTING",leadId:"existing-lead"});expect(f.tx.lead.findFirst.mock.calls[0][0]).toMatchObject({where:{organizationId:org,normalizedPhone:{in:["919876543210","9876543210"]}}});expect(f.tx.lead.create).not.toHaveBeenCalled();});
 it("never creates leads for test messages and permits normal nonlead dismissal",async()=>{const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","AWMetaQATest0101"));expect(f.row()).toBeNull();await f.service.ingestClassifiedWhatsApp(org,user,msg("2","Looking for a job vacancy"));expect(f.row()).toMatchObject({intent:"NON_LEAD",resolution:"PENDING"});await f.service.reviewWhatsAppIntake(actor,{id:rowId,version:Number(f.row()?.version),action:"dismiss"});expect(f.row()).toMatchObject({resolution:"DISMISSED"});expect(f.tx.lead.create).not.toHaveBeenCalled();});
 it("keeps inferred Google and ordinary business enquiries review-only",async()=>{
  const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hi AmplifyWorld, I found you through Google and would like a Business Growth Review."));expect(f.row()).toMatchObject({source:"GOOGLE_PROBABLE",resolution:"PENDING"});expect(f.tx.lead.create).not.toHaveBeenCalled();
  const ordinary=fixture();await ordinary.service.ingestClassifiedWhatsApp(org,user,msg("x","I need website development services"));expect(ordinary.row()).toMatchObject({source:"OTHER_UNKNOWN",intent:"ENQUIRY",resolution:"PENDING"});expect(ordinary.tx.lead.create).not.toHaveBeenCalled();
 });
 it("qualifies unknown chats in bounded steps, asks source once, updates only its own new lead",async()=>{
  vi.stubEnv("GROQ_API_KEY","fake-test-secret");vi.stubEnv("WHATSAPP_TRIAGE_ENABLED","true");const secret="s".repeat(40);vi.stubEnv("VGRAPLE_TRIAGE_SECRET",secret);
  const f=fixture();const received=(id:string,body:string)=>msg(id,body,{occurredAt:new Date(),triageEligible:true});
  await f.service.ingestClassifiedWhatsApp(org,user,received("a","Hey"));
  expect(await f.service.triageFlowDecision(org,user,"+919876543210","Hey",secret)).toBe("ASK_INTENT_EN");
  expect(await f.service.triageFlowDecision(org,user,"+919876543210","Hey",secret)).toBe("SILENT");
  expect(f.row()).toMatchObject({resolution:"PENDING",triageState:"AWAIT_INTENT",triageTurns:1});
  await f.service.ingestClassifiedWhatsApp(org,user,received("b","I need a website"));
  expect(await f.service.triageFlowDecision(org,user,"+919876543210","I need a website",secret)).toBe("ASK_SOURCE_EN");
  expect(f.row()).toMatchObject({resolution:"ACCEPTED",triageState:"AWAIT_SOURCE",leadId:"lead-1"});
  await f.service.ingestClassifiedWhatsApp(org,user,received("c","Instagram ad"));
  expect(await f.service.triageFlowDecision(org,user,"+919876543210","Instagram ad",secret)).toBe("SILENT");
  expect(f.row()).toMatchObject({resolution:"ACCEPTED",triageState:"DONE",source:"META_PROBABLE",adId:null});
  expect(f.tx.lead.create).toHaveBeenCalledTimes(1);expect(f.tx.lead.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({source:"WHATSAPP_OTHER"}),data:expect.objectContaining({source:"META_LEADS"})}));
 });
 it("quietly dismisses an explicit applicant before a flow can send anything",async()=>{
  vi.stubEnv("GROQ_API_KEY","fake-test-secret");vi.stubEnv("WHATSAPP_TRIAGE_ENABLED","true");const secret="s".repeat(40);vi.stubEnv("VGRAPLE_TRIAGE_SECRET",secret);
  const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("a","Attached my CV",{occurredAt:new Date(),triageEligible:true}));
  expect(f.row()).toMatchObject({resolution:"DISMISSED",intent:"NON_LEAD"});
  expect(await f.service.triageFlowDecision(org,user,"+919876543210","Attached my CV",secret)).toBe("SILENT");expect(f.tx.lead.create).not.toHaveBeenCalled();
 });
 it("tenant-scopes review and rejects stale version or unauthorized operator",async()=>{const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hello"));await expect(f.service.reviewWhatsAppIntake({...actor,permissions:new Set(["leads.read"])},{id:rowId,version:1,action:"accept"})).rejects.toMatchObject({status:403});await expect(f.service.reviewWhatsAppIntake(actor,{id:rowId,version:99,action:"accept"})).rejects.toMatchObject({status:409});expect(f.tx.whatsAppIntake.findFirst).toHaveBeenCalledWith({where:{id:rowId,organizationId:org}});});
});

describe("Business-initiated conversations",()=>{
 it("puts a manually approved outbound message without a reply in Awaiting Reply",async()=>{
  const f=fixture();
  await f.service.ingestClassifiedWhatsApp(org,user,msg("out","Offer",{outbound:true}));
  await f.service.reviewWhatsAppIntake(actor,{id:rowId,version:Number(f.row()?.version),action:"accept"});
  expect(f.tx.lead.create.mock.calls[0][0].data).toMatchObject({source:"COLD_MESSAGE",status:"AWAITING_REPLY"});
  expect(f.row()).toMatchObject({resolution:"ACCEPTED"});
 });
 it("allows manual cold message entries without affecting Cold Call",async()=>{
  const f=fixture();
  await f.service.create(actor,{phone:"919876543210",source:"COLD_MESSAGE"});
  expect(f.tx.lead.create.mock.calls[0][0].data).toMatchObject({source:"COLD_MESSAGE",status:"AWAITING_REPLY"});
 });
 it("creates an unknown manual-review row without classifying company copy or creating a CRM lead",async()=>{
  vi.stubEnv("WHATSAPP_TRIAGE_ENABLED","true");vi.stubEnv("VGRAPLE_TRIAGE_SECRET","s".repeat(40));vi.stubEnv("GROQ_API_KEY","fake-test-secret");
  const f=fixture();const outbound=msg("out","Hi, I saw AmplifyWorld on Facebook/Instagram. I'd like a growth review.",{outbound:true,triageEligible:true});
  await f.service.ingestClassifiedWhatsApp(org,user,outbound);
  expect(f.row()).toMatchObject({source:"OTHER_UNKNOWN",intent:"REVIEW",resolution:"PENDING",triageState:"HANDOFF",preview:"",triageEventHash:null,leadId:null});
  expect(f.tx.lead.create).not.toHaveBeenCalled();
  await f.service.ingestClassifiedWhatsApp(org,user,outbound);
  await f.service.ingestClassifiedWhatsApp(org,user,msg("out2","another outbound",{outbound:true}));
  expect(f.tx.whatsAppIntake.create).toHaveBeenCalledTimes(1);
  expect(f.tx.whatsAppIntake.update).not.toHaveBeenCalled();
  const reply="I need a website";
  await f.service.ingestClassifiedWhatsApp(org,user,msg("in",reply,{occurredAt:new Date(),triageEligible:true}));
  expect(await f.service.triageFlowDecision(org,user,"+919876543210",reply,"s".repeat(40))).toBe("SILENT");
  expect(f.row()).toMatchObject({resolution:"PENDING",triageState:"HANDOFF"});
  expect(f.tx.lead.create).not.toHaveBeenCalled();
  await f.service.reviewWhatsAppIntake(actor,{id:rowId,version:Number(f.row()?.version),action:"accept"});
  expect(f.tx.lead.create.mock.calls[0][0].data).toMatchObject({source:"COLD_MESSAGE",status:"PENDING"});
 });
 it("ignores team/automation replies to previously received, dismissed, accepted or known contacts",async()=>{
  const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("in","Hello"));
  const before={...f.row()};await f.service.ingestClassifiedWhatsApp(org,user,msg("out","Offer",{outbound:true}));
  expect(f.row()).toEqual(before);
  await f.service.reviewWhatsAppIntake(actor,{id:rowId,version:Number(f.row()?.version),action:"dismiss"});
  await f.service.ingestClassifiedWhatsApp(org,user,msg("out3","Offer",{outbound:true}));
  expect(f.row()).toMatchObject({resolution:"DISMISSED"});
  const k=fixture();k.tx.lead.findFirst.mockResolvedValueOnce({id:"existing"});
  await k.service.ingestClassifiedWhatsApp(org,user,msg("out","Offer",{outbound:true}));
  expect(k.row()).toBeNull();expect(k.tx.lead.create).not.toHaveBeenCalled();
  const a=fixture();await a.service.ingestClassifiedWhatsApp(org,user,msg("ad","hi",{verifiedMeta:true,adId:"123"}));
  const accepted={...a.row()};await a.service.ingestClassifiedWhatsApp(org,user,msg("out","Offer",{outbound:true}));
  expect(a.row()).toEqual(accepted);expect(a.tx.lead.create).toHaveBeenCalledTimes(1);
 });
});
