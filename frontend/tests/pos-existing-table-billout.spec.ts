import { expect, test } from "@playwright/test";
import { expectReceiptPrint, finishReceiptPrint } from "./printAssertions";

const product = {
  id: "sushi-1",
  name: "Sushi Set",
  category: "Sushi",
  price: 1000,
  is_available: true,
  available_stock: 20,
  cart_compatibility: {
    a_la_carte: { allowed: true, classification: "a_la_carte_only" },
    unlimited: { allowed: true, classification: "a_la_carte_only" }
  }
};

function activeSession(unlimitedSessions: Array<Record<string, unknown>> = []) {
  return {
    id: "session-1",
    status: "active",
    bill_printed_at: null as string | null,
    bill_printed_guest_count: null as number | null,
    bill_printed_senior_pwd_count: null as number | null,
    table_id: "table-4",
    table: { id: "table-4", table_number: 4, capacity: 10 },
    guests: Array.from({ length: 10 }, (_, index) => ({ id: `guest-${index + 1}` })),
    orders: [] as Array<{
      status: string;
      order_type?: string;
      items: Array<{
        id?: string;
        name_snapshot?: string;
        quantity?: number;
        unit_price?: number;
        total_price: number;
        order_type?: string;
      }>;
    }>,
    unlimited_sessions: unlimitedSessions
  };
}

async function signIn(page: import("@playwright/test").Page, role: "admin" | "cashier" = "cashier") {
  await page.context().addInitScript((storedRole) => {
    localStorage.setItem("katana_token", "playwright-token");
    localStorage.setItem("katana_role", storedRole);
    localStorage.setItem("katana_user", JSON.stringify({
      id: "cashier-1",
      email: "cashier@example.test",
      name: "Test Cashier",
      role: storedRole
    }));
    window.print = () => {
      window.parent.document.body.setAttribute("data-print-requested", "true");
    };
  }, role);
}

