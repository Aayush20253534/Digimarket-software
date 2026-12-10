import { agencyToday, agencyTimestampRange, dateOnlyRange } from "@digimarket/contracts";
import { Prisma, type PrismaClient } from "@digimarket/db";
import { AuthError, forbidden, invalid } from "../auth/errors";
import type { Principal } from "../auth/service";
import { datedStoredWeek } from "./readiness-weeks";

const day = (s: string) => new Date(s + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);
const missing = () => new AuthError(404, "NOT_FOUND", "Client or cycle not found");
const overlap = () =>
  new AuthError(
    409,
    "CLIENT_CYCLE_OVERLAP",
    "That range overlaps another cycle for this client. Pick non-overlapping dates.",
  );
const selection = { id: true, name: true, startOn: true, endOn: true } as const;
const agreementSelection = {
  id: true,
  contractStartOn: true,
  contractEndOn: true,
  currentAgreementStartOn: true,
  agreementEndedOn: true,
} as const;

export function agreementCycle(client: {
  id: string;
  contractStartOn: Date | null;
  contractEndOn: Date | null;
  currentAgreementStartOn: Date | null;
  agreementEndedOn: Date | null;
}) {
  const startOn = client.currentAgreementStartOn ?? client.contractStartOn;
  const endOn = client.agreementEndedOn ?? client.contractEndOn;
  if (!startOn || !endOn || startOn > endOn) return null;
  // Use the client's UUID as a stable identifier before and after materialization.
  return {
    id: client.id,
    name: client.currentAgreementStartOn
      ? "Agreement renewal cycle"
      : "Cycle 1: Original agreement",
    startOn,
    endOn,
  };
}

const range = (cycle: { startOn: Date; endOn: Date }) => ({ gte: cycle.startOn, lte: cycle.endOn });
export const workCyclePeriod = (cycle: { startOn: Date; endOn: Date }) => ({
  from: iso(cycle.startOn),
  to: iso(cycle.endOn),
});

export function selectClientWorkCycle<T extends {from:string;to:string}>(cycles:T[], today:string){
  const sorted=[...cycles].sort((a,b)=>b.from.localeCompare(a.from));
  return sorted.find(c=>c.from<=today&&today<=c.to)??sorted.find(c=>c.to<today)??sorted.at(-1);
}

export async function findWorkCycle(
  db: Prisma.TransactionClient,
  a: Principal,
  clientId: string,
  id: string,
) {
  const row = await db.clientWorkCycle.findFirst({
    where: { id, clientId, client: { organizationId: a.organizationId } },
    select: selection,
  });
  if (row) return row;
  if (id === clientId) {
    const client = await db.client.findFirst({
      where: { id: clientId, organizationId: a.organizationId, workCycles: { none: {} } },
      select: agreementSelection,
    });
    const baseline = client && agreementCycle(client);
    if (baseline) return baseline;
    // The next cycle may have been created between these reads.
    const persisted = await db.clientWorkCycle.findFirst({
      where: { id, clientId, client: { organizationId: a.organizationId } },
      select: selection,
    });
    if (persisted) return persisted;
  }
  throw missing();
}

export class ClientWorkCycleService {
  constructor(private readonly db: PrismaClient) {}

  private async client(a: Principal, id: string) {
    if (!a.permissions.has("clients.read")) throw forbidden();
    const client = await this.db.client.findFirst({
      where: { id, organizationId: a.organizationId },
      select: agreementSelection,
    });
    if (!client) throw missing();
    return client;
  }

  private async rows(a: Principal, client: Awaited<ReturnType<ClientWorkCycleService["client"]>>) {
    const rows = await this.db.clientWorkCycle.findMany({
      where: { clientId: client.id, client: { organizationId: a.organizationId } },
      orderBy: { startOn: "desc" },
      select: selection,
    });
    const baseline = rows.length ? null : agreementCycle(client);
    return baseline ? [baseline] : rows;
  }

  async list(a: Principal, clientId: string) {
    const client = await this.client(a, clientId);
    return (await this.rows(a, client)).map(({ id, name, ...dates }) => ({
      id,
      name,
      ...workCyclePeriod(dates),
    }));
  }

