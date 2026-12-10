import {servicePeriods} from "./readiness-weeks";
export type AdAgreement={start:string;end:string|null;budget:string|null};
export type AdCycle={from:string;to:string;displayTo:string;budget:string|null;agreementStart:string};
export function agreementAdCycles(agreements:AdAgreement[],today:string):AdCycle[]{
 return servicePeriods(agreements,today).map(({terms,...period})=>({...period,budget:terms.budget}));
}


// Use the client's real cycle dates. The budget comes from the agreement
// in force at the cycle's start, not a fabricated monthly reset or proration.
export function workCycleAdPeriods(cycles:{id:string;name:string;from:string;to:string}[],agreements:AdAgreement[]){
 const sorted=[...agreements].sort((a,b)=>b.start.localeCompare(a.start));
 return [...cycles].sort((a,b)=>a.from.localeCompare(b.from)).map(c=>{
  const terms=sorted.find(a=>c.from>=a.start&&(!a.end||c.from<=a.end));
  return {...c,displayTo:c.to,budget:terms?.budget??null,agreementStart:terms?.start??c.from};
 });
}
