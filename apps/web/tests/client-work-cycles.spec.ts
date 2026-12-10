import { expect, test } from "@playwright/test";

test("creates a flexible cycle and opens scoped readiness and finance", async ({ page }) => {
  const clientId = "12345678-1234-4234-8234-123456789abc";
  const cycleId = "22345678-1234-4234-8234-123456789abc";
  const root = "/clients/" + clientId;
  const requests: string[] = [];
  const readinessModes: string[] = [];
  let created = false;
  const cycle = { id: cycleId, name: "Winter content", from: "2026-10-01", to: "2026-12-12" };
  const week = {
    week: 1,
    storageMonth: "2026-10",
    storageWeek: 6,
    from: "2026-10-01",
    to: "2026-10-07",
    availableBefore: 0,
    remainingStock: 0,
    readyAdded: 0,
    delivered: 0,
    note: "",
    version: 0,
    festivalReadyAdded: 0,
    festivalDelivered: 0,
    festivalAvailableBefore: 0,
    festivalRemainingStock: 0,
    festivalNote: "",
    updatedAt: null,
    updatedBy: null,
  };
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname.slice("/api/v1".length);
    let data: unknown = [];
    if (path === "/auth/refresh")
      data = {
        next: "SIGNED_IN",
        accessToken: "test",
        user: {
          id: "user",
          organizationId: "org",
          loginId: "test",
          displayName: "Test Founder",
          status: "ACTIVE",
          mustChangePassword: false,
        },
      };
    else if (path === "/me")
      data = {
        userId: "user",
        organizationId: "org",
        roles: ["FOUNDER"],
        permissions: ["clients.read", "clients.edit", "finance.read.all"],
      };
    else if (path === "/notifications") data = { items: [], unreadCount: 0 };
    else if (path === "/notifications/push-key") data = { publicKey: null };
    else if (path === "/messages/users") data = { items: [] };
    else if (path === root)
      data = {
        id: clientId,
        businessName: "Client Studio",
        contacts: [],
        notes: null,
        status: "ACTIVE",
        version: created ? 2 : 1,
        _count: { workCycles: created ? 1 : 0 },
        contractStartOn: created ? cycle.from : null,
        contractEndOn: created ? cycle.to : null,
        onboarding: [],
      };
    else if (path === root + "/overview") data = { readiness: {}, history: [] };
    else if (path === root + "/cycles" && route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({
        name: cycle.name,
        from: cycle.from,
        to: cycle.to,
      });
      created = true;
      data = cycle;
    } else if (path === root + "/cycles") data = created ? [cycle] : [];
    else if (path === root + "/cycles/" + cycleId)
      data = {
        cycle: { ...cycle, status: "Active" },
        shoots: [],
        content: null,
        deliverables: null,
        finance: {
          totals: {
            billed: "12500",
            outstanding: "12000",
            verified: "500",
            adSpend: "0",
            pendingAdSpend: "0",
            fundMovement: "0",
            allocatedCost: "0",
          },
          invoices: [],
          payments: [],
          adSpend: [],
          fundEntries: [],
          allocations: [],
          limited: false,
        },
      };
    else if (path === root + "/cycles/unassigned")
      data = {
        cycle: null,
        shoots: [],
        content: null,
        deliverables: null,
        finance: null,
        unassigned: [],
      };
    else if (path === root + "/ad-budget-spent") {
      data = {
        today: "2026-11-20",
        agreementStartOn: cycle.from,
        cycles: [
          {
            ...cycle,
            displayTo: cycle.to,
            agreementStart: cycle.from,
            spent: "9106",
            pending: "0",
            entries: 1,
            budget: "30000",
            remaining: "20894",
          },
        ],
        outsideAgreement: { spent: "0", pending: "0", entries: 0 },
      };
    } else if (path === root + "/video-readiness" || path === root + "/post-readiness") {
      requests.push(url.searchParams.get("workCycleId") ?? "missing");
      readinessModes.push(url.searchParams.get("basis") ?? "missing");
      data = {
        ...cycle,
        month: "2026-10",
        cycleStart: cycle.from,
        cycleStatus: "current",
        cycleOptions: [cycle],
        cycleName: cycle.name,
        workCycleId: cycle.id,
        openingStock: 0,
        readyThisMonth: 0,
        deliveredThisMonth: 0,
        remainingStock: 0,
        festivalOpeningStock: 0,
        festivalReadyThisMonth: 0,
        festivalDeliveredThisMonth: 0,
        festivalRemainingStock: 0,
        weeks: [week],
      };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/app/clients/" + clientId);
  await page.getByRole("tab", { name: "Cycles", exact: true }).click();
  await page.getByRole("button", { name: "Create cycle", exact: true }).click();
  await page.getByLabel("Cycle name").fill(cycle.name);
  await page.getByLabel("Start date").fill(cycle.from);
  await page.getByLabel("End date (inclusive)").fill(cycle.to);
  await page.getByRole("button", { name: "Save cycle", exact: true }).click();
  await expect(page.getByRole("heading", { name: cycle.name, exact: true })).toBeVisible();
  await expect(page.getByLabel("Ready videos week 1")).toBeVisible();
  await expect(page.getByRole("region", { name: "Cycle finance" })).toContainText("12,500");
  await expect.poll(() => requests.length).toBeGreaterThanOrEqual(2);
  expect(new Set(requests)).toEqual(new Set([cycleId]));
  await page.getByRole("button", { name: /Unassigned/ }).click();
  await expect(page.getByRole("heading", { name: "Unassigned records" })).toBeVisible();
  await expect(page.getByLabel("Ready videos week 1")).toHaveCount(0);
  await page.getByRole("button", { name: /Winter content/ }).click();
  await expect(page.getByRole("heading", { name: "Cycle finance" })).toBeVisible();
  await page.getByRole("tab", { name: "Agreement", exact: true }).click();
  const agreement = page.getByRole("form", { name: "Edit client agreement" });
  await expect(agreement.getByLabel("Agreement start", { exact: true })).toHaveValue(cycle.from);
  await expect(agreement.getByLabel("Agreement end", { exact: true })).toHaveValue(cycle.to);
  await expect(agreement.getByLabel("Agreement start", { exact: true })).toBeDisabled();
  await page.getByRole("tab", { name: "Video readiness", exact: true }).click();
  await expect(page.getByLabel("Client service cycle")).toHaveValue(cycle.from);
  await expect.poll(() => readinessModes).toContain("work");
  await expect(page.getByLabel("Client service cycle").locator("option")).toHaveCount(1);
  await page.getByRole("tab", { name: "Ad Budget Spent", exact: true }).click();
  const spend = page.getByRole("region", { name: "Ad Budget Spent" });
  await expect(spend).toContainText("9,106");
  await expect(spend).toContainText("20,894");
  await expect(spend.getByRole("button", { name: /Winter content:/ })).toHaveCount(1);
});