  async create(a: Principal, clientId: string, input: { name: string; from: string; to: string }) {
    if (!a.permissions.has("clients.edit")) throw forbidden();
    await this.client(a, clientId);
    if (input.from > input.to || input.from < "1900-01-01" || input.to > "9998-12-31") {
      throw invalid("Enter an end date on or after the start date (years 1900–9998).");
    }
    const startOn = day(input.from),
      endOn = day(input.to);
    try {
      return await this.db.$transaction(async (tx) => {
        // Serialize range writes per client, including overlaps with different start dates.
        await tx.$queryRaw`SELECT 1 FROM "Client" WHERE id=${clientId}::uuid AND "organizationId"=${a.organizationId}::uuid FOR UPDATE`;
        if (
          await tx.clientWorkCycle.findFirst({
            where: { clientId, startOn: { lte: endOn }, endOn: { gte: startOn } },
            select: { id: true },
          })
        )
          throw overlap();
        const client = await tx.client.findFirst({
          where: { id: clientId, organizationId: a.organizationId },
          select: { ...agreementSelection, status: true },
        });
        if (!client) throw missing();
        if (
          client.status === "ARCHIVED" ||
          client.status === "EXPIRED" ||
          client.agreementEndedOn
        ) {
          throw invalid(
            "Renew a manually ended agreement before adding a service cycle. Archived clients cannot add cycles.",
          );
        }
        const previous = await tx.clientWorkCycle.aggregate({
          where: { clientId },
          _min: { startOn: true },
          _max: { endOn: true },
          _count: true,
        });
        const baseline = previous._count === 0 ? agreementCycle(client) : null;
        if (baseline) {
          if (startOn <= baseline.endOn && endOn >= baseline.startOn) throw overlap();
          if (startOn < baseline.startOn)
            throw invalid("The next cycle must follow the original agreement cycle.");
          // Pin the original end before extending the agreement in this transaction.
          await tx.clientWorkCycle.create({ data: { ...baseline, clientId } });
        }
        const hasCycles = previous._count > 0 || !!baseline;
        let agreementStart = hasCycles
          ? (client.contractStartOn ?? previous._min.startOn ?? startOn)
          : startOn;
        if (
          !hasCycles &&
          client.contractStartOn &&
          client.contractStartOn.getTime() !== startOn.getTime()
        ) {
          const scope = { clientId, organizationId: a.organizationId };
          const [videos, posts, shoots] = await Promise.all([
            tx.clientVideoWeek.count({ where: scope }),
            tx.clientPostWeek.count({ where: scope }),
            tx.clientInfluencerCycle.count({ where: scope }),
          ]);
          if (client.currentAgreementStartOn || videos || posts || shoots) {
            // Existing records use the original date for legacy week keys and renewals.
            agreementStart = client.contractStartOn;
          }
        }
        if (startOn < agreementStart)
          throw invalid("A cycle cannot start before the original agreement start.");
        const agreementEnd = [
          endOn,
          previous._max.endOn,
          hasCycles || client.currentAgreementStartOn ? client.contractEndOn : null,
        ]
          .filter((date): date is Date => date !== null)
          .reduce((latest, date) => (date > latest ? date : latest), endOn);
        if (client.currentAgreementStartOn && agreementEnd < client.currentAgreementStartOn)
          throw invalid("The agreement end cannot precede the current renewal.");
        const datesChanged =
          client.contractStartOn?.getTime() !== agreementStart.getTime() ||
          client.contractEndOn?.getTime() !== agreementEnd.getTime();
        if (datesChanged || !hasCycles) {
          await tx.client.update({
            where: { id: clientId },
            data: {
              contractStartOn: agreementStart,
              contractEndOn: agreementEnd,
              version: { increment: 1 },
            },
          });
        }
        const row = await tx.clientWorkCycle.create({
          data: { clientId, name: input.name, startOn, endOn },
          select: selection,
        });
        await tx.auditLog.create({
          data: {
            organizationId: a.organizationId,
            actorId: a.userId,
            entityType: "Client",
            entityId: clientId,
            action: "clients.work_cycle_created",
            beforeRedacted: {
              agreementStart: client.contractStartOn ? iso(client.contractStartOn) : null,
              agreementEnd: client.contractEndOn ? iso(client.contractEndOn) : null,
            },
            afterRedacted: {
              cycleId: row.id,
              ...input,
              agreementStart: iso(agreementStart),
              agreementEnd: iso(agreementEnd),
            },
          },
        });
        return { id: row.id, name: row.name, ...workCyclePeriod(row) };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
        throw overlap();
      throw error;
    }
  }

  async details(a: Principal, clientId: string, id: string) {
    const client = await this.client(a, clientId);
    const scope = { clientId, organizationId: a.organizationId };
    const cycle = id === "unassigned" ? null : await findWorkCycle(this.db, a, clientId, id);
    const all = cycle ? [] : await this.rows(a, client);
    const covered = all.map(range);
    const inRange = (on: Date) =>
      cycle
        ? on >= cycle.startOn && on <= cycle.endOn
        : !covered.some(({ gte, lte }) => on >= gte && on <= lte);
    const period = cycle ? workCyclePeriod(cycle) : null;
    const finance = a.permissions.has("finance.read.all")
      ? this.financial(scope, covered, period)
      : Promise.resolve(null);
    const contentRanges = (period ? [period] : all.map(workCyclePeriod)).map(agencyTimestampRange);
    const contentWhere = {
      ...scope,
      AND: [
        a.permissions.has("content.manage")
          ? {}
          : { OR: [{ ownerId: a.userId }, { createdById: a.userId }] },
        period
          ? { publishAt: contentRanges[0] }
          : {
              OR: [{ publishAt: null }, { NOT: contentRanges.map((publishAt) => ({ publishAt })) }],
            },
      ],
    } satisfies Prisma.ContentPostWhereInput;
    const projectVisibility = a.permissions.has("projects.assign")
      ? {}
      : { OR: [{ createdById: a.userId }, { members: { some: { userId: a.userId } } }] };
    const deliveryScope = {
      project: { ...scope, ...projectVisibility },
      ...(cycle
        ? { milestone: { dueOn: range(cycle) } }
        : {
            OR: [
              { milestone: null },
              { milestone: { dueOn: null } },
              { NOT: covered.map((dueOn) => ({ milestone: { dueOn } })) },
            ],
          }),
    } satisfies Prisma.ProjectDeliverableWhereInput;
    const [money, shoots, videos, posts, content, deliverables] = await Promise.all([
      finance,
      this.db.clientInfluencerCycle.findMany({
        where: {
          ...scope,
          ...(cycle
            ? { cycleStart: range(cycle) }
            : { NOT: covered.map((cycleStart) => ({ cycleStart })) }),
        },
        select: { id: true, cycleStart: true, videoCount: true, note: true },
        orderBy: { cycleStart: "asc" },
      }),
      cycle
        ? []
        : this.db.clientVideoWeek.findMany({
            where: scope,
            select: {
              id: true,
              month: true,
              week: true,
              periodFrom: true,
              periodTo: true,
              readyAdded: true,
              delivered: true,
              note: true,
            },
          }),
      cycle
        ? []
        : this.db.clientPostWeek.findMany({
            where: scope,
            select: {
              id: true,
              month: true,
              week: true,
              periodFrom: true,
              periodTo: true,
              readyAdded: true,
              delivered: true,
              note: true,
              festivalReadyAdded: true,
              festivalDelivered: true,
              festivalNote: true,
            },
          }),
      a.permissions.has("content.read")
        ? this.db.contentPost.findMany({
            where: contentWhere,
            take: 101,
            orderBy: [{ publishAt: "asc" }, { id: "asc" }],
            select: { id: true, title: true, status: true, platform: true, publishAt: true },
          })
        : null,
      a.permissions.has("projects.read")
        ? this.db.projectDeliverable.findMany({
            where: deliveryScope,
            take: 101,
            orderBy: [{ milestone: { dueOn: "asc" } }, { id: "asc" }],
            select: {
              id: true,
              title: true,
              status: true,
              project: { select: { name: true } },
              milestone: { select: { dueOn: true } },
            },
          })
        : null,
    ]);
    const unassigned = [
      ...videos.map((row) => ({ ...row, type: "Video" })),
      ...posts.map((row) => ({ ...row, type: "Regular post" })),
      ...posts.map((row) => ({
        ...row,
        id: row.id + ":festival",
        readyAdded: row.festivalReadyAdded,
        delivered: row.festivalDelivered,
        note: row.festivalNote,
        type: "Festival post",
      })),
    ]
      .map((row) => ({ ...row, ...datedStoredWeek(row, client) }))
      .filter((row) => inRange(day(row.from)) && (row.readyAdded || row.delivered || row.note))
      .sort((left, right) => left.from.localeCompare(right.from));
    const today = agencyToday();
    return {
      cycle:
        cycle && period
          ? {
              id: cycle.id,
              name: cycle.name,
              ...period,
              status: period.from > today ? "Upcoming" : period.to < today ? "Past" : "Active",
            }
          : null,
      finance: money,
      shoots,
      unassigned,
      content: content?.slice(0, 100) ?? null,
      deliverables: deliverables?.slice(0, 100) ?? null,
      deliveryLimited: (content?.length ?? 0) > 100 || (deliverables?.length ?? 0) > 100,
    };
  }

  private async financial(
    scope: { clientId: string; organizationId: string },
    covered: ReturnType<typeof range>[],
    period: { from: string; to: string } | null,
  ) {
    const dates = period && dateOnlyRange(period);
    const invoiceWhere: Prisma.InvoiceWhereInput = {
      ...scope,
      status: "ISSUED",
      currencyCode: "INR",
      ...(dates
        ? { issuedOn: dates }
        : { issuedOn: { not: null }, NOT: covered.map((issuedOn) => ({ issuedOn })) }),
    };
    const paymentWhere: Prisma.PaymentWhereInput = {
      ...scope,
      currencyCode: "INR",
      ...(dates ? { receivedOn: dates } : { NOT: covered.map((receivedOn) => ({ receivedOn })) }),
    };
    const spendWhere: Prisma.FinancialTransactionWhereInput = {
      ...scope,
      currencyCode: "INR",
      status: { in: ["POSTED", "PENDING"] },
      ...(dates ? { occurredOn: dates } : { NOT: covered.map((occurredOn) => ({ occurredOn })) }),
    };
    const fundWhere: Prisma.ClientFundEntryWhereInput = {
      ...scope,
      ...(dates ? { occurredOn: dates } : { NOT: covered.map((occurredOn) => ({ occurredOn })) }),
    };
    const allocatedWhere: Prisma.CostAllocationWhereInput = {
      ...scope,
      expense: {
        organizationId: scope.organizationId,
        currencyCode: "INR",
        status: "POSTED",
        ...(dates ? { occurredOn: dates } : { NOT: covered.map((occurredOn) => ({ occurredOn })) }),
      },
    };
    const limit = 100;
    const [
      invoice,
      payment,
      spend,
      funds,
      invoices,
      payments,
      adSpend,
      fundEntries,
      allocated,
      allocations,
    ] = await Promise.all([
      this.db.invoice.aggregate({
        where: invoiceWhere,
        _sum: { total: true, paidTotal: true },
        _count: true,
      }),
      this.db.payment.groupBy({ where: paymentWhere, by: ["status"], _sum: { amount: true } }),
      this.db.financialTransaction.groupBy({
        where: spendWhere,
        by: ["status"],
        _sum: { amount: true },
      }),
      this.db.clientFundEntry.groupBy({ where: fundWhere, by: ["kind"], _sum: { amount: true } }),
      this.db.invoice.findMany({
        where: invoiceWhere,
        orderBy: [{ issuedOn: "desc" }, { id: "desc" }],
        take: limit + 1,
        select: { id: true, number: true, issuedOn: true, total: true, paidTotal: true },
      }),
      this.db.payment.findMany({
        where: paymentWhere,
        orderBy: [{ receivedOn: "desc" }, { id: "desc" }],
        take: limit + 1,
        select: { id: true, receivedOn: true, amount: true, status: true },
      }),
      this.db.financialTransaction.findMany({
        where: spendWhere,
        orderBy: [{ occurredOn: "desc" }, { id: "desc" }],
        take: limit + 1,
        select: { id: true, occurredOn: true, amount: true, status: true, description: true },
      }),
      this.db.clientFundEntry.findMany({
        where: fundWhere,
        orderBy: [{ occurredOn: "desc" }, { id: "desc" }],
        take: limit + 1,
        select: { id: true, occurredOn: true, amount: true, kind: true, note: true },
      }),
      this.db.costAllocation.aggregate({ where: allocatedWhere, _sum: { amount: true } }),
      this.db.costAllocation.findMany({
        where: allocatedWhere,
        orderBy: [{ expense: { occurredOn: "desc" } }, { expenseId: "desc" }],
        take: limit + 1,
        select: {
          expenseId: true,
          amount: true,
          expense: { select: { occurredOn: true, description: true } },
        },
      }),
    ]);
    const zero = new Prisma.Decimal(0);
    return {
      totals: {
        billed: invoice._sum.total ?? zero,
        outstanding: (invoice._sum.total ?? zero).minus(invoice._sum.paidTotal ?? zero),
        verified: payment.find((r) => r.status === "VERIFIED")?._sum.amount ?? zero,
        adSpend: spend.find((r) => r.status === "POSTED")?._sum.amount ?? zero,
        pendingAdSpend: spend.find((r) => r.status === "PENDING")?._sum.amount ?? zero,
        allocatedCost: allocated._sum.amount ?? zero,
        fundMovement: funds.reduce((sum, r) => sum.plus(r._sum.amount ?? zero), zero),
      },
      invoices: invoices.slice(0, limit),
      payments: payments.slice(0, limit),
      adSpend: adSpend.slice(0, limit),
      fundEntries: fundEntries.slice(0, limit),
      allocations: allocations.slice(0, limit),
      limited: [invoices, payments, adSpend, fundEntries, allocations].some(
        (rows) => rows.length > limit,
      ),
    };
  }
}
