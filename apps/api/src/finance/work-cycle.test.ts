import request from "supertest";
import {afterEach,describe,expect,it,vi} from "vitest";
import {Prisma,type PrismaClient} from "@digimarket/db";
import type {AuthService,Principal} from "../auth/service";
import {createApp} from "../app";
import {FinanceService} from "./service";
import {FinanceLedgerService} from "./ledger-service";
const period={from:"2026-10-22",to:"2026-11-21"};
const range={gte:new Date("2026-10-22T00:00:00Z"),lte:new Date("2026-11-21T00:00:00Z")};
const actor:Principal={organizationId:"org",userId:"founder",sessionId:"test",roles:["FOUNDER"],
 permissions:new Set(["finance.read.all","finance.entry.read.own"])};
function fixture(){
 const groupBy=vi.fn().mockResolvedValueOnce([
  {kind:"INCOME",status:"POSTED",_sum:{amount:new Prisma.Decimal(1000)},_count:{_all:1}},
  {kind:"EXPENSE",status:"POSTED",_sum:{amount:new Prisma.Decimal(200)},_count:{_all:1}},
 ]).mockResolvedValue([{status:"POSTED",_sum:{amount:new Prisma.Decimal(100)},_count:{_all:1}}]);
 const salary={aggregate:vi.fn().mockResolvedValue({_sum:{amount:new Prisma.Decimal(50)}})};
 const db={financePeriodClose:{findMany:vi.fn().mockResolvedValue([])},financialTransaction:{groupBy,findMany:vi.fn().mockResolvedValue([])},
  financialCategory:{findMany:vi.fn().mockResolvedValue([{id:"meta",name:"Meta Ads"}])},
  salaryPayment:salary,salaryFundingAllocation:{...salary,findMany:vi.fn().mockResolvedValue([])},
  client:{findMany:vi.fn().mockResolvedValue([])},
  internalSettlement:{findFirst:vi.fn(),findMany:vi.fn().mockResolvedValue([]),aggregate:vi.fn().mockResolvedValue({_sum:{amount:new Prisma.Decimal(10)}})},
 };
 return {db,service:new FinanceService(db as unknown as PrismaClient)};
}
afterEach(()=>vi.useRealTimers());
describe("finance work-cycle reconciliation",()=>{
 it.each(["mine","all"] as const)("uses one date range for %s totals, ads and salaries without settlement resets",async view=>{
  const {service,db}=fixture();const totals=await service.totals(actor,view,period);
  expect(totals).toMatchObject({from:period.from,to:period.to,postedIncome:"1000.0000",postedExpense:"200.0000",
   postedSalaryExpense:"50.0000",postedExpenseIncludingSalary:"250.0000",agencyOperatingNet:"750.0000",postedNet:"650.0000",
   personalSettlementResetAt:null});
  expect(db.internalSettlement.findFirst).not.toHaveBeenCalled();
  for(const [query] of db.financialTransaction.groupBy.mock.calls)
   expect(query.where).toMatchObject({organizationId:actor.organizationId,occurredOn:range});
  expect(db.financialTransaction.groupBy.mock.calls[0][0].where).toMatchObject({clientId:null,...(view==="mine"?{enteredById:actor.userId}:{})});
  expect(db.salaryPayment.aggregate).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining(
   view==="all"?{paidOn:range}:{payment:expect.objectContaining({paidOn:range}),account:expect.objectContaining({founderUserId:actor.userId})})}));
 });
 it("filters entries and CSV before the database row limits",async()=>{
  const {service,db}=fixture();
  await service.entries(actor,"mine","agency",period);
  await service.exportCsv(actor,"mine","agency",period);
  for(const [query] of db.financialTransaction.findMany.mock.calls)
   expect(query.where).toMatchObject({organizationId:actor.organizationId,enteredById:actor.userId,occurredOn:range});
  for(const [query] of db.internalSettlement.findMany.mock.calls)expect(query.where).toMatchObject({occurredOn:range});
  for(const [query] of db.salaryFundingAllocation.findMany.mock.calls)expect(query.where.payment).toMatchObject({paidOn:range});
 });
 it("defaults HTTP summary requests to the agency cycle and rejects reversed dates",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(new Date("2026-11-17T12:00:00Z"));
  const {db}=fixture();const auth={database:db,config:{},authenticate:vi.fn().mockResolvedValue(actor)} as unknown as AuthService;
  const app=createApp([],auth);
  const response=await request(app).get("/api/v1/finance/summary?view=all").set("Authorization","Bearer test");
  expect(response.status).toBe(200);expect(response.body.data).toMatchObject(period);
  const invalid=await request(app).get("/api/v1/finance/entries?from=2026-11-22&to=2026-11-21").set("Authorization","Bearer test");
  expect(invalid.status).toBe(422);
  expect((await request(app).get("/api/v1/tasks").set("Authorization","Bearer test")).status).toBe(404);
 });
});

