# Custom client cycles

Open **Clients → [client] → Cycles**, then choose **Create cycle**. Give the
cycle a name and inclusive start and end dates. You can leave gaps but may not
overlap another cycle for that client. Click a cycle to open its complete window.
A dated agreement with no saved custom cycles already appears as
**Cycle 1: Original agreement**. No manual duplicate is needed. A previously
renewed client uses its current renewal dates rather than guessing historical
coverage. The initial period is saved when a later cycle is added, so
extending the agreement cannot stretch the old cycle.
The first cycle sets the agreement start and end, except that original starts
used by legacy readiness or renewals are preserved. Later cycles can extend
the agreement end without changing its start or shortening the agreement.
A manually ended agreement must be renewed before creating cycles.
Agency finance periods are not changed.

- Video, regular post and festival post readiness show editable weekly movements.
  Unused stock still carries forward. A previously recorded week keeps its dates
  and belongs to the cycle containing its start, even if it crosses a boundary.
- Influencer records use their recorded period start. The content calendar uses
  its scheduled date in Asia/Kolkata. Project deliverables use milestone due date.
- Finance uses issued invoice dates, payment receipt dates, and transaction dates,
  not the date a cycle was created. Outstanding invoice amounts are current
  balances; they are not historical snapshots. Finance, content and project
  visibility respect their existing permissions.
- **Unassigned** shows records outside the custom range list (and undated content
  and deliverables). Nothing is deleted or silently attributed to a nearby cycle.

The migration adds a single private table. No existing finance or readiness
records are copied, moved or rewritten by installing the feature.


The standalone Video and Post Readiness tabs, client readiness summary, and
Ad Budget Spent use the same saved or agreement-derived dates. Historical
readiness entries keep their saved weekly boundaries. Ad spend keeps its
original transaction dates, with gap spend shown separately.