async function printBillAndContinue(
  page: import("@playwright/test").Page,
  billDialog: import("@playwright/test").Locator,
  beforeContinue?: () => void
) {
  await billDialog.getByRole("button", { name: "Print Bill", exact: true }).click();
  const popup = await expectReceiptPrint(page, "Bill slip, table 4");
  const content = await popup.locator("body").innerText();
  beforeContinue?.();
  await finishReceiptPrint(page);
  await expect(page.getByRole("status").filter({ hasText: "Bill printed" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Checkout Table 4" })).toBeVisible();
  return content;
}

function printedAmount(text: string | null, label: string) {
  const lines = text?.split("\n") ?? [];
  const labelIndex = lines.findIndex((candidate) => candidate.includes(label));
  if (labelIndex < 0) throw new Error(`Missing printed amount for ${label}`);
  const amount = lines.slice(labelIndex).join(" ").match(/PHP ([\d,]+\.\d{2})/)?.[1];
  if (!amount) throw new Error(`Missing printed amount for ${label}`);
  return Number(amount.replace(/,/g, ""));
}

test("existing table order can be committed, previewed with Senior/PWD discount, and billed out", async ({ page }) => {
  let currentSession: ReturnType<typeof activeSession> | null = activeSession();
  let requestPhase = "initial-pos";
  const requestMetrics: Array<{ phase: string; key: string; durationMs: number }> = [];
  const requestStarts = new Map<import("@playwright/test").Request, { phase: string; key: string; startedAt: number }>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/")) return;
    requestStarts.set(request, {
      phase: requestPhase,
      key: `${request.method()} ${url.pathname}`,
      startedAt: Date.now()
    });
  });
  page.on("requestfinished", (request) => {
    const started = requestStarts.get(request);
    if (!started) return;
    requestMetrics.push({ ...started, durationMs: Date.now() - started.startedAt });
    requestStarts.delete(request);
  });
  const reportRequestMetrics = (phase: string) => {
    const records = requestMetrics.filter((metric) => metric.phase === phase);
    const counts = Object.fromEntries(
      [...new Set(records.map((metric) => metric.key))]
        .sort()
        .map((key) => [key, records.filter((metric) => metric.key === key).length])
    );
    const timings = records.map((metric) => metric.durationMs).sort((left, right) => left - right);
    console.log(JSON.stringify({
      posRequestMetrics: phase,
      counts,
      medianBrowserMs: timings.length
        ? timings[Math.floor(timings.length / 2)]
        : 0
    }));
  };
  let confirmationCount = 0;
  let checkoutBody: Record<string, unknown> | null = null;
  let releaseCheckout = () => {};
  const checkoutGate = new Promise<void>((resolve) => {
    releaseCheckout = resolve;
  });
  let checkoutStartedResolve = () => {};
  const checkoutStarted = new Promise<void>((resolve) => {
    checkoutStartedResolve = resolve;
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: [product] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: { restaurant_name: "Katana", receipt_footer: "Thank you" } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4",
        table_number: 4,
        capacity: 10,
        status: "occupied",
        linked_to_table_id: null,
        unavailable_reason: null,
        active_session: { id: "session-1", guests: Array.from({ length: 10 }, (_, index) => ({ id: `guest-${index + 1}` })) }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: currentSession ? [currentSession] : [] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/confirm-order") {
      confirmationCount += 1;
      if (currentSession) {
        currentSession.orders = [{ status: "committed", items: [{ total_price: 1000 }] }];
      }
      await route.fulfill({
        status: 201,
        json: {
          replayed: false,
          order: {
            id: "order-1",
            dining_session_id: "session-1",
            order_number: "DO-001",
            table_number_snapshot: 4,
            created_at: "2026-10-20T12:00:00.000Z",
            items: [{ id: "line-1", name_snapshot: "Sushi Set", quantity: 1, unit_price: 1000, total_price: 1000 }]
          }
        }
      });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/checkout-preview") {
      const seniorPwdCount = Number(url.searchParams.get("seniorPwdCount"));
      const discountAmount = seniorPwdCount * 20;
      await route.fulfill({
        json: {
          session_id: "session-1",
          table_number: 4,
          guest_count: Number(url.searchParams.get("guestCount")),
          a_la_carte_lines: [{ name: "Sushi Set", quantity: 1, unit_price: 1000, total_price: 1000 }],
          unlimited_order_lines: [],
          unlimited_lines: [],
          leftover_lines: [],
          subtotal: 1000,
          unlimited_amount: 0,
          leftover_amount: 0,
          discount_base_snapshot: 1000,
          discount_rate_snapshot: 0.2,
          discounted_guest_count: seniorPwdCount,
          discount_amount: discountAmount,
          total: 1000 - discountAmount
        }
      });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/bill-printed") {
      const body = route.request().postDataJSON() as Record<string, number>;
      await route.fulfill({
        json: {
          session: {
            bill_printed_at: new Date().toISOString(),
            bill_printed_guest_count: body.guestCount,
            bill_printed_senior_pwd_count: body.seniorPwdCount
          }
        }
      });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/checkout") {
      checkoutBody = route.request().postDataJSON() as Record<string, unknown>;
      currentSession = null;
      checkoutStartedResolve();
      await checkoutGate;
      await route.fulfill({
        status: 201,
        json: {
          replayed: false,
          transaction: {
            id: "transaction-1",
            transaction_number: "POS-001",
            transaction_type: "dine_in",
            subtotal: 1000,
            tax: 0,
            total: 940,
            payment_method: "cash",
            cash_received: 1000,
            change_due: 60,
            created_at: "2026-10-20T12:30:00.000Z",
            items: [{ quantity: 1, unit_price: 1000, total_price: 1000, selling_product: { name: "Sushi Set" } }],
            charges: []
          }
        }
      });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/staff/pos");
  const workspace = page.locator(".pos-order-workspace");
  const pageHeader = workspace.locator(":scope > header");
  await expect(pageHeader).toHaveCount(1);
  await expect(pageHeader).toHaveCSS("position", "static");
  reportRequestMetrics("initial-pos");
  requestPhase = "table-board";
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  reportRequestMetrics("table-board");
  const orderBuilder = page.getByRole("region", { name: "POS order builder" });
  const cartPanel = page.getByTestId("pos-cart-panel");
  await expect(cartPanel).toHaveCSS("position", "static");
  const cartHeight = await cartPanel.evaluate((element) => element.getBoundingClientRect().height);
  const viewportHeight = await page.evaluate(() => window.innerHeight);
  expect(cartHeight).toBeLessThan(viewportHeight - 32);
  expect(cartHeight).toBeGreaterThan(400);
  const pageLayout = await page.evaluate(() => ({
    documentHeight: document.documentElement.scrollHeight,
    viewportHeight: window.innerHeight,
    cartBottom: document.querySelector<HTMLElement>('[data-testid="pos-cart-panel"]')?.getBoundingClientRect().bottom ?? 0
  }));
  expect(pageLayout.documentHeight).toBeLessThanOrEqual(pageLayout.viewportHeight);
  expect(Math.abs(pageLayout.cartBottom - (pageLayout.viewportHeight - 24))).toBeLessThanOrEqual(1);
  await expect(orderBuilder.getByRole("button", { name: "Checkout" })).toHaveCount(0);
  await expect(orderBuilder.getByText(/checkout/i)).toHaveCount(0);
  await page.getByRole("button", { name: /Sushi Set Sushi/ }).click();
  await expect(cartPanel.locator(".pos-cart-line-name")).toHaveText("Sushi Set");
  await expect(cartPanel.locator(".pos-quantity-stepper")).toContainText("1");
  await expect(cartPanel.locator(".pos-cart-line-name")).toHaveCSS("white-space", "nowrap");
  await cartPanel.getByRole("button", { name: "Remove Sushi Set" }).click();
  await expect(cartPanel).toContainText("Your cart is empty");

  await expect(orderBuilder.getByRole("button", { name: "Open Table 4 session" })).toHaveCount(0);
  await expect(orderBuilder.getByRole("button", { name: "Print bill", exact: true })).toBeDisabled();
  await orderBuilder.getByRole("button", { name: /Sushi Set Sushi/ }).click();
  await expect(orderBuilder.getByRole("button", { name: "Confirm and print", exact: true })).toBeVisible();
  await cartPanel.getByRole("button", { name: "Remove Sushi Set" }).click();
  await expect(orderBuilder.getByRole("button", { name: "Print bill", exact: true })).toBeDisabled();
  await orderBuilder.getByRole("button", { name: /Sushi Set Sushi/ }).click();

  requestPhase = "confirm-order";
  await orderBuilder.getByRole("button", { name: "Confirm and print", exact: true }).click();
  const slip = await expectReceiptPrint(page, "Order DO-001");
  await expect(slip.locator("body")).toContainText("DO-001");
  await expect(slip.locator("body")).toContainText("TABLE 4");
  await expect(slip.locator("body")).toContainText("Sushi Set");
  await expect(slip.locator("body")).toContainText("ORDER SLIP");
  await expect(slip.locator("body")).toContainText("NOT A RECEIPT");
  await expect(slip.locator("body")).toContainText("Test Cashier");
  await expect(slip.locator("body")).toContainText("Table total so far");
  await expect(slip.locator("body")).not.toContainText(/address|\bTIN\b|official receipt|\binvoice\b/i);
  await finishReceiptPrint(page);
  await expect(page.getByRole("status").filter({ hasText: "Order slip printed" })).toBeVisible();
  reportRequestMetrics("confirm-order");
  expect(confirmationCount).toBe(1);

  requestPhase = "bill-and-checkout";
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  await expect(orderBuilder.getByRole("button", { name: "Open Table 4 session" })).toHaveCount(0);
  await expect(orderBuilder.getByRole("button", { name: "Print bill", exact: true })).toBeEnabled();
  await orderBuilder.getByRole("button", { name: "Print bill", exact: true }).click();
  const billOut = page.getByRole("dialog", { name: "Print Bill Table 4" });
  await expect(billOut.getByLabel("Bill-out guest count")).toHaveCount(0);
  await expect(billOut.getByLabel("Senior/PWD guest count")).toHaveCount(0);
  await expect(billOut.getByRole("group", { name: "Bill-out payment method" })).toHaveCount(0);
  await billOut.getByRole("button", { name: "Apply Discount" }).click();
  await billOut.getByLabel("Bill-out guest count").fill("10");
  await billOut.getByLabel("Senior/PWD guest count").fill("3");
  await expect(billOut).toContainText("Senior/PWD discount (3 guests × 20% of PHP 1,000.00 a-la-carte total)");
  await expect(billOut).toContainText("PHP 940.00");

  const billSlipText = await printBillAndContinue(page, billOut, () => {
    expect(checkoutBody).toBeNull();
  });
  const checkout = page.getByRole("dialog", { name: "Checkout Table 4" });
  const paymentMethods = checkout.getByRole("group", { name: "Bill-out payment method" });
  await expect(paymentMethods.getByRole("button", { name: "Cash", exact: true })).toBeVisible();
  await expect(paymentMethods.getByRole("button", { name: "GCash", exact: true })).toBeVisible();
  await expect(paymentMethods.getByRole("button", { name: "BPI", exact: true })).toBeVisible();
  await checkout.getByRole("button", { name: "PHP 1,000", exact: true }).click();
  await expect(checkout.getByLabel("Bill-out cash received")).toHaveValue("1000.00");
  await expect(checkout).toContainText("Change: PHP 60.00");

  await checkout.getByLabel("Bill-out cash received").press("Enter");
  await checkoutStarted;
  expect(billSlipText).toContain("BILL SLIP");
  expect(billSlipText).toContain("NOT A RECEIPT");
  expect(billSlipText).toContain("TOTAL TO PAY");
  expect(billSlipText).toContain("PHP 940.00");
  expect(billSlipText).not.toContain("Payment:");
  expect(billSlipText).not.toMatch(/address|\bTIN\b|\binvoice\b/i);
  expect(billSlipText).toContain("This is not an official receipt.");
  await expect(page.locator('iframe[data-receipt-print-frame="true"]')).toHaveCount(0);
  releaseCheckout();
  const receipt = await expectReceiptPrint(page, "Receipt POS-001");
  await expect(page.getByRole("status").filter({ hasText: "Payment complete, Table 4 is free" })).toBeVisible();
  await expect(receipt.locator("body")).toContainText("POS-001");
  await expect(receipt.locator("body")).toContainText("PAID");
  await expect(receipt.locator("body")).toContainText("Thank you");
  await expect(receipt.locator("body")).toContainText("TOTAL PAID");
  await expect(receipt.locator("body")).not.toContainText(/address|\bTIN\b|official receipt|\binvoice\b/i);
  const billSlipTotal = printedAmount(billSlipText, "TOTAL TO PAY");
  const receiptTotal = printedAmount(await receipt.locator("body").innerText(), "TOTAL PAID");
  expect(billSlipTotal).toBe(receiptTotal);
  expect(receiptTotal).toBe(940);
  await finishReceiptPrint(page);
  reportRequestMetrics("bill-and-checkout");
  expect(checkoutBody).not.toBeNull();
  expect(Number((checkoutBody as Record<string, unknown> | null)?.cashReceived)).toBe(1000);
  expect(Number((checkoutBody as Record<string, unknown> | null)?.seniorPwdCount)).toBe(3);
  expect(checkoutBody).toMatchObject({
    guestCount: 10,
    seniorPwdCount: 3,
    paymentMethod: "cash",
    cashReceived: 1000
  });
  await expect(orderBuilder.getByRole("button", { name: "Print Bill" })).toHaveCount(0);
});

test("table polling runs while visible and pauses while a table dialog is open", async ({ page }) => {
  test.setTimeout(60_000);
  const counts = new Map<string, number>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/pos/dining/") && url.pathname !== "/api/products") return;
    const key = `${request.method()} ${url.pathname}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  await signIn(page, "admin");
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: [product] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: { restaurant_name: "Katana", receipt_footer: "Thank you" } } });
      return;
    }
    if (url.pathname === "/api/admin/unlimited/settings") {
      await route.fulfill({ json: { settings: { price_per_person: 500, extension_minutes: 30 } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4",
        table_number: 4,
        capacity: 10,
        status: "occupied",
        linked_to_table_id: null,
        unavailable_reason: null,
        active_session: { id: "session-1", guests: [] }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions") {
      await route.fulfill({ json: { sessions: [] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/upcoming-reservations") {
      await route.fulfill({ json: { reservations: [] } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await expect(page.getByRole("button", { name: "Select Table 4, Occupied" })).toBeVisible();
  const boardCounts = () => Object.fromEntries(counts);
  const initialCounts = boardCounts();
  await page.waitForTimeout(16_000);
  const pollingCounts = boardCounts();
  for (const endpoint of [
    "GET /api/pos/dining/tables",
    "GET /api/pos/dining/sessions",
    "GET /api/pos/dining/upcoming-reservations"
  ]) {
    expect(pollingCounts[endpoint]).toBeGreaterThan(initialCounts[endpoint] ?? 0);
  }
  expect(pollingCounts["GET /api/products"]).toBe(initialCounts["GET /api/products"]);
  console.log(JSON.stringify({ posRequestMetrics: "visible-table-poll", counts: pollingCounts }));

  await page.getByRole("button", { name: "Add table", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Add table" })).toBeVisible();
  await page.waitForTimeout(12_500);
  expect(boardCounts()).toEqual(pollingCounts);
});

test("printed bill resumes checkout after reselection and a new confirmed order clears the snapshot", async ({ page }) => {
  const currentSession = activeSession();
  currentSession.orders = [{
    status: "committed",
    order_type: "ala_carte",
    items: [{ id: "line-existing", name_snapshot: "Sushi Set", quantity: 1, unit_price: 1000, total_price: 1000 }]
  }];
  let billPrintBody: Record<string, unknown> | null = null;
  let confirmationCount = 0;

  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: [product] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: { receipt_paper_size: "58mm" } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4",
        table_number: 4,
        capacity: 10,
        status: "occupied",
        linked_to_table_id: null,
        unavailable_reason: null,
        active_session: {
          id: "session-1",
          guests: currentSession.guests,
          bill_printed_at: currentSession.bill_printed_at,
          bill_printed_guest_count: currentSession.bill_printed_guest_count,
          bill_printed_senior_pwd_count: currentSession.bill_printed_senior_pwd_count,
          orders: currentSession.orders.map((order) => ({
            order_type: order.order_type ?? "ala_carte",
            items: order.items.map((item) => ({ unit_price: item.unit_price ?? 1000 }))
          })),
          unlimited_sessions: []
        }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: [currentSession] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/checkout-preview") {
      const seniorPwdCount = Number(url.searchParams.get("seniorPwdCount"));
      await route.fulfill({ json: {
        session_id: "session-1",
        table_number: 4,
        guest_count: Number(url.searchParams.get("guestCount")),
        a_la_carte_lines: [{ name: "Sushi Set", quantity: 1, unit_price: 1000, total_price: 1000 }],
        unlimited_order_lines: [],
        unlimited_lines: [],
        leftover_lines: [],
        subtotal: 1000,
        unlimited_amount: 0,
        leftover_amount: 0,
        discount_base_snapshot: 1000,
        discount_rate_snapshot: 0.2,
        discounted_guest_count: seniorPwdCount,
        discount_amount: seniorPwdCount * 20,
        total: 1000 - seniorPwdCount * 20
      } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/bill-printed") {
      billPrintBody = route.request().postDataJSON() as Record<string, unknown>;
      currentSession.bill_printed_at = new Date().toISOString();
      currentSession.bill_printed_guest_count = Number(billPrintBody.guestCount);
      currentSession.bill_printed_senior_pwd_count = Number(billPrintBody.seniorPwdCount);
      await route.fulfill({ json: { session: currentSession } });
      return;
    }
    if (url.pathname === "/api/pos/dining/confirm-order") {
      confirmationCount += 1;
      currentSession.orders.push({
        status: "committed",
        order_type: "ala_carte",
        items: [{ id: "line-new", name_snapshot: "Sushi Set", quantity: 1, unit_price: 1000, total_price: 1000 }]
      });
      currentSession.bill_printed_at = null;
      currentSession.bill_printed_guest_count = null;
      currentSession.bill_printed_senior_pwd_count = null;
      await route.fulfill({
        status: 201,
        json: {
          replayed: false,
          order: {
            id: "order-new",
            dining_session_id: "session-1",
            order_number: "DO-NEW",
            table_number_snapshot: 4,
            created_at: "2026-10-20T12:00:00.000Z",
            items: [{ id: "line-new", name_snapshot: "Sushi Set", quantity: 1, unit_price: 1000, total_price: 1000 }]
          }
        }
      });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  const builder = page.getByRole("region", { name: "POS order builder" });
  await builder.getByRole("button", { name: "Print bill", exact: true }).click();
  const billOut = page.getByRole("dialog", { name: "Print Bill Table 4" });
  await printBillAndContinue(page, billOut);
  expect(billPrintBody).toMatchObject({ guestCount: 10, seniorPwdCount: 0, billTotal: 1000 });

  let checkout = page.getByRole("dialog", { name: "Checkout Table 4" });
  await expect(checkout.getByRole("button", { name: "Reprint bill" })).toBeVisible();
  await checkout.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  checkout = page.getByRole("dialog", { name: "Checkout Table 4" });
  await expect(checkout.getByRole("button", { name: "Reprint bill" })).toBeVisible();
  await expect(checkout.getByRole("button", { name: "Print Bill", exact: true })).toHaveCount(0);
  await checkout.getByRole("button", { name: "Close dialog" }).click();

  await builder.getByRole("button", { name: /Sushi Set Sushi/ }).click();
  await builder.getByRole("button", { name: "Confirm and print", exact: true }).click();
  const orderSlip = await expectReceiptPrint(page, "Order DO-NEW");
  await expect(orderSlip.locator("body")).toContainText("Sushi Set");
  await finishReceiptPrint(page);
  await expect(page.getByRole("status").filter({ hasText: "Order slip printed" })).toBeVisible();
  expect(confirmationCount).toBe(1);

  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  await expect(page.getByRole("dialog", { name: "Checkout Table 4" })).toHaveCount(0);
  await expect(builder.getByRole("button", { name: "Print bill", exact: true })).toBeEnabled();
});

test("bill-out warns when the charged total differs from the printed preview", async ({ page }) => {
  const session = activeSession();
  let checkoutCalls = 0;
  session.orders = [{ status: "committed", items: [{ total_price: 100 }] }];
  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: [] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: { receipt_paper_size: "58mm" } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4",
        table_number: 4,
        capacity: 10,
        status: "occupied",
        linked_to_table_id: null,
        unavailable_reason: null,
        active_session: { id: "session-1", guests: session.guests }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: [session] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/checkout-preview") {
      await route.fulfill({ json: {
        session_id: "session-1",
        table_number: 4,
        guest_count: 10,
        a_la_carte_lines: [{ name: "Sushi Set", quantity: 1, unit_price: 100, total_price: 100 }],
        unlimited_order_lines: [],
        unlimited_lines: [],
        leftover_lines: [],
        subtotal: 100,
        unlimited_amount: 0,
        leftover_amount: 0,
        discount_base_snapshot: 100,
        discount_rate_snapshot: 0.2,
        discounted_guest_count: 0,
        discount_amount: 0,
        total: 100
      } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/checkout") {
      checkoutCalls += 1;
      await route.fulfill({ status: 201, json: { transaction: {
        id: "transaction-2",
        transaction_number: "POS-MISMATCH-001",
        transaction_type: "dine_in",
        subtotal: 100,
        tax: 0,
        total: 99,
        payment_method: "cash",
        cash_received: 100,
        change_due: 1,
        created_at: "2026-10-20T12:30:00.000Z",
        items: [{ quantity: 1, unit_price: 100, total_price: 100, selling_product: { name: "Sushi Set" } }],
        charges: []
      } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/bill-printed") {
      const body = route.request().postDataJSON() as Record<string, number>;
      await route.fulfill({
        json: {
          session: {
            bill_printed_at: new Date().toISOString(),
            bill_printed_guest_count: body.guestCount,
            bill_printed_senior_pwd_count: body.seniorPwdCount
          }
        }
      });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  await page.getByRole("region", { name: "POS order builder" })
    .getByRole("button", { name: "Print bill", exact: true }).click();
  const billOut = page.getByRole("dialog", { name: "Print Bill Table 4" });
  await printBillAndContinue(page, billOut);
  const checkout = page.getByRole("dialog", { name: "Checkout Table 4" });
  const cashInput = checkout.getByLabel("Bill-out cash received");
  await page.setViewportSize({ width: 800, height: 600 });
  await cashInput.fill("99");
  await cashInput.press("Enter");
  await expect(cashInput).not.toBeFocused();
  await expect(cashInput).toBeInViewport();
  await expect(checkout.getByRole("button", { name: "Complete Payment" })).toBeInViewport();
  expect(checkoutCalls).toBe(0);
  await cashInput.fill("100");
  await cashInput.press("Enter");
  const receipt = await expectReceiptPrint(page, "Receipt POS-MISMATCH-001");
  await expect(receipt.locator("body")).toContainText("POS-MISMATCH-001");
  await finishReceiptPrint(page);
  expect(checkoutCalls).toBe(1);
  await expect(page.getByText("Bill slip total PHP 100.00 differs from charged total PHP 99.00")).toBeVisible();
});

test("Unlimited-only table bill out does not offer a discount", async ({ page }) => {
  const session = activeSession([{
    id: "unlimited-1",
    status: "completed",
    pax_count: 10,
    price_per_pax: 700
  }]);

  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4",
        table_number: 4,
        capacity: 10,
        status: "occupied",
        linked_to_table_id: null,
        unavailable_reason: null,
        active_session: { id: "session-1", guests: session.guests }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: [session] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/checkout-preview") {
      await route.fulfill({ json: {
        session_id: "session-1",
        table_number: 4,
        guest_count: 10,
        a_la_carte_lines: [],
        unlimited_order_lines: [],
        unlimited_lines: [],
        leftover_lines: [],
        subtotal: 7000,
        discount_base_snapshot: 0,
        discount_rate_snapshot: 0.2,
        discounted_guest_count: 0,
        discount_amount: 0,
        total: 7000
      } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  await page.getByRole("button", { name: "Open Table 4 session" }).click();
  await page.getByRole("dialog", { name: "Table 4 session" }).getByRole("button", { name: "Print Bill", exact: true }).click();

  const billOut = page.getByRole("dialog", { name: "Print Bill Table 4" });
  await expect(billOut.getByText("PHP 7,000.00").first()).toBeVisible();
  await expect(billOut.getByRole("button", { name: "Apply Discount" })).toHaveCount(0);
  await expect(billOut.getByLabel("Bill-out guest count")).toHaveCount(0);
  await expect(billOut.getByLabel("Senior/PWD guest count")).toHaveCount(0);
});

test("Mixed Unlimited and a-la-carte table bill out offers a discount on the a-la-carte portion", async ({ page }) => {
  const session = activeSession([{
    id: "unlimited-1",
    status: "completed",
    pax_count: 10,
    price_per_pax: 700
  }]);

  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4",
        table_number: 4,
        capacity: 10,
        status: "occupied",
        linked_to_table_id: null,
        unavailable_reason: null,
        active_session: { id: "session-1", guests: session.guests }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: [session] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/checkout-preview") {
      const seniorPwdCount = Number(url.searchParams.get("seniorPwdCount"));
      const discountAmount = seniorPwdCount * 20;
      await route.fulfill({ json: {
        session_id: "session-1",
        table_number: 4,
        guest_count: 10,
        a_la_carte_lines: [{ name: "Sushi Set", quantity: 1, unit_price: 1000, total_price: 1000 }],
        unlimited_order_lines: [{ name: "Iced Tea", quantity: 1, unit_price: 200, total_price: 200 }],
        unlimited_lines: [{ name: "Unlimited package", quantity: 10, unit_price: 700, total_price: 7000 }],
        leftover_lines: [],
        subtotal: 8200,
        discount_base_snapshot: 1000,
        discount_rate_snapshot: 0.2,
        discounted_guest_count: seniorPwdCount,
        discount_amount: discountAmount,
        total: 8200 - discountAmount
      } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  await page.getByRole("button", { name: "Open Table 4 session" }).click();
  await page.getByRole("dialog", { name: "Table 4 session" }).getByRole("button", { name: "Print Bill", exact: true }).click();

  const billOut = page.getByRole("dialog", { name: "Print Bill Table 4" });
  await billOut.getByRole("button", { name: "Apply Discount" }).click();
  await billOut.getByLabel("Senior/PWD guest count").fill("3");
  await expect(billOut).toContainText("Senior/PWD discount (3 guests × 20% of PHP 1,000.00 a-la-carte total)");
  await expect(billOut).toContainText("Add-ons");
  await expect(billOut).toContainText("1 × Iced Tea");
  await expect(billOut).toContainText("PHP 200.00");
  await expect(billOut).toContainText("PHP 8,140.00");
});

test("Unlimited menu filters are hidden in a-la-carte mode and default to included products", async ({ page }) => {
  const products = [
    {
      id: "included-roll",
      name: "Included Roll",
      category: "Rolls",
      price: 250,
      is_available: true,
      cart_compatibility: {
        a_la_carte: { allowed: true, classification: "included_in_unlimited" },
        unlimited: { allowed: true, classification: "included_in_unlimited" }
      }
    },
    {
      id: "unlimited-only",
      name: "Unlimited-only Roll",
      category: "Rolls",
      price: 300,
      is_available: true,
      cart_compatibility: {
        a_la_carte: { allowed: false, classification: "unlimited_only" },
        unlimited: { allowed: true, classification: "unlimited_only" }
      }
    },
    {
      id: "beverage",
      name: "Iced Tea",
      category: "Beverage",
      price: 100,
      is_available: true,
      cart_compatibility: {
        a_la_carte: { allowed: true, classification: "beverage_add_on" },
        unlimited: { allowed: true, classification: "beverage_add_on" }
      }
    },
    {
      id: "ala-carte-only",
      name: "A la carte Maki",
      category: "Maki",
      price: 250,
      is_available: true,
      cart_compatibility: {
        a_la_carte: { allowed: true, classification: "a_la_carte_only" },
        unlimited: { allowed: false, classification: "a_la_carte_only" }
      }
    }
  ];
  const session = {
    ...activeSession([{
      id: "unlimited-1",
      status: "active",
      pax_count: 2,
      price_per_pax: 700,
      ends_at: "2026-10-28T12:00:00.000Z",
      first_round_at: null,
      extensions: []
    }]),
    table: { table_number: 4 }
  };

  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4",
        table_number: 4,
        capacity: 10,
        status: "occupied",
        linked_to_table_id: null,
        unavailable_reason: null,
        active_session: { id: "session-1", guests: session.guests }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: [session] } });
      return;
    }
    if (url.pathname === "/api/admin/unlimited/settings") {
      await route.fulfill({ json: { settings: { price_per_person: 700, extension_minutes: 30 } } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  const builder = page.getByRole("region", { name: "POS order builder" });
  await expect(builder.getByRole("group", { name: "Filter menu for Unlimited" })).toHaveCount(0);
  await expect(builder.getByRole("button", { name: /Iced Tea/ })).toBeVisible();
  await page.getByRole("button", { name: "Unlimited", exact: true }).click();
  const menuFilter = builder.getByRole("group", { name: "Filter menu for Unlimited" });
  await expect(menuFilter.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "false");
  await expect(menuFilter.getByRole("button", { name: "Unli included" })).toHaveAttribute("aria-pressed", "true");
  await expect(builder.getByRole("button", { name: /Included Roll/ })).toBeVisible();
  await expect(builder.getByRole("button", { name: /Unlimited-only Roll/ })).toBeVisible();
  await expect(builder.getByRole("button", { name: /Iced Tea/ })).toHaveCount(0);
  await expect(builder.getByRole("button", { name: /A la carte Maki/ })).toHaveCount(0);

  await menuFilter.getByRole("button", { name: "All" }).click();
  await expect(menuFilter.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
  await expect(builder.getByRole("button", { name: /Iced Tea/ })).toBeVisible();
  await expect(builder.getByRole("button", { name: /A la carte Maki/ })).toBeVisible();
  await menuFilter.getByRole("button", { name: "Unli included" }).click();
  await expect(builder.getByRole("button", { name: /Iced Tea/ })).toHaveCount(0);
  await menuFilter.getByRole("button", { name: "All" }).click();
  await builder.getByRole("button", { name: /A la carte Maki/ }).click();
  await expect(builder.locator(".pos-cart-line-name")).toHaveText("A la carte Maki");
});

test("Unlimited cart mode does not start a timer until staff starts the existing table session", async ({ page }) => {
  let unlimitedSession: Record<string, unknown> | null = null;
  let startRequestBody: Record<string, unknown> | null = null;
  let extensionRequests = 0;
  let endRequests = 0;
  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: [product] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: {} } });
      return;
    }
    if (url.pathname === "/api/admin/unlimited/settings") {
      await route.fulfill({ json: { settings: { price_per_person: 1500, extension_minutes: 30 } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4", table_number: 4, capacity: 10, status: "occupied",
        linked_to_table_id: null, unavailable_reason: null,
        active_session: { id: "session-1", guests: [] }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: [activeSession(unlimitedSession ? [unlimitedSession] : [])] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/unlimited-sessions" && route.request().method() === "POST") {
      startRequestBody = route.request().postDataJSON() as Record<string, unknown>;
      const started = new Date();
      unlimitedSession = {
        id: "unlimited-1",
        pax_count: Number(startRequestBody.paxCount),
        price_per_pax: 1500,
        status: "active",
        first_round_at: started.toISOString(),
        ends_at: new Date(started.getTime() + 90 * 60_000).toISOString(),
        extensions: []
      };
      await route.fulfill({ status: 201, json: { unlimited_session: unlimitedSession } });
      return;
    }
    if (url.pathname === "/api/pos/dining/unlimited-sessions/unlimited-1/extend" && route.request().method() === "POST") {
      extensionRequests += 1;
      if (unlimitedSession) {
        const endsAt = new Date(String(unlimitedSession.ends_at));
        unlimitedSession = {
          ...unlimitedSession,
          ends_at: new Date(endsAt.getTime() + 30 * 60_000).toISOString()
        };
      }
      await route.fulfill({ json: { extension: { minutes: 30 }, session: unlimitedSession } });
      return;
    }
    if (url.pathname === "/api/pos/dining/unlimited-sessions/unlimited-1/end" && route.request().method() === "POST") {
      endRequests += 1;
      if (unlimitedSession) unlimitedSession = { ...unlimitedSession, status: "completed" };
      await route.fulfill({ json: { session: unlimitedSession } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  await page.getByRole("button", { name: "Unlimited", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Unlimited guest count" })).toHaveCount(0);
  const headcount = page.getByRole("status", { name: "Unlimited headcount" });
  const headcountControl = page.locator(".pos-headcount-control");
  const headcountStepper = page.locator(".pos-headcount-stepper");
  await expect(headcountStepper.locator("input")).toHaveCount(0);
  expect(await headcountControl.evaluate((element) => getComputedStyle(element).display)).toBe("flex");
  const headcountStepperHeight = await headcountStepper.evaluate((element) => element.getBoundingClientRect().height);
  expect(headcountStepperHeight).toBeGreaterThanOrEqual(40);
  expect(headcountStepperHeight).toBeLessThanOrEqual(48);
  await expect(headcount).toHaveText("1");
  await page.getByRole("button", { name: "Increase headcount" }).click();
  await page.getByRole("button", { name: "Increase headcount" }).click();
  await expect(headcount).toHaveText("3");
  await expect(page.getByText(/^Unlimited package:/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start timer" })).toHaveCount(0);
  await expect(page.getByText("Time Remaining")).toHaveCount(0);

  await page.getByRole("button", { name: "Open Table 4 session" }).click();
  const sessionDialog = page.getByRole("dialog", { name: "Table 4 session" });
  await expect(sessionDialog.getByRole("button", { name: "Start timer" })).toBeVisible();
  await sessionDialog.getByRole("button", { name: "Start timer" }).click();
  expect(startRequestBody).toEqual({ paxCount: 3 });
  await expect(sessionDialog.getByText("Time Remaining")).toBeVisible();
  await expect(sessionDialog.getByText("Timer not started")).toHaveCount(0);
  await sessionDialog.getByRole("button", { name: "Close dialog" }).click();

  await page.getByRole("button", { name: "Takeout", exact: true }).click();
  await expect(page.getByRole("button", { name: "End session", exact: true })).toHaveCount(0);
  await expect(page.getByText("Time Remaining")).toHaveCount(0);
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  await page.getByRole("button", { name: "Open Table 4 session" }).click();
  const runningSessionDialog = page.getByRole("dialog", { name: "Table 4 session" });
  await expect(runningSessionDialog.getByRole("button", { name: "End session", exact: true })).toBeVisible();

  await runningSessionDialog.getByRole("button", { name: "Extend (30 min, no fee)" }).click();
  await expect.poll(() => extensionRequests).toBe(1);
  await runningSessionDialog.getByRole("button", { name: "End session", exact: true }).click();
  await expect.poll(() => endRequests).toBe(1);
  await expect(runningSessionDialog.getByRole("button", { name: "End session", exact: true })).toHaveCount(0);
  await expect(runningSessionDialog.getByRole("button", { name: "Print Bill", exact: true })).toBeVisible();
});

test("Unlimited rounds keep the timer explicit and print a per-round bill breakdown", async ({ page }) => {
  const includedProduct = {
    id: "included-roll",
    name: "Included Roll",
    category: "Sushi",
    price: 500,
    is_available: true,
    available_stock: 20,
    cart_compatibility: {
      a_la_carte: { allowed: false, classification: "unlimited_only" },
      unlimited: { allowed: true, classification: "included_in_unlimited" }
    }
  };
  const confirmationBodies: Array<Record<string, unknown>> = [];
  const roundRequests: number[] = [];
  const paymentBodies: Array<Record<string, unknown>> = [];
  let currentSession: ReturnType<typeof activeSession> | null = activeSession();
  currentSession.guests = [];
  let unlimitedSession: Record<string, unknown> | null = null;
  let nextOrder = 0;
  type MockRound = {
    id: string;
    round_number: number;
    pax_count: number | null;
    items: Array<{ id: string; quantity: number; selling_product: { name: string } }>;
  };
  function refreshCurrentSession() {
    const orders = currentSession?.orders ?? [];
    currentSession = activeSession(unlimitedSession ? [unlimitedSession] : []);
    currentSession.guests = [];
    currentSession.orders = orders;
  }

  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: [product, includedProduct] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: {} } });
      return;
    }
    if (url.pathname === "/api/admin/unlimited/settings") {
      await route.fulfill({ json: { settings: { price_per_person: 1500, extension_minutes: 30 } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4", table_number: 4, capacity: 10, status: "occupied",
        linked_to_table_id: null, unavailable_reason: null,
        active_session: {
          id: "session-1",
          guests: currentSession?.guests ?? [],
          unlimited_sessions: currentSession?.unlimited_sessions ?? []
        }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: currentSession ? [currentSession] : [] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/confirm-order") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      confirmationBodies.push(body);
      if (!unlimitedSession) {
        const now = new Date();
        const paxCount = Number(body.paxCount);
        unlimitedSession = {
          id: "unlimited-1",
          pax_count: paxCount,
          price_per_pax: 1500,
          status: "active",
          first_round_at: null,
          ends_at: new Date(now.getTime() + 90 * 60_000).toISOString(),
          created_at: now.toISOString(),
          extensions: [],
          rounds: [{ id: "round-1", round_number: 1, pax_count: paxCount, items: [] }]
        };
      }
      const submittedItems = body.items as Array<Record<string, unknown>>;
      const items = submittedItems.map((item, index) => {
        const itemProduct = [product, includedProduct].find(({ id }) => id === item.productId)!;
        const unitPrice = Number(item.expectedUnitPrice);
        return {
          id: `line-${nextOrder}-${index}`,
          name_snapshot: itemProduct.name,
          quantity: Number(item.quantity),
          unit_price: unitPrice,
          total_price: unitPrice * Number(item.quantity),
          order_type: String(item.orderType ?? body.orderType)
        };
      });
      const rounds = (unlimitedSession?.rounds as MockRound[] | undefined) ?? [];
      const targetRoundId = String(body.unlimitedRoundId ?? rounds[0]?.id ?? "");
      const targetRound = rounds.find((round) => round.id === targetRoundId);
      if (targetRound) {
        targetRound.items = submittedItems
          .filter((item) => item.orderType === "unlimited")
          .map((item, index) => {
            const itemProduct = [product, includedProduct].find(({ id }) => id === item.productId)!;
            return {
              id: `round-item-${targetRound.round_number}-${index}`,
              quantity: Number(item.quantity),
              selling_product: { name: itemProduct.name }
            };
          });
      }
      refreshCurrentSession();
      if (currentSession) {
        const aLaCarteItems = items.filter((item) => item.order_type === "ala_carte");
        currentSession.orders = aLaCarteItems.length > 0
          ? [{ status: "committed", order_type: "ala_carte", items: aLaCarteItems }]
          : [];
      }
      nextOrder += 1;
      await route.fulfill({
        status: 201,
        json: {
          replayed: false,
          order: {
            id: `order-${nextOrder}`,
            dining_session_id: "session-1",
            order_number: `DO-ROUND-${nextOrder}`,
            table_number_snapshot: 4,
            created_at: new Date().toISOString(),
            items
          }
        }
      });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/unlimited-sessions" && route.request().method() === "POST") {
      const now = new Date();
      unlimitedSession = {
        ...unlimitedSession,
        id: "unlimited-1",
        pax_count: Number(unlimitedSession?.pax_count ?? route.request().postDataJSON().paxCount),
        price_per_pax: 1500,
        status: "active",
        first_round_at: now.toISOString(),
        ends_at: new Date(now.getTime() + 90 * 60_000).toISOString(),
        created_at: now.toISOString(),
        extensions: [],
        rounds: (unlimitedSession?.rounds as MockRound[] | undefined)
          ?? [{ id: "round-1", round_number: 1, pax_count: Number(route.request().postDataJSON().paxCount), items: [] }]
      };
      refreshCurrentSession();
      await route.fulfill({ status: 201, json: { unlimited_session: unlimitedSession } });
      return;
    }
    if (url.pathname === "/api/pos/dining/unlimited-sessions/unlimited-1/rounds" && route.request().method() === "POST") {
      const additionalGuests = Number((route.request().postDataJSON() as { additionalGuests: number }).additionalGuests);
      roundRequests.push(additionalGuests);
      const rounds = (unlimitedSession?.rounds as MockRound[]) ?? [];
      const round = { id: `round-${rounds.length + 1}`, round_number: rounds.length + 1, pax_count: additionalGuests, items: [] };
      unlimitedSession = {
        ...unlimitedSession,
        pax_count: Number(unlimitedSession?.pax_count ?? 0) + additionalGuests,
        rounds: [...rounds, round]
      };
      refreshCurrentSession();
      await route.fulfill({ status: 201, json: { round, unlimited_session: unlimitedSession } });
      return;
    }
    if (/^\/api\/pos\/dining\/unlimited-sessions\/unlimited-1\/rounds\/round-\d+\/guests$/.test(url.pathname) && route.request().method() === "PATCH") {
      const additionalGuests = Number((route.request().postDataJSON() as { additionalGuests: number }).additionalGuests);
      const roundId = url.pathname.split("/").slice(-2)[0];
      const rounds = unlimitedSession?.rounds as MockRound[];
      const round = rounds.find((entry) => entry.id === roundId)!;
      const previousGuests = round.pax_count ?? 0;
      round.pax_count = additionalGuests;
      unlimitedSession = {
        ...unlimitedSession,
        pax_count: Number(unlimitedSession?.pax_count ?? 0) + additionalGuests - previousGuests,
        rounds
      };
      refreshCurrentSession();
      await route.fulfill({ json: { round, unlimited_session: unlimitedSession } });
      return;
    }
    if (url.pathname === "/api/pos/dining/unlimited-sessions/unlimited-1/end" && route.request().method() === "POST") {
      if (unlimitedSession) unlimitedSession = { ...unlimitedSession, status: "completed" };
      refreshCurrentSession();
      await route.fulfill({ json: { unlimited_session: unlimitedSession } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/checkout-preview") {
      await route.fulfill({
        json: {
          session_id: "session-1",
          table_number: 4,
          guest_count: 7,
          a_la_carte_lines: [],
          unlimited_order_lines: [],
          unlimited_lines: [
            { name: "Unlimited round 1", quantity: 5, unit_price: 1500, total_price: 7500 },
            { name: "Unlimited round 3", quantity: 2, unit_price: 1500, total_price: 3000 }
          ],
          leftover_lines: [],
          subtotal: 10500,
          unlimited_amount: 10500,
          leftover_amount: 0,
          discount_base_snapshot: 0,
          discount_rate_snapshot: 0.2,
          discounted_guest_count: 0,
          discount_amount: 0,
          total: 10500
        }
      });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/bill-printed") {
      const body = route.request().postDataJSON() as Record<string, number>;
      await route.fulfill({
        json: {
          session: {
            bill_printed_at: new Date().toISOString(),
            bill_printed_guest_count: body.guestCount,
            bill_printed_senior_pwd_count: body.seniorPwdCount
          }
        }
      });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/checkout" && route.request().method() === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      paymentBodies.push(body);
      await route.fulfill({
        json: {
          replayed: false,
          transaction: {
            id: "transaction-1",
            transaction_number: "POS-ROUND-CHECKOUT",
            customer_name: null,
            transaction_type: "dine_in",
            subtotal: 10500,
            tax: 0,
            unlimited_amount: 10500,
            leftover_amount: 0,
            discount_amount: 0,
            total: 10500,
            payment_method: "cash",
            cash_received: 10500,
            change_due: 0,
            table_number_snapshot: 4,
            created_at: new Date().toISOString(),
            items: [],
            charges: [
              { name_snapshot: "Unlimited round 1 - 5 covers", quantity: 5, total_price: 7500 },
              { name_snapshot: "Unlimited round 3 - 2 covers", quantity: 2, total_price: 3000 }
            ]
          }
        }
      });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  const builder = page.getByRole("region", { name: "POS order builder" });
  await page.getByRole("button", { name: "Unlimited", exact: true }).click();
  for (let guest = 1; guest < 5; guest += 1) {
    await builder.getByRole("button", { name: "Increase headcount" }).click();
  }
  await expect(builder.getByRole("status", { name: "Unlimited headcount" })).toHaveText("5");
  await builder.getByRole("group", { name: "Filter menu for Unlimited" }).getByRole("button", { name: "All" }).click();
  await builder.getByRole("button", { name: /Included Roll/ }).click();
  await builder.getByRole("button", { name: "Confirm and print", exact: true }).click();
  const firstSlip = await expectReceiptPrint(page, "Order DO-ROUND-1");
  await expect(firstSlip.locator("body")).toContainText("ORDER SLIP");
  await finishReceiptPrint(page);
  expect(confirmationBodies[0]).not.toHaveProperty("unlimitedRoundId");
  expect(unlimitedSession?.first_round_at).toBeNull();
  await expect(page.getByText("Time Remaining")).toHaveCount(0);

  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  const sessionDialog = page.getByRole("dialog", { name: "Table 4 session" });
  const firstRoundStatus = sessionDialog.getByRole("region", { name: "Order status" });
  await expect(sessionDialog.getByText("The timer has not started.")).toBeVisible();
  await expect(firstRoundStatus.getByRole("heading", { name: "Round 1", exact: true })).toBeVisible();
  await expect(firstRoundStatus).toContainText("5 guests");
  await expect(firstRoundStatus).toContainText("1 × Included Roll");
  await sessionDialog.getByRole("button", { name: "Add round" }).click();
  await expect(page.getByRole("dialog", { name: "Add Unlimited round" })).toHaveCount(0);
  await expect.poll(() => roundRequests.length).toBe(1);
  expect(roundRequests).toEqual([0]);
  await expect(builder.getByRole("button", { name: "Add guests (optional)" })).toBeVisible();
  await builder.getByRole("group", { name: "Filter menu for Unlimited" }).getByRole("button", { name: "All" }).click();
  await builder.getByRole("button", { name: /Included Roll/ }).click();
  await builder.getByRole("button", { name: "Confirm and print", exact: true }).click();
  const secondSlip = await expectReceiptPrint(page, "Order DO-ROUND-2");
  await expect(secondSlip.locator("body")).toContainText("ROUND");
  await finishReceiptPrint(page);
  expect(confirmationBodies[1].unlimitedRoundId).toBe("round-2");
  expect(unlimitedSession?.rounds).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "round-2", pax_count: 0 })
  ]));

  await page.getByRole("button", { name: "Open Table 4 session" }).click();
  const secondSessionDialog = page.getByRole("dialog", { name: "Table 4 session" });
  const secondRound = secondSessionDialog.getByRole("region", { name: "Order status" }).locator("section").filter({ hasText: "Round 2" });
  await expect(secondRound).toContainText("+0 guests");
  await secondSessionDialog.getByRole("button", { name: "Add round" }).click();
  await expect(page.getByRole("dialog", { name: "Add Unlimited round" })).toHaveCount(0);
  await expect.poll(() => roundRequests.length).toBe(2);
  await expect(builder.getByRole("button", { name: "Add guests (optional)" })).toBeVisible();
  await builder.getByRole("button", { name: "Add guests (optional)" }).click();
  await expect(builder.getByLabel("Additional guest count")).toHaveText("0");
  await expect(builder.getByText("No extra charge")).toBeVisible();
  await builder.getByRole("button", { name: "Increase additional guests" }).click();
  await builder.getByRole("button", { name: "Increase additional guests" }).click();
  await expect(builder.getByLabel("Additional guest count")).toHaveText("2");
  await expect(builder.getByText("2 × PHP 1,500.00 extra charge")).toBeVisible();
  await expect.poll(() => (unlimitedSession?.rounds as MockRound[] | undefined)?.find((round) => round.id === "round-3")?.pax_count).toBe(2);
  await builder.getByRole("group", { name: "Filter menu for Unlimited" }).getByRole("button", { name: "All" }).click();
  await builder.getByRole("button", { name: /Included Roll/ }).click();
  await builder.getByRole("button", { name: "Confirm and print", exact: true }).click();
  const thirdSlip = await expectReceiptPrint(page, "Order DO-ROUND-3");
  await expect(thirdSlip.locator("body")).toContainText("+2 guests");
  await finishReceiptPrint(page);
  expect(confirmationBodies[2].unlimitedRoundId).toBe("round-3");

  await page.getByRole("button", { name: "Open Table 4 session" }).click();
  const pendingDialog = page.getByRole("dialog", { name: "Table 4 session" });
  await pendingDialog.getByRole("button", { name: "Start timer" }).click();
  await expect(pendingDialog.getByText("Time Remaining")).toBeVisible();
  await pendingDialog.getByRole("button", { name: "Close dialog" }).click();
  await builder.getByRole("group", { name: "Filter menu for Unlimited" }).getByRole("button", { name: "All" }).click();

  await page.getByRole("button", { name: "Open Table 4 session" }).click();
  const runningDialog = page.getByRole("dialog", { name: "Table 4 session" });
  const runningOrderStatus = runningDialog.getByRole("region", { name: "Order status" });
  await expect(runningOrderStatus.getByText("1 × Included Roll", { exact: true })).toHaveCount(3);
  const secondRoundStatus = runningOrderStatus.locator("section").filter({ hasText: "Round 2" });
  await expect(secondRoundStatus).toContainText("+0 guests");
  const thirdRound = runningOrderStatus.locator("section").filter({ hasText: "Round 3" });
  await expect(thirdRound).toContainText("1 × Included Roll");
  await expect(thirdRound).toContainText("+2 guests");
  await runningDialog.getByRole("button", { name: "End session", exact: true }).click();
  await expect(runningDialog.getByRole("button", { name: "Print Bill", exact: true })).toBeVisible();
  await runningDialog.getByRole("button", { name: "Print Bill", exact: true }).click();
  const billDialog = page.getByRole("dialog", { name: "Print Bill Table 4" });
  await expect(billDialog).toContainText("Unlimited round 1 · 5 × PHP 1,500.00");
  await expect(billDialog).not.toContainText("Unlimited round 2");
  await expect(billDialog).toContainText("Unlimited round 3 · 2 × PHP 1,500.00");
  await expect(billDialog).toContainText("PHP 10,500.00");
  await expect(billDialog).toContainText("Subtotal");
  await expect(billDialog).toContainText("Total due");
  await billDialog.getByRole("button", { name: "Print Bill", exact: true }).click();
  const printedBill = await expectReceiptPrint(page, "Bill slip, table 4");
  const printedBillText = await printedBill.locator("body").innerText();
  expect(printedBillText).toContain("5x\nUnlimited round 1 @ PHP 1,500.00");
  expect(printedBillText).not.toContain("Unlimited round 2");
  expect(printedBillText).toContain("2x\nUnlimited round 3 @ PHP 1,500.00");
  expect(printedBillText).toContain("Subtotal");
  expect(printedBillText).toContain("TOTAL TO PAY");
  await finishReceiptPrint(page);

  const checkoutDialog = page.getByRole("dialog", { name: "Checkout Table 4" });
  await checkoutDialog.getByLabel("Bill-out cash received").fill("10500");
  await checkoutDialog.getByRole("button", { name: "Complete Payment" }).click();
  await expect.poll(() => paymentBodies.length).toBe(1);
  expect(paymentBodies[0]).toMatchObject({
    guestCount: 7,
    paymentMethod: "cash",
    cashReceived: 10500
  });
  await expect(page.getByText("Payment complete, Table 4 is free")).toBeVisible();
});

test("session popup shows round and a-la-carte order status with the canonical table name", async ({ page }) => {
  const now = new Date();
  const rounds = Array.from({ length: 12 }, (_, index) => {
    const roundNumber = index + 1;
    return {
      id: `round-${roundNumber}`,
      round_number: roundNumber,
      pax_count: roundNumber === 1 ? 2 : roundNumber === 2 ? 1 : roundNumber === 3 ? null : 0,
      items: roundNumber === 1
        ? [{ id: "round-item-1", quantity: 2, selling_product: { name: "Salmon Roll" } }]
        : []
    };
  });
  const session = {
    id: "session-6",
    status: "active",
    table: { id: "table-6", table_number: 6 },
    guests: [],
    orders: [{
      id: "a-la-carte-order",
      status: "committed",
      order_type: "ala_carte",
      items: [{
        id: "a-la-carte-item",
        name_snapshot: "A la carte Maki",
        quantity: 2,
        total_price: 2000
      }]
    }],
    unlimited_sessions: [{
      id: "unlimited-1",
      pax_count: 3,
      price_per_pax: 1500,
      status: "active",
      created_at: now.toISOString(),
      first_round_at: new Date(now.getTime() - 5 * 60_000).toISOString(),
      ends_at: new Date(now.getTime() + 85 * 60_000).toISOString(),
      extensions: [],
      rounds
    }]
  };
  const tableSession = {
    id: "session-6",
    display_order_id: "01",
    guests: [],
    orders: [{ order_type: "ala_carte", items: [{ unit_price: 1000 }] }],
    unlimited_sessions: [{ status: "active" }]
  };

  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: [] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: {} } });
      return;
    }
    if (url.pathname === "/api/admin/unlimited/settings") {
      await route.fulfill({ json: { settings: { price_per_person: 1500, extension_minutes: 30 } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/upcoming-reservations") {
      await route.fulfill({ json: { reservations: [] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables") {
      const combinedTables = [5, 6].map((tableNumber) => ({
        id: `table-${tableNumber}`,
        table_number: tableNumber,
        capacity: 4,
        combined_capacity: 8,
        combined_table_numbers: [5, 6],
        status: "occupied",
        linked_to_table_id: tableNumber === 5 ? null : "table-5",
        unavailable_reason: null,
        active_session: tableSession
      }));
      await route.fulfill({ json: { tables: combinedTables } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: [session] } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("region", { name: "Table board" })
    .getByRole("button", { name: "Select Tables 5 + 6, Occupied" }).click();

  const sessionDialog = page.getByRole("dialog", { name: "Table 6 session" });
  const actions = sessionDialog.getByRole("region", { name: "Actions" });
  const orderStatus = sessionDialog.getByRole("region", { name: "Order status" });
  await expect(actions).toBeVisible();
  await expect(actions.getByText("Time Remaining")).toBeVisible();
  await expect(actions.getByRole("button", { name: "Extend (30 min, no fee)" })).toBeVisible();
  await expect(actions.getByRole("button", { name: "Add round" })).toBeVisible();
  await expect(actions.getByRole("button", { name: "End session" })).toBeVisible();
  await expect(orderStatus.getByRole("heading", { name: "Round 1", exact: true })).toBeVisible();
  await expect(orderStatus).toContainText("2 guests");
  await expect(orderStatus).toContainText("2 × Salmon Roll");
  await expect(orderStatus.getByRole("heading", { name: "Round 2", exact: true })).toBeVisible();
  await expect(orderStatus).toContainText("+1 guests · 3 total");
  await expect(orderStatus.getByRole("heading", { name: "Round 3", exact: true })).toBeVisible();
  await expect(orderStatus).toContainText("Guests unknown");
  await expect(orderStatus).toContainText("No items yet.");
  await expect(orderStatus.getByRole("heading", { name: "A la carte items" })).toBeVisible();
  await expect(orderStatus).toContainText("2 × A la carte Maki");
  await expect(page.getByRole("button", { name: "Open Table 6 session" }))
    .toHaveText("Table 6 · Existing · A la carte");

  const scrollMetrics = await orderStatus.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
    overflowY: getComputedStyle(element).overflowY
  }));
  expect(scrollMetrics.overflowY).toBe("auto");
  expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.clientHeight);

  await page.setViewportSize({ width: 390, height: 844 });
  const columns = await sessionDialog.getByTestId("table-session-layout")
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(columns).toBe(1);
});

test("one table cart keeps regular a-la-carte and Unlimited items together with separate pricing", async ({ page }) => {
  const confirmationBodies: Array<Record<string, unknown>> = [];
  const products = [
    {
      id: "regular-1",
      name: "A la carte Maki",
      category: "Maki",
      price: 250,
      is_available: true,
      available_stock: 10,
      cart_compatibility: {
        a_la_carte: { allowed: true, classification: "a_la_carte_only" },
        unlimited: { allowed: false, classification: "a_la_carte_only" }
      }
    },
    {
      id: "unlimited-1",
      name: "Unlimited Roll",
      category: "Maki",
      price: 500,
      is_available: true,
      available_stock: 10,
      cart_compatibility: {
        a_la_carte: { allowed: false, classification: "unlimited_only" },
        unlimited: { allowed: true, classification: "unlimited_only" }
      }
    }
  ];
  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: {} } });
      return;
    }
    if (url.pathname === "/api/admin/unlimited/settings") {
      await route.fulfill({ json: { settings: { price_per_person: 1500, extension_minutes: 30 } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4", table_number: 4, capacity: 10, status: "occupied",
        linked_to_table_id: null, unavailable_reason: null,
        active_session: { id: "session-1", guests: [] }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: [activeSession()] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/confirm-order") {
      confirmationBodies.push(route.request().postDataJSON() as Record<string, unknown>);
      await route.fulfill({
        status: 201,
        json: {
          replayed: false,
          order: {
            id: "mixed-order-1",
            dining_session_id: "session-1",
            order_number: "DO-MIXED-001",
            table_number_snapshot: 4,
            created_at: "2026-10-23T12:00:00.000Z",
            items: [
              { id: "line-1", name_snapshot: "A la carte Maki", quantity: 1, unit_price: 250, total_price: 250 },
              { id: "line-2", name_snapshot: "Unlimited Roll", quantity: 1, unit_price: 0, total_price: 0 }
            ]
          }
        }
      });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  const builder = page.getByRole("region", { name: "POS order builder" });
  await builder.getByRole("button", { name: /A la carte Maki/ }).click();
  await expect(builder.locator(".pos-cart-line-price")).toHaveText("PHP 250.00");
  await page.getByRole("button", { name: "Unlimited", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Unlimited guest count" })).toHaveCount(0);
  await page.getByRole("button", { name: "Increase headcount" }).click();
  await page.getByRole("button", { name: "Increase headcount" }).click();
  await expect(page.getByRole("status", { name: "Unlimited headcount" })).toHaveText("3");
  await builder.getByRole("button", { name: /Unlimited Roll/ }).click();

  await expect(builder).toContainText("A la carte Maki");
  await expect(builder).toContainText("Unlimited Roll");
  await expect(builder).toContainText("Unlimited included");
  const cartTotals = builder.locator(".pos-cart-totals");
  await expect(cartTotals.locator(".pos-cart-total-line").first()).toContainText("Subtotal");
  await expect(cartTotals.locator(".pos-cart-total-line").first()).toContainText("250.00");
  await expect(cartTotals.locator(".pos-cart-total-line").nth(1)).toContainText("Unli");
  await expect(cartTotals.locator(".pos-cart-total-line").nth(1)).toContainText("4,500.00");
  await expect(cartTotals).not.toContainText("Unlimited package");
  expect(await cartTotals.locator(".pos-cart-total-line").first().evaluate((element) => getComputedStyle(element).fontSize)).toBe("11px");
  expect(await cartTotals.locator(".pos-cart-grand-total span:last-child").evaluate((element) => getComputedStyle(element).fontSize)).toBe("16px");
  await expect(builder).toContainText("PHP 4,750.00");

  await page.getByRole("button", { name: "Confirm and print", exact: true }).click();
  const slip = await expectReceiptPrint(page, "Order DO-MIXED-001");
  await expect(slip.locator("body")).toContainText("DO-MIXED-001");
  await finishReceiptPrint(page);
  expect(confirmationBodies).toHaveLength(1);
  expect(confirmationBodies[0]).toMatchObject({
    orderType: "unlimited",
    paxCount: 3,
    items: [
      { productId: "regular-1", quantity: 1, orderType: "ala_carte", expectedUnitPrice: 250 },
      { productId: "unlimited-1", quantity: 1, orderType: "unlimited", expectedUnitPrice: 0 }
    ]
  });
});

test("an a-la-carte table becomes an unstarted Unlimited session and keeps both bill sections", async ({ page }) => {
  const includedProduct = {
    id: "included-roll",
    name: "Included Roll",
    category: "Sushi",
    price: 500,
    is_available: true,
    available_stock: 20,
    cart_compatibility: {
      a_la_carte: { allowed: false, classification: "unlimited_only" },
      unlimited: { allowed: true, classification: "unlimited_only" }
    }
  };
  const currentSession = activeSession();
  currentSession.orders = [{
    status: "committed",
    order_type: "ala_carte",
    items: [{ name_snapshot: "Sushi Set", quantity: 1, unit_price: 1000, total_price: 1000 }]
  }];
  let unlimitedSession: Record<string, unknown> | null = null;
  let confirmationBody: Record<string, unknown> | null = null;

  await signIn(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: [product, includedProduct] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: {} } });
      return;
    }
    if (url.pathname === "/api/admin/unlimited/settings") {
      await route.fulfill({ json: { settings: { price_per_person: 1500, extension_minutes: 30 } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables") {
      await route.fulfill({ json: { tables: [{
        id: "table-4",
        table_number: 4,
        capacity: 10,
        status: "occupied",
        linked_to_table_id: null,
        unavailable_reason: null,
        active_session: {
          id: "session-1",
          display_order_id: "01",
          guests: currentSession.guests,
          orders: currentSession.orders,
          unlimited_sessions: currentSession.unlimited_sessions
        }
      }] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: [currentSession] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/confirm-order") {
      confirmationBody = route.request().postDataJSON() as Record<string, unknown>;
      const bodyItems = confirmationBody.items as Array<Record<string, unknown>>;
      const now = new Date();
      unlimitedSession = {
        id: "unlimited-1",
        pax_count: Number(confirmationBody.paxCount),
        price_per_pax: 1500,
        status: "active",
        first_round_at: null,
        ends_at: new Date(now.getTime() + 90 * 60_000).toISOString(),
        created_at: now.toISOString(),
        extensions: [],
        rounds: [{
          id: "round-1",
          round_number: 1,
          pax_count: Number(confirmationBody.paxCount),
          items: bodyItems
            .filter((item) => item.orderType === "unlimited")
            .map((item) => ({
              id: "round-item-1",
              quantity: Number(item.quantity),
              selling_product: { name: "Included Roll" }
            }))
        }]
      };
      currentSession.unlimited_sessions = [unlimitedSession];
      currentSession.orders.push({
        status: "committed",
        order_type: "unlimited",
        items: [{
          name_snapshot: "Included Roll",
          quantity: 1,
          unit_price: 0,
          total_price: 0,
          order_type: "unlimited"
        }]
      });
      await route.fulfill({
        status: 201,
        json: {
          replayed: false,
          order: {
            id: "mixed-order-1",
            dining_session_id: "session-1",
            order_number: "DO-MIXED-001",
            table_number_snapshot: 4,
            created_at: now.toISOString(),
            items: [{
              id: "included-line-1",
              name_snapshot: "Included Roll",
              quantity: 1,
              unit_price: 0,
              total_price: 0
            }]
          }
        }
      });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/unlimited-sessions" && route.request().method() === "POST") {
      const now = new Date();
      unlimitedSession = {
        ...unlimitedSession,
        first_round_at: now.toISOString(),
        ends_at: new Date(now.getTime() + 90 * 60_000).toISOString()
      };
      currentSession.unlimited_sessions = [unlimitedSession];
      await route.fulfill({ status: 201, json: { unlimited_session: unlimitedSession } });
      return;
    }
    if (url.pathname === "/api/pos/dining/unlimited-sessions/unlimited-1/end" && route.request().method() === "POST") {
      unlimitedSession = { ...unlimitedSession, status: "completed" };
      currentSession.unlimited_sessions = [unlimitedSession];
      await route.fulfill({ json: { unlimited_session: unlimitedSession } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions/session-1/checkout-preview") {
      await route.fulfill({ json: {
        session_id: "session-1",
        table_number: 4,
        guest_count: 10,
        a_la_carte_lines: [{ name: "Sushi Set", quantity: 1, unit_price: 1000, total_price: 1000 }],
        unlimited_order_lines: [{ name: "Included Roll", quantity: 1, unit_price: 0, total_price: 0 }],
        unlimited_lines: [{ name: "Unlimited round 1", quantity: 2, unit_price: 1500, total_price: 3000 }],
        leftover_lines: [],
        subtotal: 4000,
        unlimited_amount: 3000,
        leftover_amount: 0,
        discount_base_snapshot: 1000,
        discount_rate_snapshot: 0.2,
        discounted_guest_count: 0,
        discount_amount: 0,
        total: 4000
      } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  const builder = page.getByRole("region", { name: "POS order builder" });
  await expect(page.getByRole("dialog", { name: "Table 4 session" })).toHaveCount(0);
  await expect(builder.getByRole("button", { name: "Open Table 4 session" })).toHaveCount(0);
  await expect(builder.getByRole("button", { name: "Print bill", exact: true })).toBeEnabled();

  await builder.getByRole("button", { name: "Unlimited", exact: true }).click();
  await builder.getByRole("button", { name: "Increase headcount" }).click();
  await builder.getByRole("button", { name: /Included Roll/ }).click();
  await expect(builder.getByRole("button", { name: "Confirm and print", exact: true })).toBeVisible();
  await builder.getByRole("button", { name: "Confirm and print", exact: true }).click();
  const orderSlip = await expectReceiptPrint(page, "Order DO-MIXED-001");
  await expect(orderSlip.locator("body")).toContainText("ORDER SLIP");
  await finishReceiptPrint(page);
  expect(confirmationBody).toMatchObject({
    orderType: "unlimited",
    paxCount: 2,
    items: [{ productId: "included-roll", quantity: 1, orderType: "unlimited", expectedUnitPrice: 0 }]
  });

  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  const sessionDialog = page.getByRole("dialog", { name: "Table 4 session" });
  await expect(sessionDialog.getByText("The timer has not started.")).toBeVisible();
  await expect(sessionDialog.getByText("Time Remaining")).toHaveCount(0);
  const orderStatus = sessionDialog.getByRole("region", { name: "Order status" });
  await expect(orderStatus).toContainText("2 guests");
  await expect(orderStatus).toContainText("1 × Included Roll");
  await expect(orderStatus).toContainText("1 × Sushi Set");
  await sessionDialog.getByRole("button", { name: "Start timer" }).click();
  await expect(sessionDialog.getByText("Time Remaining")).toBeVisible();
  await sessionDialog.getByRole("button", { name: "End session", exact: true }).click();
  await sessionDialog.getByRole("button", { name: "Print Bill", exact: true }).click();

  const billDialog = page.getByRole("dialog", { name: "Print Bill Table 4" });
  await expect(billDialog).toContainText("A la carte items");
  await expect(billDialog).toContainText("Sushi Set");
  await expect(billDialog).toContainText("Add-ons");
  await expect(billDialog).toContainText("Included Roll");
  await expect(billDialog).toContainText("Unlimited round 1 · 2 × PHP 1,500.00");
  await expect(billDialog).toContainText("Subtotal");
  await expect(billDialog).toContainText("PHP 4,000.00");
  await expect(billDialog).toContainText("Total due");
  await expect(billDialog).toContainText("PHP 4,000.00");
});
