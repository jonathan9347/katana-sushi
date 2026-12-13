import { expect, test, type Page } from "@playwright/test";

const inventoryHistory = {
  snapshots: [{
    date: "2026-12-13",
    totalValue: 12500,
    totalQuantity: 250
  }],
  wasteHistory: [{
    id: "waste-1",
    created_at: "2026-12-13T08:30:00.000Z",
    quantity: 3,
    unit: "kg",
    reason: "spoilage",
    raw_material: { name: "Salmon" }
  }]
};

async function setUpAnalytics(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("katana_token", "analytics-test-token");
    localStorage.setItem("katana_role", "admin");
    localStorage.setItem("katana_user", JSON.stringify({
      id: "analytics-admin",
      email: "admin@example.test",
      name: "Analytics Admin",
      role: "admin"
    }));
  });
  await page.route("**/api/analytics/product-insights**", async (route) => {
    await route.fulfill({
      json: {
        periodDays: 30,
        products: [],
        unsoldProducts: [],
        summary: {
          topSeller: null,
          leastSold: null,
          totalUnitsSold: 0,
          totalRevenue: 0
        }
      }
    });
  });
  await page.route("**/api/analytics/overview**", async (route) => {
    await route.fulfill({
      json: {
        periodDays: 30,
        waste: { totalTransactions: 1, totalCost: 300, byReason: {} },
        expiry: { expiringWithin7Days: 0, alreadyExpired: 0 },
        salesTrend: []
      }
    });
  });
  await page.route("**/api/inventory/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    await route.fulfill({
      json: pathname.endsWith("/materials")
        ? { materials: [] }
        : pathname.endsWith("/transactions")
          ? { transactions: [] }
          : { batches: [] }
    });
  });
}

test("analytics shows inventory value and waste records returned by the history API", async ({ page }) => {
  await setUpAnalytics(page);
  await page.route("**/api/analytics/inventory-history**", async (route) => {
    await route.fulfill({ json: inventoryHistory });
  });

  await page.goto("/staff/analytics");

  await expect(page.getByRole("heading", { name: "Historical inventory value" })).toBeVisible();
  await expect(page.locator(".analytics-history-chart .recharts-dot")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Recent waste history" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Record waste" })).toHaveAttribute("href", "/staff/inventory?view=waste");
  await expect(page.locator(".analytics-waste-table")).toContainText("Salmon");
  await expect(page.locator(".analytics-waste-table")).toContainText("3 kg");
  await expect(page.locator(".analytics-waste-table")).toContainText("Spoilage");
});

test("empty inventory history can refresh and waste report errors can be retried", async ({ page }) => {
  await setUpAnalytics(page);
  let historyRequests = 0;
  await page.route("**/api/analytics/inventory-history**", async (route) => {
    historyRequests += 1;
    if (historyRequests === 1) {
      await route.fulfill({ status: 503, json: { message: "History service unavailable." } });
      return;
    }
    await route.fulfill({ json: { snapshots: [], wasteHistory: [] } });
  });

  await page.goto("/staff/analytics");
  await expect(page.getByRole("alert").filter({ hasText: "Unable to load inventory history" })).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).first().click();
  await expect(page.getByText("No inventory history for this period")).toBeVisible();
  await expect(page.getByText("No waste records", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Record waste" }).click();
  await expect(page).toHaveURL("/staff/inventory?view=waste");
  await expect(page.getByRole("button", { name: "Waste disposal" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Recent Waste & Disposal History")).toBeVisible();
  expect(historyRequests).toBe(2);
});
