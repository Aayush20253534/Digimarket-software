import {servicePeriods} from "./readiness-weeks";
export type AdAgreement={start:string;end:string|null;budget:string|null};
export type AdCycle={from:string;to:string;displayTo:string;budget:string|null;agreementStart:string};
export function agreementAdCycles(agreements:AdAgreement[],today:string):AdCycle[]{
 return servicePeriods(agreements,today).map(({terms,...period})=>({...period,budget:terms.budget}));
}
