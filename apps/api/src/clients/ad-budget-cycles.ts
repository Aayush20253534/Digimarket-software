import {clientCycle,shiftMonth} from "./readiness-weeks";

export type AdAgreement={start:string;end:string|null;budget:string|null};
export type AdCycle={from:string;to:string;budget:string|null;agreementStart:string};
const priorDay=(date:string)=>new Date(Date.parse(date+"T00:00:00Z")-86400000).toISOString().slice(0,10);

// Each renewal starts its own anniversary cycle. A later agreement supersedes
// overlapping prior terms, while gaps and early termination remain unassigned.
export function agreementAdCycles(agreements:AdAgreement[],today:string):AdCycle[]{
 const terms=[...new Map(agreements.map(a=>[a.start,a])).values()].sort((a,b)=>a.start.localeCompare(b.start));
 const cycles:AdCycle[]=[];
 for(let i=0;i<terms.length;i++){
  const agreement=terms[i]!;
  const next=terms[i+1];
  let end=agreement.end;
  if(next&&(!end||next.start<=end))end=priorDay(next.start);
  for(let month=agreement.start.slice(0,7);;month=shiftMonth(month,1)){
   const cycle=clientCycle(agreement.start,month);
   if(cycle.from>today||(end&&cycle.from>end))break;
   const to=end&&end<cycle.to?end:cycle.to;
   cycles.push({from:cycle.from,to,budget:agreement.budget,agreementStart:agreement.start});
  }
 }
 return cycles;
}
