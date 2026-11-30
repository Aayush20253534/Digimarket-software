import {clientCycle,shiftMonth} from "./readiness-weeks";

export type AdAgreement={start:string;end:string|null;budget:string|null};
export type AdCycle={from:string;to:string;displayTo:string;budget:string|null;agreementStart:string};
const priorDay=(date:string)=>new Date(Date.parse(date+"T00:00:00Z")-86400000).toISOString().slice(0,10);

// Agreement end dates are inclusive. If an anniversary is the final day,
// absorb that day into the closing cycle instead of creating a fresh budget.
// For fixed-length agreements, expose upcoming cycles up to the signed end.
// Open-ended agreements expose only cycles that have started.
export function agreementAdCycles(agreements:AdAgreement[],today:string):AdCycle[]{
 const terms=[...new Map(agreements.map(a=>[a.start,a])).values()].sort((a,b)=>a.start.localeCompare(b.start));
 const cycles:AdCycle[]=[];
 for(let i=0;i<terms.length;i++){
  const agreement=terms[i]!;
  const next=terms[i+1];
  let end=agreement.end;
  if(next&&(!end||next.start<=end))end=priorDay(next.start);
  const horizon=end??today;
  for(let month=agreement.start.slice(0,7);;month=shiftMonth(month,1)){
   const cycle=clientCycle(agreement.start,month);
   if(cycle.from>horizon)break;
   const final=end!==null&&end<=cycle.endExclusive;
   const to=final?end!:cycle.to;
   cycles.push({from:cycle.from,to,displayTo:final?to:cycle.endExclusive,budget:agreement.budget,agreementStart:agreement.start});
   if(final)break;
  }
 }
 return cycles;
}
