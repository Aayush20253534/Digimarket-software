import {describe,expect,it} from "vitest";
import {agreementHistoryTerms} from "./readiness-history";
import {agreementAdCycles} from "./ad-budget-cycles";
const renewal={action:"clients.agreement_renewed",beforeRedacted:{startOn:"2026-11-01",endOn:"2026-12-07",monthlyAdBudget:"3000"},afterRedacted:{startOn:"2026-12-05"}};
describe("actual agreement service end history",()=>{
 it("applies a correction without changing the signed term or its budget",()=>{
  const correction={action:"clients.agreement_service_end_corrected",beforeRedacted:{endOn:"2026-12-07"},afterRedacted:{startOn:"2026-11-01",serviceEndOn:"2026-11-30"}};
  const terms=agreementHistoryTerms([renewal,correction]);
  expect(terms).toEqual([{start:"2026-11-01",end:"2026-11-30",budget:"3000"}]);
  expect(agreementAdCycles([...terms,{start:"2026-12-05",end:"2027-01-05",budget:"4000"}],"2026-12-05").map(({from,to})=>({from,to}))).toEqual([{from:"2026-11-01",to:"2026-11-30"},{from:"2026-12-05",to:"2027-01-05"}]);
 });
 it("uses an explicitly recorded end but retains real partial cycles when not corrected",()=>{
  expect(agreementHistoryTerms([{...renewal,beforeRedacted:{...renewal.beforeRedacted,serviceEndOn:"2026-11-30"}}])[0]?.end).toBe("2026-11-30");
  expect(agreementHistoryTerms([renewal])[0]?.end).toBe("2026-12-07");
 });
});
