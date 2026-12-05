import type {PrismaClient} from "@digimarket/db";
import type {ClientSchedule,ServiceAgreement} from "./readiness-weeks";
import type {AdAgreement} from "./ad-budget-cycles";

export const agreementHistoryActions=["clients.agreement_renewed","clients.reactivated","clients.agreement_service_end_corrected"];
type HistoryEvent={action:string;beforeRedacted:unknown;afterRedacted:unknown};
const object=(value:unknown):Record<string,unknown>|null=>value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const day=(value:unknown):string|null=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value:null;

// Preserve signed dates; actual last service day takes precedence.
// Corrections are appended, never rewritten into the original audit event.
export function agreementHistoryTerms(rows:HistoryEvent[]):AdAgreement[]{
 const terms=new Map<string,AdAgreement>();
 const corrections=new Map<string,string>();
 for(const row of rows){
  if(row.action==="clients.agreement_service_end_corrected"){
   const after=object(row.afterRedacted),start=day(after?.startOn),end=day(after?.serviceEndOn);
   if(start&&end&&end>=start)corrections.set(start,end);
   continue;
  }
  if(row.action!=="clients.agreement_renewed"&&row.action!=="clients.reactivated")continue;
  const before=object(row.beforeRedacted),start=day(before?.startOn);
  if(!start)continue;
  const end=day(before?.serviceEndOn)??day(before?.endedOn)??day(before?.endOn);
  terms.set(start,{start,end,budget:typeof before?.monthlyAdBudget==="string"?before.monthlyAdBudget:null});
 }
 return [...terms.values()].map(term=>({...term,end:corrections.get(term.start)??term.end}));
}
export async function readinessHistories(db:Pick<PrismaClient,"auditLog">,organizationId:string,clients:(ClientSchedule & {id:string})[]){
 const ids=clients.filter(c=>c.currentAgreementStartOn).map(c=>c.id);
 const result=new Map<string,ServiceAgreement[]>();
 if(!ids.length)return result;
 const rows=await db.auditLog.findMany({where:{organizationId,entityType:"Client",entityId:{in:ids},action:{in:agreementHistoryActions}},orderBy:[{createdAt:"asc"},{id:"asc"}],select:{entityId:true,action:true,beforeRedacted:true,afterRedacted:true}});
 const grouped=new Map<string,HistoryEvent[]>();
 for(const row of rows){
  const entries=grouped.get(row.entityId)??[];
  entries.push(row);grouped.set(row.entityId,entries);
 }
 for(const [id,events] of grouped)result.set(id,agreementHistoryTerms(events).map(({start,end})=>({start,end})));
 return result;
}
export async function withReadinessHistory<T extends ClientSchedule>(db:Pick<PrismaClient,"auditLog">,organizationId:string,id:string,client:T):Promise<T & ClientSchedule>{
 const histories=await readinessHistories(db,organizationId,[{...client,id}]);
 return {...client,agreementHistory:histories.get(id)??[]};
}
