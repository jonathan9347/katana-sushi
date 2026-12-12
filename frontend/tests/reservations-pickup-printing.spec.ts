import { expect, test, type Page } from "@playwright/test";
import { finishReceiptPrint } from "./printAssertions";

type PickupItem = {
  id: string;
  selling_product_id: string | null;
  name: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  selling_product: { kitchen_station: "hot" | "roll" | null } | null;
};

const rollItem: PickupItem = {
  id: "pickup-item-roll",
  selling_product_id: "roll-1",
  name: "California Roll",
  quantity: 2,
  unit_price: 100,
  total_price: 200,
  selling_product: { kitchen_station: "roll" }
};

const hotItem: PickupItem = {
  id: "pickup-item-hot",
  selling_product_id: "hot-1",
  name: "Gyozai",
  quantity: 1,
  unit_price: 150,
  total_price: 150,
  selling_product: { kitchen_station: "hot" }
};

const unassignedItem: PickupItem = {
  id: "pickup-item-unassigned",
  selling_product_id: null,
  name: "Legacy Drink",
  quantity: 1,
  unit_price: 50,
  total_price: 50,
  selling_product: null
};

async function setUpPickupPage(page: Page, initialStatus: string, items: PickupItem[]) {
  let status = initialStatus;
  const statusUpdates: string[] = [];
  await page.context().addInitScript(() => {
    localStorage.setItem("katana_token", "playwright-token");
    localStorage.setItem("katana_role", "cashier");
    localStorage.setItem("katana_user", JSON.stringify({
      id: "cashier-1",
      email: "cashier@example.test",
      name: "Test Cashier",
      role: "cashier"
    }));
    window.print = () => {
      const count = Number(localStorage.getItem("test-print-count") ?? "0") + 1;
      localStorage.setItem("test-print-count", String(count));
      window.parent.document.body.setAttribute("data-print-count", String(count));
      window.parent.document.body.setAttribute("data-print-requested", "true");
    };
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/staff/reservations/overview") {
      await route.fulfill({ json: { reservations: [] } });
      return;
    }
    if (url.pathname === "/api/staff/reservations/overview/pickup" && route.request().method() === "GET") {
      await route.fulfill({ json: { orders: [{
        order_number: "KTO-20261204-2308",
        status,
        payment_plan: "pay_at_pickup",
        payment_status: "unpaid",
        payment_method: null,
        customer_name: "Pickup Guest",
        created_at: "2026-12-04T08:00:00.000Z",
        pickup_time: "2026-12-04T10:00:00.000Z",
        ready_at: null,
        total: items.reduce((sum, item) => sum + item.total_price, 0),
        items
      }] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: { receipt_paper_size: "58mm" } } });
      return;
    }
    if (url.pathname === "/api/admin/takeout/orders/KTO-20261204-2308/status" && route.request().method() === "PATCH") {
      status = (route.request().postDataJSON() as { status: string }).status;
      statusUpdates.push(status);
      await route.fulfill({ json: { order: { order_number: "KTO-20261204-2308", status } } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/reservations?view=pickup");
  await expect(page.getByRole("heading", { name: "Upcoming pickup" })).toBeVisible();
  return { statusUpdates };
}

test("approving a pickup order asks whether to print and Not now leaves it approved", async ({ page }) => {
  const { statusUpdates } = await setUpPickupPage(page, "pending_approval", [rollItem]);
  const pickupList = page.getByRole("region", { name: "Pickup upcoming list" });

  await pickupList.getByRole("button", { name: "Approve", exact: true }).click();
  const prompt = page.getByRole("dialog", { name: "Order approved" });
  await expect(prompt).toContainText("Order approved. Print the kitchen order slips for Pickup Guest?");
  expect(statusUpdates).toEqual(["preparing"]);
  await prompt.getByRole("button", { name: "Not now" }).click();

  await expect(prompt).toHaveCount(0);
  await expect(pickupList.getByRole("button", { name: "Print slips", exact: true })).toBeVisible();
  await expect(pickupList).toContainText("Preparing");
  expect(await page.evaluate(() => localStorage.getItem("test-print-count"))).toBeNull();
});

test("approved pickup prints a single Roll slip with reference, customer, pickup time and payment note", async ({ page }) => {
  await setUpPickupPage(page, "pending_approval", [rollItem]);
  const pickupList = page.getByRole("region", { name: "Pickup upcoming list" });
  await pickupList.getByRole("button", { name: "Approve", exact: true }).click();
  const prompt = page.getByRole("dialog", { name: "Order approved" });
  await prompt.getByRole("button", { name: "Print slips" }).click();

  const frame = page.locator('iframe[data-receipt-print-frame="true"][title="Order KTO-20261204-2308"]');
  await expect(frame).toHaveCount(1);
  const slip = page.frameLocator('iframe[data-receipt-print-frame="true"][title="Order KTO-20261204-2308"]');
  await expect(slip.locator(".order-details .details-line")).toContainText("Pickup · Roll · Test Cashier");
  await expect(slip.locator(".slip-pair")).toHaveCount(0);
  await expect(slip.locator(".pickup-time-block")).toHaveCount(0);
  await expect(slip.locator(".order-details")).toContainText("Dec 4, 2026");
  await expect(slip.locator("body")).not.toContainText("KTO-20261204-2308");
  await expect(slip.locator("body")).toContainText("Pickup Guest");
  await expect(slip.locator("body")).toContainText("Pay at counter");
  await expect(slip.locator(".item-quantity")).toContainText("2x");
  await expect(slip.locator(".item-name")).toContainText("California Roll");
  await expect(page.locator("body")).toHaveAttribute("data-print-count", "1");

  await finishReceiptPrint(page);
  await expect(page.getByText("Order slip printed", { exact: true })).toBeVisible();
});

test("Print slips is available from the approved pickup row and order drawer", async ({ page }) => {
  await setUpPickupPage(page, "confirmed", [rollItem]);
  const pickupList = page.getByRole("region", { name: "Pickup upcoming list" });
  await expect(pickupList.getByRole("button", { name: "Print slips", exact: true })).toBeVisible();

  await pickupList.getByText("Pickup Guest", { exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Pickup order" });
  await expect(drawer.getByRole("button", { name: "Print slips", exact: true })).toBeVisible();
  await drawer.getByRole("button", { name: "Print slips", exact: true }).click();
  const frame = page.locator('iframe[data-receipt-print-frame="true"][title="Order KTO-20261204-2308"]');
  await expect(frame).toHaveCount(1);
  await finishReceiptPrint(page);
});

test("pickup with Hot and Roll items prints two slips in one job", async ({ page }) => {
  await setUpPickupPage(page, "pending_approval", [hotItem, rollItem]);
  const pickupList = page.getByRole("region", { name: "Pickup upcoming list" });
  await pickupList.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("dialog", { name: "Order approved" }).getByRole("button", { name: "Print slips" }).click();

  const slip = page.frameLocator('iframe[data-receipt-print-frame="true"][title="Order KTO-20261204-2308"]');
  await expect(slip.locator(".receipt-page")).toHaveCount(2);
  const detailLines = slip.locator(".order-details .details-line");
  await expect(detailLines).toHaveCount(2);
  await expect(detailLines.nth(0)).toContainText("Pickup · Hot · Test Cashier");
  await expect(detailLines.nth(1)).toContainText("Pickup · Roll · Test Cashier");
  await expect(slip.locator(".slip-pair")).toHaveCount(0);
  await expect(slip.locator("body")).not.toContainText("KTO-20261204-2308");
  await expect(page.locator("body")).toHaveAttribute("data-print-count", "1");
  await finishReceiptPrint(page);
});

test("pickup item without a station prints NO STATION SET and warns staff", async ({ page }) => {
  await setUpPickupPage(page, "confirmed", [unassignedItem]);
  const pickupList = page.getByRole("region", { name: "Pickup upcoming list" });
  await pickupList.getByRole("button", { name: "Print slips", exact: true }).click();

  const slip = page.frameLocator('iframe[data-receipt-print-frame="true"][title="Order KTO-20261204-2308"]');
  await expect(slip.locator(".order-details .details-line")).toContainText("Unassigned");
  await expect(slip.locator("body")).toContainText("Legacy Drink");
  await expect(page.getByRole("alert")).toContainText("no kitchen station");
  await finishReceiptPrint(page);
});

test("declining a pickup order does not show the print prompt", async ({ page }) => {
  const { statusUpdates } = await setUpPickupPage(page, "pending_approval", [rollItem]);
  const pickupList = page.getByRole("region", { name: "Pickup upcoming list" });
  await pickupList.getByRole("button", { name: "Decline", exact: true }).click();

  await expect(page.getByRole("dialog", { name: "Order approved" })).toHaveCount(0);
  expect(statusUpdates).toEqual(["declined"]);
  await expect(pickupList.getByText("Pickup Guest")).toHaveCount(0);
});
