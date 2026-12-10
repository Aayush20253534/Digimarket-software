"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { agencyToday } from "@digimarket/contracts";
import { CalendarDays, ChevronRight, Plus } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { ClientVideoReadiness } from "@/components/client-video-readiness";
import { ClientPostReadiness } from "@/components/client-post-readiness";
import { Spinner } from "@/components/ui";

type Cycle = { id: string; name: string; from: string; to: string };
type Finance = {
  totals: {
    billed: string;
    outstanding: string;
    verified: string;
    adSpend: string;
    pendingAdSpend: string;
    fundMovement: string;
    allocatedCost: string;
  };
  invoices: {
    id: string;
    number: string | null;
    issuedOn: string;
    total: string;
    paidTotal: string;
  }[];
  payments: { id: string; receivedOn: string; amount: string; status: string }[];
  adSpend: {
    id: string;
    occurredOn: string;
    amount: string;
    status: string;
    description: string | null;
  }[];
  fundEntries: { id: string; occurredOn: string; amount: string; kind: string; note: string }[];
  allocations: {
    expenseId: string;
    amount: string;
    expense: { occurredOn: string; description: string | null };
  }[];
  limited: boolean;
};
type Details = {
  cycle: (Cycle & { status: string }) | null;
  finance: Finance | null;
  content:
    | { id: string; title: string; status: string; platform: string; publishAt: string | null }[]
    | null;
  deliverables:
    | {
        id: string;
        title: string;
        status: string;
        project: { name: string };
        milestone: { dueOn: string | null } | null;
      }[]
    | null;
  deliveryLimited: boolean;
  shoots: { id: string; cycleStart: string; videoCount: number; note: string | null }[];
  unassigned: {
    id: string;
    type: string;
    from: string;
    to: string;
    readyAdded: number;
    delivered: number;
    note: string | null;
  }[];
};
const money = (value: string) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value));
const date = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value.slice(0, 10) + "T00:00:00Z"));
const scheduled = (value: string) =>
  new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(
    new Date(value),
  );
const status = (c: Cycle) =>
  c.from > agencyToday() ? "Upcoming" : c.to < agencyToday() ? "Past" : "Active";
const todayForm = () => ({ name: "", from: agencyToday(), to: "" });

