import {agencyToday} from "@digimarket/contracts";
import {Prisma,type PrismaClient} from "@digimarket/db";
import type {Principal} from "../auth/service";
import {AuthError,forbidden,invalid} from "../auth/errors";
import {readinessPeriods} from "./readiness-weeks";
import {withReadinessHistory} from "./readiness-history";

const missing=()=>new AuthError(404,"NOT_FOUND","Client not found");
const conflict=()=>new AuthError(409,"INFLUENCER_CYCLE_CONFLICT","Influencer video count changed. Refresh and retry.");
const date=(value:string)=>new Date(value+"T00:00:00Z");
const day=(value:Date)=>value.toISOString().slice(0,10);
const select={id:true,businessName:true,contractStartOn:true,contractEndOn:true,agreementEndedOn:true,currentAgreementStartOn:true} as const;
export type InfluencerCycleInput={videoCount:number;note?:string;version:number};

export class ClientInfluencerShootService{
 constructor(private readonly db:PrismaClient,private readonly today=agencyToday){}
 async list(actor:Principal,clientId:string){
  if(!actor.permissions.has("clients.read"))throw forbidden();
  const client=await this.db.client.findFirst({where:{id:clientId,organizationId:actor.organizationId},select});
  if(!client)throw missing();
  const today=this.today();
  const schedule=await withReadinessHistory(this.db,actor.organizationId,clientId,client);
  const periods=readinessPeriods(schedule,today);
  const entries=await this.db.clientInfluencerCycle.findMany({
   where:{organizationId:actor.organizationId,clientId},
   select:{cycleStart:true,videoCount:true,note:true,version:true,updatedAt:true,updatedBy:{select:{displayName:true}}}
  });
  const byStart=new Map(entries.map(row=>[day(row.cycleStart),row]));
  const cycles=periods.map(p=>{
   const row=byStart.get(p.from);
   return {from:p.from,to:p.to,status:p.from>today?"upcoming":p.to<today?"previous":"current",
    videoCount:row?.videoCount??0,note:row?.note??"",version:row?.version??0,
    updatedAt:row?.updatedAt.toISOString()??null,updatedBy:row?.updatedBy.displayName??null};
  });
  const selectedFrom=(periods.find(p=>p.from<=today&&today<=p.to)??periods.filter(p=>p.to<today).at(-1)??periods[0])?.from??null;
  // Preserve any historical count whose cycle was subsequently removed by a
  // schedule correction, but do not present it as an editable service cycle.
  const orphaned=entries.filter(row=>!periods.some(p=>p.from===day(row.cycleStart))).map(row=>({from:day(row.cycleStart),videoCount:row.videoCount,note:row.note??""}));
  return {clientId,clientName:client.businessName,today,selectedFrom,cycles,orphaned};
 }
 async save(actor:Principal,clientId:string,cycleStart:string,input:InfluencerCycleInput){
  if(!actor.permissions.has("clients.edit")||!actor.permissions.has("clients.read"))throw forbidden();
  if(!Number.isInteger(input.videoCount)||input.videoCount<0||input.videoCount>10000)throw invalid("Influencer video count must be a whole number from 0 to 10,000");
  if(!Number.isInteger(input.version)||input.version<0||(input.note?.length??0)>500)throw invalid("Invalid influencer cycle details");
  try{
   return await this.db.$transaction(async tx=>{
    const client=await tx.client.findFirst({where:{id:clientId,organizationId:actor.organizationId},select});
    if(!client)throw missing();
    const schedule=await withReadinessHistory(tx,actor.organizationId,clientId,client);
    if(!readinessPeriods(schedule,this.today()).some(p=>p.from===cycleStart))throw invalid("Select a valid client service cycle. No influencer counts can be saved in an agreement gap.");
    const start=date(cycleStart);
    const previous=await tx.clientInfluencerCycle.findFirst({where:{organizationId:actor.organizationId,clientId,cycleStart:start}});
    if((previous?.version??0)!==input.version)throw conflict();
    const data={videoCount:input.videoCount,note:input.note?.trim()||null,updatedById:actor.userId};
    let version=1;
    if(previous){
     const updated=await tx.clientInfluencerCycle.updateMany({where:{id:previous.id,organizationId:actor.organizationId,version:input.version},data:{...data,version:{increment:1}}});
     if(updated.count!==1)throw conflict();
     version=previous.version+1;
    }else{
     await tx.clientInfluencerCycle.create({data:{...data,organizationId:actor.organizationId,clientId,cycleStart:start}});
    }
    await tx.auditLog.create({data:{organizationId:actor.organizationId,actorId:actor.userId,entityType:"Client",entityId:clientId,action:"clients.influencer_shoot_saved",
     ...(previous?{beforeRedacted:{cycleStart,videoCount:previous.videoCount,version:previous.version}}:{}),
     afterRedacted:{cycleStart,videoCount:input.videoCount,version}}});
    return {cycleStart,videoCount:input.videoCount,version};
   },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  }catch(e){
   if(e instanceof AuthError)throw e;
   if(["P2002","P2034"].includes((e as {code?:string}).code??""))throw conflict();
   throw e;
  }
 }
}
