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
  lead:{findFirst:vi.fn(async(args:unknown)=>{void args;return null as {id:string}|null;}),create:vi.fn(async({data}:{data:Record<string,unknown>})=>({...data,id:"lead-1",status:"PENDING"})),findMany:vi.fn().mockResolvedValue([])},
  leadActivity:{create:vi.fn().mockResolvedValue({})},auditLog:{create:vi.fn().mockResolvedValue({})},leadDuplicateCandidate:{createMany:vi.fn()},
  whatsAppIntakeReceipt:{findUnique:vi.fn(async({where}:{where:{organizationId_eventHash:{eventHash:string}}})=>receipts.has(where.organizationId_eventHash.eventHash)?{}:null),createMany:vi.fn(async({data}:{data:{eventHash:string}[]})=>{if(receipts.has(data[0].eventHash))return {count:0};receipts.add(data[0].eventHash);return {count:1};})},
  whatsAppIntake:{findUnique:vi.fn(async()=>row),findFirst:vi.fn(async()=>row),create:vi.fn(async({data}:{data:Record<string,unknown>})=>row={id:rowId,version:1,...data}),update:vi.fn(async({data}:{data:Record<string,unknown>})=>{const {version,...changes}=data;void version;row={...row,...changes,version:Number(row?.version??1)+1};return row;}),findMany:vi.fn().mockResolvedValue([]),count:vi.fn().mockResolvedValue(0),groupBy:vi.fn().mockResolvedValue([])}
 };
 const db={...tx,$transaction:vi.fn(async(fn:(value:typeof tx)=>Promise<unknown>)=>fn(tx))} as unknown as PrismaClient;
 return {tx,service:new LeadsService(db),row:()=>row};
}
beforeEach(()=>{vi.stubEnv("WHATSAPP_INTAKE_AUTO_CREATE","false");vi.stubEnv("WHATSAPP_GROQ_CLASSIFICATION","false");});
afterEach(()=>vi.unstubAllEnvs());
describe("review-first WhatsApp lead intake",()=>{
 it("receives ordinary messages without inflating CRM lead counts, upgrades with signed referral",async()=>{
  const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hello! Can I get more info on this?"));expect(f.row()).toMatchObject({source:"OTHER_UNKNOWN",intent:"REVIEW",resolution:"PENDING"});expect(f.tx.lead.create).not.toHaveBeenCalled();
  await f.service.ingestClassifiedWhatsApp(org,user,msg("2",undefined,{verifiedMeta:true,adId:"123",campaignId:"456"}));expect(f.row()).toMatchObject({source:"META_VERIFIED",intent:"ENQUIRY",resolution:"PENDING",adId:"123"});expect(f.tx.lead.create).not.toHaveBeenCalled();
  const version=Number(f.row()?.version);await f.service.reviewWhatsAppIntake(actor,{id:rowId,version,action:"accept"});expect(f.row()).toMatchObject({resolution:"ACCEPTED",leadId:"lead-1"});expect(f.tx.lead.create).toHaveBeenCalledTimes(1);expect(f.tx.lead.create.mock.calls[0][0].data.source).toBe("META_LEADS");
  await f.service.ingestClassifiedWhatsApp(org,user,msg("2",undefined,{verifiedMeta:true,adId:"123"}));expect(f.tx.lead.create).toHaveBeenCalledTimes(1);
 });
 it("does not overwrite or duplicate existing leads, including local-format phone",async()=>{const f=fixture();f.tx.lead.findFirst.mockResolvedValueOnce({id:"existing-lead"});await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hi"));expect(f.row()).toMatchObject({resolution:"EXISTING",leadId:"existing-lead"});expect(f.tx.lead.findFirst.mock.calls[0][0]).toMatchObject({where:{organizationId:org,normalizedPhone:{in:["919876543210","9876543210"]}}});expect(f.tx.lead.create).not.toHaveBeenCalled();});
 it("never creates leads for test messages and permits normal nonlead dismissal",async()=>{const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","AWMetaQATest0101"));expect(f.row()).toBeNull();await f.service.ingestClassifiedWhatsApp(org,user,msg("2","Looking for a job vacancy"));expect(f.row()).toMatchObject({intent:"NON_LEAD",resolution:"PENDING"});await f.service.reviewWhatsAppIntake(actor,{id:rowId,version:Number(f.row()?.version),action:"dismiss"});expect(f.row()).toMatchObject({resolution:"DISMISSED"});expect(f.tx.lead.create).not.toHaveBeenCalled();});
 it("uses automatic promotion only for deterministic known ad enquiries if enabled",async()=>{vi.stubEnv("WHATSAPP_INTAKE_AUTO_CREATE","true");const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hi AmplifyWorld, I found you through Google and would like a Business Growth Review."));expect(f.row()).toMatchObject({source:"GOOGLE_PROBABLE",resolution:"ACCEPTED"});expect(f.tx.lead.create.mock.calls[0][0].data.source).toBe("GOOGLE_ADS");const ordinary=fixture();await ordinary.service.ingestClassifiedWhatsApp(org,user,msg("x","I need website development services"));expect(ordinary.row()).toMatchObject({source:"OTHER_UNKNOWN",intent:"ENQUIRY",resolution:"PENDING"});expect(ordinary.tx.lead.create).not.toHaveBeenCalled();});
 it("tenant-scopes review and rejects stale version or unauthorized operator",async()=>{const f=fixture();await f.service.ingestClassifiedWhatsApp(org,user,msg("1","Hello"));await expect(f.service.reviewWhatsAppIntake({...actor,permissions:new Set(["leads.read"])},{id:rowId,version:1,action:"accept"})).rejects.toMatchObject({status:403});await expect(f.service.reviewWhatsAppIntake(actor,{id:rowId,version:99,action:"accept"})).rejects.toMatchObject({status:409});expect(f.tx.whatsAppIntake.findFirst).toHaveBeenCalledWith({where:{id:rowId,organizationId:org}});});
});
