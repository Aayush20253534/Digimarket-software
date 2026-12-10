import {describe,expect,it} from "vitest";
import {agreementAdCycles,workCycleAdPeriods} from "./ad-budget-cycles";
describe("client ad budget agreement cycles",()=>{
 it("uses one real cycle across a monthly anniversary and keeps entry gaps",()=>{
  expect(workCycleAdPeriods([
   {id:"one",name:"Cycle 1",from:"2026-11-10",to:"2026-12-31"},
   {id:"two",name:"Cycle 2",from:"2027-01-05",to:"2027-01-12"},
  ],[{start:"2026-11-10",end:"2027-01-12",budget:"30000"}])).toMatchObject([
   {id:"one",from:"2026-11-10",to:"2026-12-31",displayTo:"2026-12-31",budget:"30000"},
   {id:"two",from:"2027-01-05",to:"2027-01-12",displayTo:"2027-01-12",budget:"30000"},
  ]);
 });
 it("anchors months to the client start and includes a zero-spend month",()=>{
  expect(agreementAdCycles([{start:"2026-10-23",end:null,budget:"3000"}],"2026-11-30")).toEqual([
   {from:"2026-10-23",to:"2026-11-22",displayTo:"2026-11-23",budget:"3000",agreementStart:"2026-10-23"},
   {from:"2026-11-23",to:"2026-12-22",displayTo:"2026-12-23",budget:"3000",agreementStart:"2026-10-23"},
  ]);
 });
 it("preserves prior terms, clips overlapping renewals and restarts at the new date",()=>{
  expect(agreementAdCycles([{start:"2026-10-23",end:"2026-12-23",budget:"3000"},{start:"2026-11-15",end:"2026-12-31",budget:"5000"}],"2026-11-30")).toMatchObject([
   {from:"2026-10-23",to:"2026-11-14",budget:"3000"},
   {from:"2026-11-15",to:"2026-12-14",budget:"5000"},
   {from:"2026-12-15",to:"2026-12-31",budget:"5000"},
  ]);
 });
 it("clamps month-end anniversaries without drifting and respects end dates",()=>{
  expect(agreementAdCycles([{start:"2026-01-31",end:"2026-03-15",budget:null}],"2026-04-01")).toMatchObject([
   {from:"2026-01-31",to:"2026-02-27"},{from:"2026-02-28",to:"2026-03-15"},
  ]);
 });
 it("does not fill gaps or project open-ended future cycles",()=>{
  expect(agreementAdCycles([{start:"2026-10-01",end:"2026-10-15",budget:"100"},{start:"2026-12-01",end:null,budget:"200"}],"2026-11-30")).toHaveLength(1);
  expect(agreementAdCycles([],"2026-11-30")).toEqual([]);
 });
 it("keeps the final anniversary day in the existing month, including short-month clamps",()=>{
  expect(agreementAdCycles([{start:"2026-10-31",end:"2026-11-30",budget:"3000"}],"2026-11-30")).toEqual([
   {from:"2026-10-31",to:"2026-11-30",displayTo:"2026-11-30",budget:"3000",agreementStart:"2026-10-31"},
  ]);
  expect(agreementAdCycles([{start:"2026-11-01",end:"2026-12-01",budget:"3000"}],"2026-11-30")).toMatchObject([
   {from:"2026-11-01",to:"2026-12-01",displayTo:"2026-12-01"},
  ]);
 });
 it("projects upcoming months only within the signed agreement and never overlaps dates",()=>{
  expect(agreementAdCycles([{start:"2026-11-01",end:"2027-02-01",budget:"3000"}],"2026-11-30")).toMatchObject([
   {from:"2026-11-01",to:"2026-11-30",displayTo:"2026-12-01"},
   {from:"2026-12-01",to:"2026-12-31",displayTo:"2027-01-01"},
   {from:"2027-01-01",to:"2027-02-01",displayTo:"2027-02-01"},
  ]);
 });
 it("never displays beyond an early agreement end",()=>{
  expect(agreementAdCycles([{start:"2026-11-10",end:"2026-11-24",budget:"3000"}],"2026-11-30")).toMatchObject([
   {from:"2026-11-10",to:"2026-11-24",displayTo:"2026-11-24"},
  ]);
 });
});
