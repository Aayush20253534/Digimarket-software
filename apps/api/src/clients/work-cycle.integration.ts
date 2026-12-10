import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@digimarket/db";
import type { Principal } from "../auth/service";
import { ClientVideoReadinessService } from "./video-readiness-service";
import { ClientPostReadinessService } from "./post-readiness-service";
import { ClientsService } from "./service";
import { ClientWorkCycleService } from "./work-cycle-service";

export async function verifyWorkCycles(db: PrismaClient) {
  const org = await db.organization.create({ data: { name: "Custom Cycle CI" } });
  const user = await db.user.create({
    data: {
      organizationId: org.id,
      loginId: "cycle-owner",
      displayName: "Cycle Owner",
      status: "ACTIVE",
    },
  });
  const client = await db.client.create({
    data: { organizationId: org.id, createdById: user.id, businessName: "Cycle Test Client" },
  });
  const a: Principal = {
    organizationId: org.id,
    userId: user.id,
    sessionId: "ci",
    roles: ["FOUNDER"],
    permissions: new Set([
      "clients.read",
      "clients.edit",
      "finance.read.all",
      "content.read",
      "projects.read",
    ]),
  };
  const reader = { ...a, permissions: new Set(["clients.read"]) };
  const outside = { ...a, organizationId: randomUUID() };
  const cycles = new ClientWorkCycleService(db),
    videos = new ClientVideoReadinessService(db),
    posts = new ClientPostReadinessService(db);
  const input = { name: "Long cycle", from: "2026-10-01", to: "2026-12-12" };
  await assert.rejects(() => cycles.create(reader, client.id, input), { status: 403 });
  await assert.rejects(() => cycles.create(a, client.id, { ...input, to: "2026-09-30" }), {
    status: 422,
  });
  const first = await cycles.create(a, client.id, input);
  const standAlone = await videos.workCycle(a, client.id, undefined, "2026-11-15");
  assert.equal(standAlone.from, input.from);
  assert.equal(standAlone.to, input.to);
  assert.equal("workCycleId" in standAlone ? standAlone.workCycleId : null, first.id);
  assert.equal((await posts.workCycle(a, client.id, input.from, "2026-11-15")).to, input.to);
  const adBudget = await new ClientsService(db, () => "2026-11-15").adBudgetSpent(a, client.id);
  assert.deepEqual(
    adBudget.cycles.map(({ from, to, displayTo }) => ({ from, to, displayTo })),
    [{ from: input.from, to: input.to, displayTo: input.to }],
  );
  const legacy = await db.client.create({
    data: {
      organizationId: org.id,
      createdById: user.id,
      businessName: "Legacy client",
      contractStartOn: new Date("2026-10-01"),
      contractEndOn: new Date("2026-10-31"),
    },
  });
  await db.clientVideoWeek.create({
    data: {
      organizationId: org.id,
      clientId: legacy.id,
      month: "2026-10",
      week: 1,
      readyAdded: 2,
      updatedById: user.id,
    },
  });
  const fallback = await cycles.list(a, legacy.id);
  assert.deepEqual(fallback, [
    { id: legacy.id, name: "Cycle 1: Original agreement", from: "2026-10-01", to: "2026-10-31" },
  ]);
  assert.equal(await db.clientWorkCycle.count({ where: { clientId: legacy.id } }), 0);
  assert.equal((await cycles.details(a, legacy.id, legacy.id)).cycle?.to, "2026-10-31");
  assert.equal(
    (await videos.clientCycle(a, legacy.id, undefined, "2026-12-10", legacy.id)).readyThisMonth,
    2,
  );
  assert.equal((await cycles.details(a, legacy.id, "unassigned")).unassigned.length, 0);
  await assert.rejects(
    () =>
      cycles.create(a, legacy.id, {
        name: "Duplicate agreement",
        from: "2026-10-01",
        to: "2026-10-31",
      }),
    { status: 409 },
  );
  assert.equal(await db.clientWorkCycle.count({ where: { clientId: legacy.id } }), 0);
  await cycles.create(a, legacy.id, {
    name: "First custom period",
    from: "2026-11-10",
    to: "2026-12-02",
  });
  assert.equal((await cycles.details(a, legacy.id, legacy.id)).cycle?.to, "2026-10-31");
  assert.equal(await db.clientWorkCycle.count({ where: { clientId: legacy.id } }), 2);
  const preserved = await db.client.findUniqueOrThrow({ where: { id: legacy.id } });
  assert.equal(preserved.contractStartOn?.toISOString().slice(0, 10), "2026-10-01");
  assert.equal(preserved.contractEndOn?.toISOString().slice(0, 10), "2026-12-02");
  await db.client.update({
    where: { id: legacy.id },
    data: { status: "EXPIRED", agreementEndedOn: new Date("2026-11-26") },
  });
  await assert.rejects(
    () =>
      cycles.create(a, legacy.id, { name: "Do not reopen", from: "2026-12-03", to: "2026-12-15" }),
    { status: 422 },
  );
  const initialAgreement = await db.client.findUniqueOrThrow({ where: { id: client.id } });
  assert.equal(initialAgreement.contractStartOn?.toISOString().slice(0, 10), input.from);
  assert.equal(initialAgreement.contractEndOn?.toISOString().slice(0, 10), input.to);
  const second = await cycles.create(a, client.id, {
    name: "After the break",
    from: "2026-12-22",
    to: "2027-01-03",
  });
  await assert.rejects(
    () => cycles.create(a, client.id, { ...input, from: "2026-12-12", to: "2026-12-15" }),
    { status: 409 },
  );
  const extendedAgreement = await db.client.findUniqueOrThrow({ where: { id: client.id } });
  assert.equal(extendedAgreement.contractStartOn?.toISOString().slice(0, 10), input.from);
  assert.equal(extendedAgreement.contractEndOn?.toISOString().slice(0, 10), "2027-01-03");
  await assert.rejects(
    () =>
      new ClientsService(db).update(a, client.id, {
        version: extendedAgreement.version,
        contractEndOn: "2028-01-01",
      }),
    { status: 422 },
  );
  await assert.rejects(
    () =>
      cycles.create(a, client.id, {
        name: "Before the original start",
        from: "2026-09-20",
        to: "2026-09-30",
      }),
    { status: 422 },
  );
  const concurrent = await Promise.allSettled([
    cycles.create(a, client.id, { name: "Overlapping A", from: "2027-02-01", to: "2027-02-20" }),
    cycles.create(a, client.id, { name: "Overlapping B", from: "2027-02-10", to: "2027-02-25" }),
  ]);
  assert.equal(concurrent.filter((r) => r.status === "fulfilled").length, 1);
  const failure = concurrent.find((r) => r.status === "rejected");
  assert.equal(failure?.reason.status, 409);
  assert.equal((await cycles.list(a, client.id)).length, 3);
  await assert.rejects(() => cycles.details(outside, client.id, first.id), { status: 404 });
  const unrelated = await db.client.create({
    data: { organizationId: org.id, createdById: user.id, businessName: "Unrelated Client" },
  });
  await assert.rejects(() => cycles.details(a, unrelated.id, first.id), { status: 404 });
  const latest = await db.client.findUniqueOrThrow({ where: { id: client.id } });
  await cycles.create(a, client.id, {
    name: "Historical gap",
    from: "2026-12-16",
    to: "2026-12-17",
  });
  const unchanged = await db.client.findUniqueOrThrow({ where: { id: client.id } });
  assert.equal(unchanged.contractEndOn?.getTime(), latest.contractEndOn?.getTime());
  assert.equal(unchanged.contractStartOn?.getTime(), latest.contractStartOn?.getTime());
  const video = await videos.clientCycle(a, client.id, undefined, "2026-12-10", first.id);
  assert.equal(video.weeks.length, 11);
  assert.equal(video.weeks.at(-1)?.to, input.to);
  const week = video.weeks[0]!;
  await videos.saveWeek(
    a,
    client.id,
    week.storageMonth,
    week.storageWeek,
    { readyAdded: 8, delivered: 2, version: 0 },
    true,
    first.id,
  );
  await posts.saveWeek(
    a,
    client.id,
    week.storageMonth,
    week.storageWeek,
    { readyAdded: 4, delivered: 0, festivalReadyAdded: 2, festivalDelivered: 1, version: 0 },
    true,
    first.id,
  );
  await assert.rejects(
    () =>
      videos.saveWeek(
        a,
        client.id,
        week.storageMonth,
        week.storageWeek,
        { readyAdded: 0, delivered: 0, version: 1 },
        true,
        second.id,
      ),
    { status: 422 },
  );
  assert.equal(
    (await videos.clientCycle(a, client.id, undefined, "2026-12-10", second.id)).openingStock,
    6,
  );
  assert.equal(
    (await posts.clientCycle(a, client.id, undefined, "2026-12-10", first.id))
      .festivalRemainingStock,
    1,
  );
  assert.equal((await cycles.details(reader, client.id, first.id)).finance, null);
  const category = await db.financialCategory.create({
    data: {
      organizationId: org.id,
      kind: "INCOME",
      name: "Cycle receipts",
      normalizedName: "cycle receipts",
    },
  });
  const date = (value: string) => new Date(value + "T00:00:00Z");
  await db.payment.createMany({
    data: [
      { receivedOn: date("2026-12-12"), amount: 100 },
      { receivedOn: date("2026-12-15"), amount: 200 },
      { receivedOn: date("2026-12-22"), amount: 300 },
    ].map((payment, i) => ({
      ...payment,
      organizationId: org.id,
      clientId: client.id,
      recordedById: user.id,
      categoryId: category.id,
      reference: "receipt" + i,
      method: "UPI" as const,
      status: "VERIFIED" as const,
      idempotencyKey: randomUUID(),
    })),
  });
  await db.clientVideoWeek.create({
    data: {
      organizationId: org.id,
      clientId: client.id,
      month: "2026-12",
      week: 20,
      periodFrom: date("2026-12-15"),
      periodTo: date("2026-12-21"),
      readyAdded: 1,
      delivered: 0,
      updatedById: user.id,
    },
  });
  assert.equal(
    (await cycles.details(a, client.id, first.id)).finance?.totals.verified.toString(),
    "100",
  );
  assert.equal(
    (await cycles.details(a, client.id, second.id)).finance?.totals.verified.toString(),
    "300",
  );
  const gap = await cycles.details(a, client.id, "unassigned");
  assert.equal(gap.finance?.totals.verified.toString(), "200");
  assert.equal(gap.unassigned[0]?.from, "2026-12-15");
  assert.equal((await cycles.details(a, unrelated.id, "unassigned")).finance?.payments.length, 0);
  assert.equal(
    await db.auditLog.count({
      where: { entityId: client.id, action: "clients.work_cycle_created" },
    }),
    4,
  );
}
