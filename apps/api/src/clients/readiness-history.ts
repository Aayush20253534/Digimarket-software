import type {PrismaClient} from "@digimarket/db";
import type {ClientSchedule,ServiceAgreement} from "./readiness-weeks";

// Reuse immutable renewal snapshots, scoped to the organization. Only dates
// are passed to readiness (commercial terms remain finance-authorized).
export async function readinessHistories(db:Pick<PrismaClient,"auditLog">,organizationId:string,clients:(ClientSchedule & {id:string})[]){
 const ids=clients.filter(c=>c.currentAgreementStartOn).map(c=>c.id);
 const result=new Map<string,ServiceAgreement[]>();
 if(!ids.length)return result;
 const rows=await db.auditLog.findMany({where:{organizationId,entityType:"Client",entityId:{in:ids},action:{in:["clients.agreement_renewed","clients.reactivated"]}},orderBy:[{createdAt:"asc"},{id:"asc"}],select:{entityId:true,beforeRedacted:true}});
 for(const row of rows){
  const before=row.beforeRedacted;
  if(!row.entityId||!before||typeof before!=="object"||Array.isArray(before)||typeof before.startOn!=="string")continue;
  const end=typeof before.endedOn==="string"?before.endedOn:typeof before.endOn==="string"?before.endOn:null;
  const terms=result.get(row.entityId)??[];
  terms.push({start:before.startOn,end});
  result.set(row.entityId,terms);
 }
 return result;
}
export async function withReadinessHistory<T extends ClientSchedule>(db:Pick<PrismaClient,"auditLog">,organizationId:string,id:string,client:T):Promise<T & ClientSchedule>{
 const histories=await readinessHistories(db,organizationId,[{...client,id}]);
 return {...client,agreementHistory:histories.get(id)??[]};
}
