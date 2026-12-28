import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import request from "supertest";
import type { PrismaClient } from "@digimarket/db";
import type { AuthService, Principal } from "../auth/service";
import { createApp } from "../app";
import { FinanceService } from "./service";
import { FinanceLedgerService } from "./ledger-service";
import { TotalExpenseService, type TotalExpenseQuery } from "./total-expenses";

export async function verifyTotalExpenses(db: PrismaClient) {
  const finance = new FinanceService(db),
    report = new TotalExpenseService(db),
    ledger = new FinanceLedgerService(db);
  const org = await db.organization.create({ data: { name: "Total expense CI " + randomUUID() } });
  const other = await db.organization.create({
    data: { name: "Unrelated expense CI " + randomUUID() },
  });
  const users = await Promise.all(
    ["First founder", "Second founder", "Private payroll recipient"].map((name, i) =>
      db.user.create({
        data: {
          organizationId: org.id,
          displayName: name,
          loginId: "expense-" + i,
          status: "ACTIVE",
        },
      }),
    ),
  );
  const principal = (userId: string, roles = ["FOUNDER"]): Principal => ({
    organizationId: org.id,
    userId,
    roles,
    sessionId: "expense-ci",
    permissions: new Set([
      "finance.read.all",
      "finance.entry.read.own",
      "finance.category.manage",
      "finance.entry.create",
    ]),
  });
  const f = principal(users[0].id),
    second = principal(users[1].id),
    admin = principal(users[2].id, ["ADMIN"]);
  const employee = {
    ...admin,
    roles: ["EMPLOYEE"],
    permissions: new Set(["finance.entry.read.own"]),
  };
  const q: TotalExpenseQuery = {
    from: "2026-10-22",
    to: "2026-11-21",
    view: "all",
    page: 1,
    limit: 25,
    q: "",
    type: "ALL",
  };
  const income = await finance.addCategory(f, { kind: "INCOME", name: "Service fees" });
  const ordinary = await finance.addCategory(f, { kind: "EXPENSE", name: "Tools" });
  const ads = await finance.addCategory(f, {
    kind: "EXPENSE",
    name: "Paid social",
    purpose: "META_ADS",
  });
  const client = await db.client.create({
    data: {
      organizationId: org.id,
      businessName: "Example Cafe",
      phone: "9000000000",
      createdById: f.userId,
    },
  });
  const account = await ledger.createAccount(f, {
    name: "Cash",
    kind: "CASH",
    openingOn: q.from,
    openingBalance: "0",
  });
  const entry = (
    person: Principal,
    kind: "INCOME" | "EXPENSE",
    categoryId: string,
    amount: string,
    occurredOn = "2026-11-01",
    clientId?: string,
  ) =>
    finance.submit(person, {
      kind,
      categoryId,
      amount,
      occurredOn,
      method: "UPI",
      clientId,
      description: "=test export safety",
      moneyAccountId: occurredOn < q.from ? undefined : account.id,
      idempotencyKey: randomUUID(),
    });
  await entry(f, "INCOME", income.id, "1000");
  await entry(f, "EXPENSE", ordinary.id, "200", q.from);
  await entry(second, "EXPENSE", ordinary.id, "75", q.to);
  await entry(f, "EXPENSE", ads.id, "50");
  await entry(f, "EXPENSE", ads.id, "800", "2026-11-02", client.id);
  await entry(f, "EXPENSE", ordinary.id, "900", "2026-10-21");
  await entry(f, "EXPENSE", ordinary.id, "900", "2026-11-22");
  for (const status of ["PENDING", "CANCELLED", "REJECTED"] as const) {
    const row = await entry(f, "EXPENSE", ordinary.id, "900");
    await db.financialTransaction.update({
      where: { id: row.id },
      data: { status, postedAt: null },
    });
  }
  const funding = await Promise.all(
    users.slice(0, 2).map((u) =>
      db.salaryFundingAccount.create({
        data: {
          organizationId: org.id,
          founderUserId: u.id,
          createdById: f.userId,
          name: "Payroll",
          normalizedName: "payroll",
        },
      }),
    ),
  );
  const salary = await db.salaryPayment.create({
    data: {
      organizationId: org.id,
      recipientUserId: users[2].id,
      createdById: f.userId,
      idempotencyKey: randomUUID(),
      amount: "250",
      salaryMonth: "2026-10",
      paidOn: new Date("2026-11-03"),
      method: "UPI",
      status: "PAID",
      note: "Confidential payroll note",
      allocations: {
        create: [
          { accountId: funding[0].id, amount: "100", moneyAccountId: account.id },
          { accountId: funding[1].id, amount: "150", moneyAccountId: account.id },
        ],
      },
    },
  });
  const reversedExpense = await entry(f, "EXPENSE", ordinary.id, "60");
  await ledger.reverse(f, {
    source: "FINANCE",
    id: reversedExpense.id,
    occurredOn: "2026-11-04",
    reason: "Reversed duplicate cost",
    idempotencyKey: randomUUID(),
  });
  // Reversals in a later cycle affect that cycle, without rewriting prior totals.
  const later = await entry(f, "EXPENSE", ordinary.id, "40");
  await ledger.reverse(f, {
    source: "FINANCE",
    id: later.id,
    occurredOn: "2026-11-22",
    reason: "Later cycle reversal",
    idempotencyKey: randomUUID(),
  });
  const expected = {
    personalSettlementResetAt: null,
    postedIncome: "1000.0000",
    postedTotalExpense: "1415.0000",
    netOperatingMoney: "-415.0000",
    breakdown: {
      OTHER: "315.0000",
      SELF_ADS: "50.0000",
      CLIENT_ADS: "800.0000",
      SALARY: "250.0000",
    },
  };
  assert.deepEqual(await report.summary(f, q), expected);
  const activityQuery={...q,status:"ALL" as const};
  await db.internalSettlement.create({data:{organizationId:org.id,senderId:f.userId,recipientId:second.userId,amount:"25",occurredOn:new Date("2026-11-03"),method:"UPI",idempotencyKey:randomUUID()}});
  const activity=await report.activity(f,activityQuery);
  assert.equal(activity.items.filter(r=>r.type==="SETTLEMENT").length,1);
  assert.equal(activity.items.filter(r=>r.type==="SALARY").length,1);
  assert.equal(activity.items.find(r=>r.type==="SALARY")?.amount,"250.0000");
  assert.equal(activity.items.filter(r=>r.type==="INCOME").length,1);
  assert.equal((await report.activity(f,{...activityQuery,type:"CLIENT_ADS"})).total,1);
  assert.equal((await report.activity(f,{...activityQuery,type:"OTHER",status:"PENDING"})).total,1);
  assert.equal((await report.activity(f,{...activityQuery,view:"mine",type:"SALARY"})).items[0]?.amount,"100.0000");
  assert.equal((await report.activity(second,{...activityQuery,view:"mine",type:"SETTLEMENT"})).items[0]?.direction,"INCOMING");
  const masked=JSON.stringify(await report.activity(admin,activityQuery));
  assert.ok(!masked.includes("Confidential payroll note"));assert.ok(!masked.includes(salary.id));
  assert.ok(!(await report.exportActivity(admin,activityQuery)).csv.includes("Confidential payroll note"));
  assert.equal((await report.activity({...f,organizationId:other.id},activityQuery)).total,0);
  await assert.rejects(()=>report.activity(employee,activityQuery),(e:unknown)=>(e as {status:number}).status===403);
  assert.deepEqual(await report.summary(f,q),expected,"settlements do not affect expense or income totals");
  // Review mode is a read-only Super Admin scope; not account impersonation.
  const superAdmin = principal(users[2].id, ["SUPER_ADMIN"]);
  const accounts = await report.personalAccounts(superAdmin);
  assert.deepEqual(new Set(accounts.map(item => item.id)), new Set(users.map(user => user.id)));
  const firstReview = await report.personalSummary(superAdmin, f.userId, q);
  assert.equal(firstReview.postedIncome, "1000.0000");
  assert.equal(firstReview.postedTotalExpense, "1190.0000");
  assert.equal(firstReview.pendingExpense, "900.0000");
  assert.equal(firstReview.breakdown.SALARY, "100.0000");
  assert.equal(firstReview.settlementReceived, "0.0000");
  assert.equal(firstReview.settlementSent, "25.0000");
  assert.equal(firstReview.netAfterSettlements, "-215.0000");
  const secondReview = await report.personalSummary(superAdmin, second.userId, q);
  assert.equal(secondReview.postedIncome, "0.0000");
  assert.equal(secondReview.postedTotalExpense, "225.0000");
  assert.equal(secondReview.settlementReceived, "25.0000");
  assert.equal(secondReview.settlementSent, "0.0000");
  assert.equal(secondReview.netAfterSettlements, "-200.0000");
  // An attempted view=all override must still be restricted to the chosen user.
  const switched = await report.personalActivity(superAdmin, second.userId, activityQuery);
  assert.equal(switched.items.find(row => row.type === "SETTLEMENT")?.direction, "INCOMING");
  assert.equal(switched.items.find(row => row.type === "SALARY")?.amount, "150.0000");
  assert.ok(!switched.items.some(row => row.type === "INCOME" || row.type === "CLIENT_ADS"));
  assert.ok(!JSON.stringify(switched).includes("Confidential payroll note"));
  assert.ok(!JSON.stringify(switched).includes(salary.id));
  const expensesOnly = await report.personalActivity(superAdmin,f.userId,{...activityQuery,type:"EXPENSE"});
  assert.ok(expensesOnly.items.length>0);
  assert.ok(expensesOnly.items.every(row=>!["INCOME","SETTLEMENT"].includes(row.type)));
  const switchedExport = await report.exportPersonalActivity(superAdmin, f.userId, activityQuery);
  assert.ok(switchedExport.csv.includes("800.0000"));
  assert.ok(!switchedExport.csv.includes("Confidential payroll note"));
  assert.ok(!switchedExport.csv.includes(salary.id));
  for (const role of [f, admin, employee]) {
    await assert.rejects(() => report.personalAccounts(role), {status:403});
    await assert.rejects(() => report.personalSummary(role, f.userId, q), {status:403});
    await assert.rejects(() => report.personalActivity(role, f.userId, activityQuery), {status:403});
    await assert.rejects(() => report.exportPersonalActivity(role, f.userId, activityQuery), {status:403});
  }
  await assert.rejects(() => report.personalActivity({...superAdmin,organizationId:other.id}, f.userId, activityQuery), {status:404});
  // Verify the actual authenticated route contract, not only service calls.
  const reviewApp = createApp([], {database:db,config:{},authenticate:async()=>superAdmin} as unknown as AuthService);
  const routeQuery = new URLSearchParams({from:q.from,to:q.to,view:"all"});
  const reviewResponse = await request(reviewApp).get("/api/v1/finance/personal-entries/"+second.userId+"/summary?"+routeQuery).set("Authorization","Bearer test");
  assert.equal(reviewResponse.status,200);
  assert.equal(reviewResponse.body.data.postedTotalExpense,"225.0000");
  const deniedApp = createApp([], {database:db,config:{},authenticate:async()=>employee} as unknown as AuthService);
  assert.equal((await request(deniedApp).get("/api/v1/finance/personal-entries/"+f.userId+"/activity?"+routeQuery).set("Authorization","Bearer test")).status,403);

  const all = await report.records(f, q);
  assert.deepEqual(all.summary, expected);
  assert.equal(all.matchingAmount, expected.postedTotalExpense);
  assert.equal(
    all.items.filter((r) => r.id === "salary:" + salary.id).length,
    1,
    "split funding is one agency payment",
  );
  assert.equal(all.items.find((r) => r.id === "salary:" + salary.id)?.amount, "250.0000");
  assert.ok(all.items.some((r) => r.reversal && r.amount === "-60.0000"));
  assert.deepEqual(await report.summary(f, { ...q, view: "mine" }), {
    personalSettlementResetAt: null,
    postedIncome: "1000.0000",
    postedTotalExpense: "1190.0000",
    netOperatingMoney: "-190.0000",
    breakdown: {
      OTHER: "240.0000",
      SELF_ADS: "50.0000",
      CLIENT_ADS: "800.0000",
      SALARY: "100.0000",
    },
  });
  const mine = await report.records(f, { ...q, view: "mine" });
  assert.equal(mine.items.find((r) => r.id === "salary:" + salary.id)?.amount, "100.0000");
  assert.equal((await report.records(second, { ...q, view: "mine" })).matchingAmount, "225.0000");
  assert.equal(
    (await finance.categorySummary(f, "mine", q, "EXPENSE")).total,
    "290.0000",
    "Expenses excludes salary while Total expense retains funded payroll",
  );
  const pages = await Promise.all(
    [1, 2].map((page) => report.records(f, { ...q, page, limit: 3 })),
  );
  assert.equal(new Set(pages.flatMap((p) => p.items.map((r) => r.id))).size, 6);
  const filtered = await report.records(f, { ...q, type: "CLIENT_ADS", q: "example cafe" });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.matchingAmount, "800.0000");
  assert.deepEqual(filtered.summary, expected, "search does not change the cycle total");
  const csv = await report.export(f, { ...q, type: "CLIENT_ADS", q: "example cafe" });
  assert.equal(csv.csv.split("\r\n").length, 2);
  assert.ok(csv.csv.includes("800.0000"));
  assert.ok(csv.csv.includes("'=test export safety"));
  assert.equal((await report.records(f, { ...q, q: "%' OR true--" })).total, 0);
  assert.equal((await report.records(f, { ...q, page: 100 })).items.length, 0);
  const privateRows = await report.records(admin, q),
    privateCSV = await report.export(admin, q);
  for (const result of [JSON.stringify(privateRows), privateCSV.csv]) {
    assert.ok(!result.includes("Private payroll recipient"));
    assert.ok(!result.includes("Confidential payroll note"));
    assert.ok(!result.includes(salary.id));
  }
  assert.deepEqual(privateRows.summary, expected);
  assert.equal((await report.records(admin, { ...q, q: "Private payroll recipient" })).total, 0);
  assert.equal(
    (await report.summary(employee, { ...q, view: "mine" })).postedTotalExpense,
    "0.0000",
  );
  const denied = (e: unknown) => (e as { status: number }).status === 403;
  await assert.rejects(() => report.summary(employee, q), denied);
  await assert.rejects(() => report.records(employee, q), denied);
  await assert.rejects(() => report.export(employee, q), denied);
  const outsider = { ...f, organizationId: other.id };
  assert.equal((await report.summary(outsider, q)).postedTotalExpense, "0.0000");
  assert.equal((await report.records(outsider, q)).total, 0);
  assert.equal((await report.export(outsider, q)).csv.split("\r\n").length, 1);
  await ledger.reverse(f, {
    source: "SALARY",
    id: salary.id,
    occurredOn: "2026-11-05",
    reason: "Reversed salary test",
    idempotencyKey: randomUUID(),
  });
  assert.equal((await report.summary(f, q)).breakdown.SALARY, "0.0000");
  assert.equal((await report.summary(f, { ...q, view: "mine" })).breakdown.SALARY, "0.0000");
  assert.equal((await report.records(f, { ...q, type: "SALARY" })).total, 2);
  const auth = { database: db, config: {}, authenticate: async () => f } as unknown as AuthService;
  const app = createApp([], auth);
  const url = "/api/v1/finance/total-expenses";
  const response = await request(app)
    .get(
      url +
        "?" +
        new URLSearchParams({
          from: q.from,
          to: q.to,
          view: "mine",
          type: "CLIENT_ADS",
          q: "Example",
        }),
    )
    .set("Authorization", "Bearer test");
  assert.equal(response.status, 200);
  assert.equal(response.body.data.matchingAmount, "800.0000");
  assert.equal(
    (
      await request(app)
        .get(url + "?type=UNKNOWN")
        .set("Authorization", "Bearer test")
    ).status,
    422,
  );
  assert.equal(
    (
      await request(app)
        .get(url + "?page=0")
        .set("Authorization", "Bearer test")
    ).status,
    422,
  );
  assert.equal(
    (
      await request(app)
        .get(url + "?from=2026-11-22&to=2026-11-21")
        .set("Authorization", "Bearer test")
    ).status,
    422,
  );
  assert.equal((await request(app).get(url)).status, 401);
  // Voided and outside-period settlements stay in historical storage but never
  // affect a selected period's net; a fresh read must use the complete ledger.
  const settlementBefore=await report.personalSummary(superAdmin,second.userId,q);
  await db.internalSettlement.createMany({data:[
    {organizationId:org.id,senderId:f.userId,recipientId:second.userId,amount:"999",occurredOn:new Date(q.from),method:"UPI",
      idempotencyKey:randomUUID(),voidedAt:new Date("2026-11-02"),voidedById:f.userId,voidReason:"Test void"},
    {organizationId:org.id,senderId:second.userId,recipientId:f.userId,amount:"500",occurredOn:new Date("2026-11-22"),method:"UPI",idempotencyKey:randomUUID()},
  ]});
  assert.deepEqual(await report.personalSummary(superAdmin,second.userId,q),settlementBefore);
  console.log(
    "Total expense integration passed: complete totals, split salaries, reversals, cycles, pagination/export and privacy",
  );
}