describe("manual financial cycle state",()=>{
 it("keeps the first cycle open after the calendar passes the 21st",async()=>{
  const {db}=fixture();
  const ledger=new FinanceLedgerService(db as unknown as PrismaClient,()=> "2026-11-25");
  const state=await ledger.cycleState(actor);
  expect(state).toMatchObject({current:{from:"2026-10-22",to:"2026-11-25"},closePeriod:{from:"2026-10-22",to:"2026-11-24"},canClose:true});
 });
 it("does not allow closing on the 21st",async()=>{
  const {db}=fixture();
  expect(await new FinanceLedgerService(db as unknown as PrismaClient,()=> "2026-11-21").cycleState(actor)).toMatchObject({current:period,canClose:false});
 });
 it("starts the next cycle only once a saved close exists",async()=>{
  const {db}=fixture();
  db.financePeriodClose.findMany.mockResolvedValue([{from:new Date("2026-10-22"),to:new Date("2026-11-24"),closedAt:new Date("2026-11-25")}]);
  expect(await new FinanceLedgerService(db as unknown as PrismaClient,()=> "2026-11-25").cycleState(actor)).toMatchObject({current:{from:"2026-11-25",to:"2026-12-31"},canClose:false});
 });
});

describe("Amplify World 2026 finance rollover",()=>{
 const rolloverActor={...actor,organizationId:"91173377-9138-4c0a-a760-78af0f136061"};
 const historical={from:new Date("2026-10-22"),to:new Date("2026-11-21"),closedAt:new Date("2026-11-22")};
 const yearEnd={from:"2026-11-22",to:"2026-12-31"};
 it.each([["2026-12-22",false],["2026-12-31",false],["2027-01-01",true],["2027-01-05",true]] as const)(
  "keeps the exact closing date on %s, even if approval is late",async(today,canClose)=>{
   const {db}=fixture();
   db.financePeriodClose.findMany.mockResolvedValue([historical]);
   const ledger=new FinanceLedgerService(db as unknown as PrismaClient,()=>today);
   expect(await ledger.cycleState(rolloverActor)).toMatchObject({current:yearEnd,closePeriod:yearEnd,canClose,history:[period]});
   expect(await ledger.cycleState(actor)).toMatchObject({plannedThrough:"2026-12-31"});
  }
 );
 it("starts January on the 1st once the December close is saved, without moving past ranges",async()=>{
  const {db}=fixture();
  db.financePeriodClose.findMany.mockResolvedValue([{from:new Date(yearEnd.from),to:new Date(yearEnd.to),closedAt:new Date("2027-01-05")},historical]);
  const ledger=new FinanceLedgerService(db as unknown as PrismaClient,()=> "2027-01-05");
  expect(await ledger.cycleState(rolloverActor)).toMatchObject({
   current:{from:"2027-01-01",to:"2027-01-31"},canClose:false,history:[yearEnd,period],
  });
  const late=new FinanceLedgerService(db as unknown as PrismaClient,()=> "2027-02-04");
  expect(await late.cycleState(rolloverActor)).toMatchObject({
   current:{from:"2027-01-01",to:"2027-01-31"},closePeriod:{from:"2027-01-01",to:"2027-01-31"},canClose:true,
  });
 });
});