function Rows({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: string[];
  rows: { id: string; cells: ReactNode[] }[];
}) {
  return (
    <div className="space-y-2">
      <h3>{title}</h3>
      {!rows.length ? (
        <p className="aw-client-muted">No records in this view.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="aw-client-table">
            <thead>
              <tr>
                {headers.map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  {row.cells.map((cell, i) => (
                    <td key={i}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ClientWorkCycles({
  clientId,
  agreementStart,
  agreementEnd,
  onCreated,
}: {
  clientId: string;
  agreementStart?: string;
  agreementEnd?: string;
  onCreated?: () => Promise<void>;
}) {
  const { session, request } = useAuth();
  const canEdit = !!session?.identity.permissions.includes("clients.edit");
  const canFinance = !!session?.identity.permissions.includes("finance.read.all");
  const endpoint = "/clients/" + clientId + "/cycles";
  const [cycles, setCycles] = useState<Cycle[] | null>(null);
  const [selected, setSelected] = useState("");
  const [details, setDetails] = useState<Details | null>(null);
  const [detailFor, setDetailFor] = useState("");
  const [detailError, setDetailError] = useState("");
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(todayForm);
  const load = useCallback(async () => {
    try {
      setCycles(await request<Cycle[]>(endpoint));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load cycles");
    }
  }, [request, endpoint]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    void request<Details>(endpoint + "/" + selected).then(
      (result) => {
        if (!cancelled) {
          setDetails(result);
          setDetailFor(selected);
          setDetailError("");
        }
      },
      (e) => {
        if (!cancelled) {
          setDetails(null);
          setDetailFor(selected);
          setDetailError(e instanceof Error ? e.message : "Could not load cycle details");
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [request, endpoint, selected]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const cycle = await request<Cycle>(endpoint, { method: "POST", body: form });
      setSelected(cycle.id);
      setAdding(false);
      setForm(todayForm());
      await Promise.all([load(), onCreated?.()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create this cycle");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="aw-client-work-cycles space-y-4">
      <section className="aw-client-panel space-y-4">
        <div className="aw-client-panel-heading">
          <div>
            <h2>Cycles</h2>
            <p>
              Create a named period of any length. Gaps are allowed; overlapping dates aren’t. The
              first cycle sets the agreement dates for new clients. Later cycles can extend the end
              date without moving the original start.
            </p>
          </div>
          {canEdit && !adding && (
            <button
              type="button"
              className="aw-client-primary"
              onClick={() => {
                if (cycles?.length) {
                  const lastEnd = cycles.reduce(
                    (last, c) => (c.to > last ? c.to : last),
                    cycles[0]!.to,
                  );
                  const next = new Date(Date.parse(lastEnd + "T00:00:00Z") + 86400000)
                    .toISOString()
                    .slice(0, 10);
                  setForm({ name: "", from: next, to: "" });
                } else if (cycles?.length === 0) {
                  setForm({
                    name: "",
                    from: agreementStart ?? agencyToday(),
                    to: agreementEnd ?? "",
                  });
                }
                setAdding(true);
                setError("");
              }}
            >
              <Plus size={16} />
              Create cycle
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="aw-client-alert">
            {error}{" "}
            <button type="button" className="aw-client-btn" onClick={() => void load()}>
              Reload cycles
            </button>
          </p>
        )}
        {adding && (
          <form
            className="aw-client-form aw-client-subform"
            aria-label="Create client cycle"
            onSubmit={save}
          >
            <div className="aw-client-form-grid">
              <label>
                Cycle name
                <input
                  className="field"
                  required
                  maxLength={100}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </label>
              <label>
                Start date
                <input
                  className="field"
                  type="date"
                  required
                  value={form.from}
                  onChange={(e) => setForm({ ...form, from: e.target.value })}
                />
              </label>
              <label>
                End date (inclusive)
                <input
                  className="field"
                  type="date"
                  required
                  min={form.from}
                  value={form.to}
                  onChange={(e) => setForm({ ...form, to: e.target.value })}
                />
              </label>
            </div>
            <div className="aw-client-actions">
              <button className="aw-client-primary" disabled={busy}>
                Save cycle
              </button>
              <button
                type="button"
                className="aw-client-btn"
                disabled={busy}
                onClick={() => setAdding(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
        {!cycles && !error && <Spinner label="Loading client cycles…" />}
        {cycles?.length === 0 && (
          <p className="aw-client-muted">
            No cycles yet. Add the first cycle or save start and end dates on the agreement.
          </p>
        )}
        <div className="aw-client-service-grid">
          {cycles?.map((c) => (
            <button
              type="button"
              className="aw-client-service text-left"
              key={c.id}
              aria-pressed={selected === c.id}
              onClick={() => setSelected(c.id)}
            >
              <strong className="flex items-center gap-2">
                <CalendarDays size={16} />
                {c.name}
                <ChevronRight size={15} aria-hidden="true" />
              </strong>
              <span className="block">
                {date(c.from)} to {date(c.to)}
              </span>
              <small>{status(c)}</small>
            </button>
          ))}
          {cycles && (
            <button
              type="button"
              className="aw-client-service text-left"
              aria-pressed={selected === "unassigned"}
              onClick={() => setSelected("unassigned")}
            >
              <strong>Unassigned</strong>
              <span className="block">Records outside all custom cycles, including gaps.</span>
            </button>
          )}
        </div>
      </section>
      {selected && detailFor !== selected && <Spinner label="Loading cycle details…" />}
      {selected && detailFor === selected && detailError && (
        <p role="alert" className="aw-client-alert">
          {detailError}
        </p>
      )}
      {selected && detailFor === selected && details && (
        <>
          <section className="aw-client-panel" aria-label="Selected cycle details">
            <h2>{details.cycle?.name ?? "Unassigned records"}</h2>
            <p>
              {details.cycle
                ? date(details.cycle.from) +
                  " to " +
                  date(details.cycle.to) +
                  " · " +
                  details.cycle.status
                : "Recorded outside every custom cycle. These movements are not counted as activity in either adjacent cycle. Stock still carries forward."}
            </p>
          </section>
          {details.cycle ? (
            <>
              <ClientVideoReadiness
                key={"video" + selected}
                clientId={clientId}
                workCycleId={selected}
              />
              <ClientPostReadiness
                key={"posts" + selected}
                clientId={clientId}
                workCycleId={selected}
              />
            </>
          ) : (
            <section className="aw-client-panel">
              <Rows
                title="Weekly readiness outside cycles"
                headers={["Type", "Week", "Ready added", "Delivered", "Notes"]}
                rows={details.unassigned.map((r) => ({
                  id: r.id,
                  cells: [
                    r.type,
                    date(r.from) + " to " + date(r.to),
                    r.readyAdded,
                    r.delivered,
                    r.note ?? "—",
                  ],
                }))}
              />
            </section>
          )}
          <section className="aw-client-panel">
            <Rows
              title="Influencer shoots"
              headers={["Recorded period start", "Videos", "Notes"]}
              rows={details.shoots.map((r) => ({
                id: r.id,
                cells: [date(r.cycleStart), r.videoCount, r.note ?? "—"],
              }))}
            />
          </section>
          {(details.content || details.deliverables) && (
            <section className="aw-client-panel space-y-4" aria-label="Delivery records">
              <h2>Delivery records</h2>
              {details.deliveryLimited && (
                <p className="aw-client-muted">Showing up to 100 records per table.</p>
              )}
              {details.content && (
                <Rows
                  title="Content calendar"
                  headers={["Publish date", "Title", "Platform", "Status"]}
                  rows={details.content.map((r) => ({
                    id: r.id,
                    cells: [
                      r.publishAt ? scheduled(r.publishAt) : "Not scheduled",
                      r.title,
                      r.platform,
                      r.status,
                    ],
                  }))}
                />
              )}
              {details.deliverables && (
                <Rows
                  title="Project deliverables"
                  headers={["Milestone due", "Project", "Deliverable", "Status"]}
                  rows={details.deliverables.map((r) => ({
                    id: r.id,
                    cells: [
                      r.milestone?.dueOn ? date(r.milestone.dueOn) : "Not dated",
                      r.project.name,
                      r.title,
                      r.status,
                    ],
                  }))}
                />
              )}
            </section>
          )}
          {canFinance && details.finance && <CycleFinance finance={details.finance} />}
        </>
      )}
    </div>
  );
}

function CycleFinance({ finance: f }: { finance: Finance }) {
  const { totals: t } = f;
  return (
    <section className="aw-client-panel space-y-5" aria-label="Cycle finance">
      <div>
        <h2>Cycle finance</h2>
        <p>
          Invoices by issue date, payments by receipt date, and ad spend and fund movements by
          transaction date.
        </p>
      </div>
      <div className="aw-client-statrow">
        {(
          [
            ["Invoiced", t.billed],
            ["Currently due on these invoices", t.outstanding],
            ["Verified payments received", t.verified],
            ["Posted ad spend", t.adSpend],
            ["Pending ad spend", t.pendingAdSpend],
            ["Net client-fund movements", t.fundMovement],
            ["Allocated agency costs", t.allocatedCost],
          ] as const
        ).map(([label, amount]) => (
          <div key={label} className="aw-client-stat">
            <span>{label}</span>
            <strong>{money(amount)}</strong>
          </div>
        ))}
      </div>
      <p className="aw-client-muted">
        An invoice can be paid in a later cycle. Available client funds and agency-wide balances are
        tracked separately.
      </p>
      {f.limited && (
        <p className="aw-client-muted">
          Showing up to 100 latest records per table. Totals include all matching records.
        </p>
      )}
      <Rows
        title="Invoices"
        headers={["Issued", "Invoice", "Amount", "Paid to date"]}
        rows={f.invoices.map((r) => ({
          id: r.id,
          cells: [date(r.issuedOn), r.number ?? "—", money(r.total), money(r.paidTotal)],
        }))}
      />
      <Rows
        title="Payments"
        headers={["Received", "Status", "Amount"]}
        rows={f.payments.map((r) => ({
          id: r.id,
          cells: [date(r.receivedOn), r.status, money(r.amount)],
        }))}
      />
      <Rows
        title="Client ad spend"
        headers={["Date", "Status", "Description", "Amount"]}
        rows={f.adSpend.map((r) => ({
          id: r.id,
          cells: [date(r.occurredOn), r.status, r.description ?? "—", money(r.amount)],
        }))}
      />
      <Rows
        title="Allocated agency costs"
        headers={["Expense date", "Description", "Allocated"]}
        rows={f.allocations.map((r) => ({
          id: r.expenseId,
          cells: [date(r.expense.occurredOn), r.expense.description ?? "—", money(r.amount)],
        }))}
      />
      <Rows
        title="Client fund movements"
        headers={["Date", "Type", "Notes", "Amount"]}
        rows={f.fundEntries.map((r) => ({
          id: r.id,
          cells: [date(r.occurredOn), r.kind, r.note, money(r.amount)],
        }))}
      />
    </section>
  );
}
