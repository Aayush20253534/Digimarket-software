import {describe,expect,it,vi} from "vitest";
import {Prisma,type PrismaClient} from "@digimarket/db";
import type {Principal} from "../auth/service";
import {TotalExpenseService,type ActivityQuery} from "./total-expenses";

const org="00000000-0000-4000-8000-000000000001", adminId="00000000-0000-4000-8000-000000000002", subject="00000000-0000-4000-8000-000000000003";
const actor:Principal={organizationId:org,userId:adminId,sessionId:"test",roles:["SUPER_ADMIN"],permissions:new Set(["finance.read.all","finance.entry.read.own"])};
const query:ActivityQuery={from:"2026-10-22",to:"2026-11-21",view:"all",page:1,limit:25,q:"",type:"ALL",status:"ALL"};

function fixture(){
  const findFirst=vi.fn().mockResolvedValue({id:subject}), findMany=vi.fn().mockResolvedValue([{id:subject}]);
  const queryRaw=vi.fn().mockImplementation(async(sql:Prisma.Sql)=>{
    if(sql.sql.includes('AS "postedIncome"'))return [{postedIncome:"100.00",postedTotalExpense:"25.00",other:"10",selfAds:"5",clientAds:"5",salary:"5"}];
    if(sql.sql.includes("COUNT(*)"))return [{count:0n}];
    return [];
  });
  const groupBy=vi.fn().mockResolvedValue([{kind:"EXPENSE",_sum:{amount:new Prisma.Decimal(5)}}]);
  const tx={$queryRaw:queryRaw,financialTransaction:{groupBy}};
  const db={...tx,user:{findFirst,findMany},$transaction:vi.fn((callback:(db:typeof tx)=>unknown)=>callback(tx))} as unknown as PrismaClient;
  return {service:new TotalExpenseService(db),findFirst,findMany,queryRaw,groupBy};
}
describe("Super-admin personal finance scope",()=>{
  it("denies other roles and missing permissions before querying data",async()=>{
    const {service,findFirst,findMany,queryRaw}=fixture();
    for(const unauth of [{...actor,roles:["ADMIN"]},{...actor,roles:["FOUNDER"]},{...actor,roles:["EMPLOYEE"]},{...actor,permissions:new Set(["finance.read.all"])}]){
      await expect(service.personalAccounts(unauth)).rejects.toMatchObject({status:403});
      await expect(service.personalSummary(unauth,subject,query)).rejects.toMatchObject({status:403});
      await expect(service.personalActivity(unauth,subject,query)).rejects.toMatchObject({status:403});
      await expect(service.exportPersonalActivity(unauth,subject,query)).rejects.toMatchObject({status:403});
    }
    expect(findFirst).not.toHaveBeenCalled();expect(findMany).not.toHaveBeenCalled();expect(queryRaw).not.toHaveBeenCalled();
  });
  it("limits account directory and target lookup to the authenticated organization",async()=>{
    const {service,findMany,findFirst,queryRaw}=fixture();
    await service.personalAccounts(actor);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({where:{organizationId:org},select:{id:true,displayName:true,loginId:true,status:true}}));
    findFirst.mockResolvedValueOnce(null);
    await expect(service.personalActivity(actor,subject,query)).rejects.toMatchObject({status:404});
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:subject,organizationId:org}}));
    expect(queryRaw).not.toHaveBeenCalled();
  });
  it("forces personal scoping even with view=all and masks private payroll notes",async()=>{
    const {service,queryRaw,groupBy}=fixture();
    const summary=await service.personalSummary(actor,subject,query);
    expect(summary).toMatchObject({postedIncome:"100.0000",postedTotalExpense:"25.0000",pendingExpense:"5.0000",pendingIncome:"0.0000"});
    expect(groupBy).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({organizationId:org,enteredById:subject,status:"PENDING"})}));
    await service.personalActivity(actor,subject,query);
    await service.exportPersonalActivity(actor,subject,{...query,type:"EXPENSE"});
    for(const [sql] of queryRaw.mock.calls){
      expect(sql.values).toContain(subject);
      expect(sql.values).toContain(org);
      expect(sql.values).not.toContain(adminId);
      expect(sql.sql).toContain('t."enteredById"');
      expect(sql.sql).toContain('account."founderUserId"');
      expect(sql.sql).toContain("Salary funded");
      expect(sql.sql).not.toContain("COALESCE(p.note");
    }
  });
});
