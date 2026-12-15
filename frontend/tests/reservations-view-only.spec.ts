import { expect, test } from "@playwright/test";

test("unified reservations page lists all three views and keeps pickup actions", async ({ page }) => {
  await page.addInitScript(() => {
    const role = localStorage.getItem("test-role") ?? "receptionist";
    localStorage.setItem("katana_token", "playwright-token");
    localStorage.setItem("katana_role", role);
    localStorage.setItem("katana_user", JSON.stringify({
      id: `${role}-1`,
      email: `${role}@example.test`,
      name: `Test ${role}`,
      role
    }));
  });

  const date = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  let pickupStatus = "pending_approval";
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/staff/reservations/overview") {
      await route.fulfill({
        json: {
          reservations: [{
            id: "reservation-1",
            type: "dine_in",
            reference: "KTN-DINE-TEST",
            customer_name: "Test Guest",
            date,
            time: "18:00",
            guests: 4,
            status: "confirmed",
            late_alert: true,
            reservation_type: "dine_in",
            table_numbers: [2, 5]
          }, {
            id: "reservation-2",
            type: "dine_in",
            reference: "KTN-DINE-NOT-LATE",
            customer_name: "On-time Guest",
            date,
            time: "18:30",
            guests: 2,
            status: "approved",
            late_alert: false,
            reservation_type: "dine_in",
            table_numbers: [3]
          }, {
            id: "catering-1",
            type: "catering",
            reference: "CAT-TEST",
            customer_name: "Catering Guest",
            date,
            time: "17:00",
            guests: 20,
            status: "confirmed",
            table_numbers: [],
            package_name: "Party Set"
          }]
        }
      });
      return;
    }
    if (url.pathname === "/api/staff/reservations/overview/pickup" && route.request().method() === "GET") {
      await route.fulfill({
        json: {
          orders: [{
            order_number: "PICKUP-TEST",
            status: pickupStatus,
            payment_plan: "pay_at_pickup",
            payment_status: "unpaid",
            payment_method: null,
            customer_name: "Pickup Guest",
            customer_phone: "09123456789",
            created_at: date,
            ready_at: pickupStatus === "ready" ? date : null,
            total: 250,
            items: [{ name: "Salmon Roll", quantity: 2, total_price: 250 }]
          }]
        }
      });
      return;
    }
    if (url.pathname === "/api/admin/takeout/orders/PICKUP-TEST/status" && route.request().method() === "PATCH") {
      pickupStatus = (route.request().postDataJSON() as { status: string }).status;
      await route.fulfill({ json: { order: { order_number: "PICKUP-TEST", status: pickupStatus } } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/reservations");

  await expect(page.getByRole("heading", { name: "Upcoming tables" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Reservations" })).toBeVisible();
  await expect(page.getByText("Test Guest")).toBeVisible();
  await expect(page.getByText("Tables: 2, 5")).toBeVisible();
  const lateAlert = page.getByRole("status").filter({ hasText: "Late arrival alert" });
  await expect(lateAlert).toBeVisible();
  await expect(lateAlert).toHaveCount(1);
  const onTimeReservation = page.locator("li").filter({ hasText: "On-time Guest" });
  await expect(onTimeReservation.getByRole("status")).toHaveCount(0);

  const reservationSearch = page.getByLabel("Search reservations");
  await reservationSearch.fill("ktn dine test");
  await expect(page.getByText("Test Guest")).toBeVisible();
  await expect(page.getByText("On-time Guest")).toHaveCount(0);
  await reservationSearch.fill("");

  const reservationsList = page.getByRole("region", { name: "Tables upcoming list" });
  await expect(reservationsList.getByRole("button", { name: "Dismiss ready notification" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Catering" })).toHaveCount(0);

  await page.getByRole("button", { name: "Pickup" }).click();
  await expect(page).toHaveURL(/view=pickup/);
  await expect(page.getByRole("heading", { name: "Upcoming pickup" })).toBeVisible();
  await expect(page.getByText("Pickup Guest")).toBeVisible();
  await expect(page.getByRole("button", { name: /approve|start preparing|mark ready/i })).toHaveCount(0);

  await page.evaluate(() => {
    localStorage.setItem("test-role", "cashier");
    localStorage.setItem("katana_role", "cashier");
    localStorage.setItem("katana_user", JSON.stringify({
      id: "cashier-1",
      email: "cashier@example.test",
      name: "Test Cashier",
      role: "cashier"
    }));
  });
  await page.reload();
  await expect(page.getByText("Pickup Guest")).toBeVisible();
  await expect(page.getByRole("button", { name: "Decline", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  const approvalPrompt = page.getByRole("dialog", { name: "Order approved" });
  await expect(approvalPrompt).toContainText("Order approved. Print the kitchen order slips for Pickup Guest?");
  await approvalPrompt.getByRole("button", { name: "Not now" }).click();
  await expect(approvalPrompt).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark ready", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Mark ready", exact: true }).click();
  await expect(page.getByText("Ready for pickup", { exact: true })).toBeVisible();
  await expect(page.getByText(/Pickup Time:/)).toBeVisible();

  await page.evaluate(() => {
    localStorage.setItem("test-role", "admin");
    localStorage.setItem("katana_role", "admin");
    localStorage.setItem("katana_user", JSON.stringify({
      id: "admin-1",
      email: "admin@example.test",
      name: "Test Admin",
      role: "admin"
    }));
  });
  await page.reload();
  await page.getByRole("navigation", { name: "Reservation views" })
    .getByRole("button", { name: /^Catering/ })
    .click();
  await expect(page.getByRole("heading", { name: "Upcoming catering" })).toBeVisible();
  await expect(page.getByText("Catering Guest")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open actions" })).toHaveCount(0);
  await expect(page.getByText("Package total:", { exact: true })).toHaveCount(0);
  await page.locator("li").filter({ hasText: "Catering Guest" }).click();
  await expect(page.getByRole("dialog", { name: /Catering booking/i })).toBeVisible();
  await page.getByRole("button", { name: "Close details" }).click();

  await page.getByRole("button", { name: "Calendar" }).click();
  await expect(page.getByRole("dialog", { name: "Reservation calendar" })).toBeVisible();

  await page.getByRole("button", { name: "Close calendar" }).click();
  await page.goto("/staff/catering");
  await expect(page.getByRole("heading", { name: "Catering operations" })).toBeVisible();

  await page.goto("/staff/takeout");
  await expect(page.getByRole("heading", { name: "Upcoming pickup" })).toBeVisible();
});
