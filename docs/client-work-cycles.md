# Custom client cycles

Open **Clients → [client] → Cycles**, then choose **Create cycle**. Give the
cycle a name and inclusive start and end dates. You can leave gaps but may not
overlap another cycle for that client. Click a cycle to open its complete window.
The client agreement and agency finance periods are not changed.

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
