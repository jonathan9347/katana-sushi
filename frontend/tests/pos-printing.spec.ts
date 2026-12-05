import { expect, test, type Page } from "@playwright/test";
import { renderCateringReceipt, renderOrderSlipPages } from "../src/print/receiptTemplates";
import { RECEIPT_LOGO_DATA_URL } from "../src/print/receiptLogo";
import { finishReceiptPrint } from "./printAssertions";

const committedOrder = {
  id: "order-1",
  dining_session_id: "session-1",
  order_number: "DO-PRINT-001",
  table_number_snapshot: 4,
  created_at: "2026-10-20T12:00:00.000Z",
  items: [{
    id: "line-1",
    name_snapshot: "California Roll",
    quantity: 2,
    unit_price: 100,
    total_price: 200,
    selling_product: { kitchen_station: "roll" as const }
  }, {
    id: "line-2",
    name_snapshot: "Gyozai",
    quantity: 1,
    unit_price: 150,
    total_price: 150,
    selling_product: { kitchen_station: "hot" as const }
  }]
};

const session = {
  id: "session-1",
  status: "active",
  table_id: "table-4",
  table: { id: "table-4", table_number: 4, capacity: 10 },
  guests: Array.from({ length: 10 }, (_, index) => ({ id: `guest-${index + 1}` })),
  orders: [{
    status: "committed",
    items: [{ total_price: 200 }, { total_price: 150 }]
  }],
  unlimited_sessions: []
};

async function setUp(page: Page, includeOrder = false) {
  await page.context().addInitScript((hasOrder) => {
    localStorage.setItem("katana_token", "playwright-token");
    localStorage.setItem("katana_role", "cashier");
    localStorage.setItem("katana_user", JSON.stringify({
      id: "cashier-1",
      email: "cashier@example.test",
      name: "Test Cashier",
      role: "cashier"
    }));
    if (hasOrder) localStorage.setItem("katana_last_committed_dining_order_id", "order-1");
    window.print = () => {
      window.parent.document.body.setAttribute("data-print-requested", "true");
      const count = Number(window.parent.document.body.getAttribute("data-print-count") ?? "0") + 1;
      window.parent.document.body.setAttribute("data-print-count", String(count));
    };
  }, includeOrder);
}

test("order slip pages group only Hot, Roll, and unassigned items", () => {
  const hotOnly = renderOrderSlipPages({
    ...committedOrder,
    items: [{ ...committedOrder.items[1] }]
  });
  expect(hotOnly.pages).toHaveLength(1);
  expect(hotOnly.pages[0]).toContain("HOT KITCHEN");
  expect(hotOnly.pages[0]).toContain("1 OF 1");
  expect(hotOnly.pages[0]).toContain("Gyozai");
  expect(hotOnly.pages[0]).not.toContain("California Roll");

  const rollOnly = renderOrderSlipPages({
    ...committedOrder,
    items: [{
      ...committedOrder.items[0],
      name_snapshot: "Iced Tea"
    }]
  });
  expect(rollOnly.pages).toHaveLength(1);
  expect(rollOnly.pages[0]).toContain("ROLL KITCHEN");
  expect(rollOnly.pages[0]).toContain("Iced Tea");

  const mixed = renderOrderSlipPages(committedOrder, { roundNumber: 3, guestsAdded: 2 });
  expect(mixed.pages).toHaveLength(2);
  expect(mixed.pages[0]).toContain("HOT KITCHEN");
  expect(mixed.pages[0]).toContain("1 OF 2");
  expect(mixed.pages[0]).toContain("ROUND");
  expect(mixed.pages[0]).toContain("+2 guests");
  expect(mixed.pages[0]).toContain("DO-PRINT-001");
  expect(mixed.pages[0]).not.toContain("California Roll");
  expect(mixed.pages[1]).toContain("ROLL KITCHEN");
  expect(mixed.pages[1]).toContain("2 OF 2");
  expect(mixed.pages[1]).toContain("DO-PRINT-001");
  expect(mixed.pages[1]).not.toContain("Gyozai");

  const unassigned = renderOrderSlipPages({
    ...committedOrder,
    items: [{
      ...committedOrder.items[0],
      selling_product: { kitchen_station: null }
    }]
  });
  expect(unassigned.unassignedItemCount).toBe(1);
  expect(unassigned.pages).toHaveLength(1);
  expect(unassigned.pages[0]).toContain("NO STATION SET");
});

test("catering receipt normalizes payment status and omits unavailable venue", () => {
  const content = renderCateringReceipt({
    type: "catering",
    reference: "CAT-2026-001",
    customer_name: "Test Customer",
    payment_status: "Fully Paid"
  }, {
    totalPaid: 800,
    remainingBalance: 0,
    total: 800,
    printedAt: new Date("2026-11-28T10:00:00+08:00")
  });

  expect(content).toContain("FULLY PAID");
  expect(content).toContain("PHP 800.00");
  expect(content).not.toContain("N/A");
});

test("embedded receipt logo decodes in the browser", async ({ page }) => {
  const width = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    return image.naturalWidth;
  }, RECEIPT_LOGO_DATA_URL);

  expect(width).toBe(384);
});

test("printer test slip uses the centered 48 mm profile and word-safe item layout", async ({ page }) => {
  await setUp(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: { receipt_paper_size: "58mm" } } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByText("More", { exact: true }).click();
  await page.getByRole("button", { name: "Print test slip" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-print-requested", "true");
  await expect(page.locator('iframe[data-receipt-print-frame="true"]')).toHaveCount(1);
  await expect(page.locator("body")).toHaveAttribute("data-print-count", "1");
  const printFrame = page.locator('iframe[data-receipt-print-frame="true"]');
  await expect(printFrame).toHaveAttribute("title", "Printer test slip");
  const content = page.frameLocator('iframe[data-receipt-print-frame="true"]');
  const printContent = await content.locator(".receipt").innerText();
  expect(printContent).toContain("PRINTER TEST SLIP");
  expect(printContent).toContain("PAPER WIDTH\n48 mm");
  expect(printContent).toContain("PRINTABLE WIDTH\n48 mm");
  expect(printContent).toContain("CONTENT WIDTH\n44 mm");
  expect(printContent).toContain("TEXT SIZE\nSlightly larger (12 px)");
  expect(printContent).not.toContain("DARKNESS");
  expect(printContent).toContain("Mango Roll");
  expect(printContent).toContain("Iced Tea");

  const printStyle = (await content.locator("style").allTextContents()).join("\n");
  expect(printStyle).toMatch(/@page\s*\{\s*size:\s*48mm auto; margin: 0;\s*\}/);
  expect(printStyle).not.toContain("-webkit-text-stroke");
  const layout = await content.locator(".receipt").evaluate((element) => {
    const receiptStyle = getComputedStyle(element);
    const body = element.ownerDocument.body;
    const itemName = element.querySelector<HTMLElement>(".item-name");
    const labelValue = element.querySelector<HTMLElement>(".label-value");
    const divider = element.querySelector<HTMLElement>(".divider");
    return {
      width: element.getBoundingClientRect().width,
      paddingLeft: Number.parseFloat(receiptStyle.paddingLeft),
      paddingRight: Number.parseFloat(receiptStyle.paddingRight),
      fontSize: Number.parseFloat(getComputedStyle(body).fontSize),
      titleFontSize: Number.parseFloat(getComputedStyle(element.querySelector(".receipt-title")!).fontSize),
      color: getComputedStyle(element.querySelector(".receipt-title") ?? element).color,
      itemWrap: itemName ? getComputedStyle(itemName).overflowWrap : "",
      itemWordBreak: itemName ? getComputedStyle(itemName).wordBreak : "",
      labelBorder: labelValue ? getComputedStyle(labelValue).borderWidth : "",
      dividerStyle: divider ? getComputedStyle(divider).borderTopStyle : ""
    };
  });
  expect(layout.width).toBeCloseTo((48 * 96) / 25.4, 1);
  expect(layout.paddingLeft).toBeCloseTo((2 * 96) / 25.4, 1);
  expect(layout.paddingRight).toBeCloseTo(layout.paddingLeft, 1);
  expect(layout.fontSize).toBe(12);
  expect(layout.titleFontSize).toBeCloseTo(19.8, 1);
  expect(layout.color).toBe("rgb(0, 0, 0)");
  expect(layout.itemWrap).toBe("normal");
  expect(layout.itemWordBreak).toBe("normal");
  expect(layout.labelBorder).toBe("0px");
  expect(layout.dividerStyle).toBe("dashed");
  await finishReceiptPrint(page);
});

test("printing settings are stored on this device and update the live preview", async ({ page }) => {
  await page.addInitScript(() => {
    if (window.top === window) {
      localStorage.setItem("katana_token", "playwright-token");
      localStorage.setItem("katana_role", "admin");
      localStorage.setItem("katana_user", JSON.stringify({
        id: "admin-1",
        email: "admin@example.test",
        name: "Test Admin",
        role: "admin"
      }));
      localStorage.setItem("katana.pos.print-settings.v1", JSON.stringify({
        paperWidthMm: 58,
        textSize: "large",
        darkness: "dark"
      }));
    }
    window.print = () => {
      window.parent.document.body.setAttribute("data-print-requested", "true");
      window.parent.document.body.setAttribute("data-print-count", "1");
    };
  });
  await page.route("**/api/**", async (route) => {
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/settings");
  await page.getByRole("tab", { name: "Printing" }).click();
  await expect(page.getByRole("heading", { name: "Printing", exact: true })).toBeVisible();
  await expect(page.getByTitle("Printer test slip live preview")).toBeVisible();
  await expect(page.getByLabel("Paper width")).toHaveCount(0);
  await expect(page.getByLabel("Print darkness")).toHaveCount(0);
  await expect(page.getByLabel("Text size")).toHaveValue("slightly-larger");
  await page.getByLabel("Text size").selectOption("larger");

  await expect.poll(() => page.evaluate(() => JSON.parse(
    localStorage.getItem("katana.pos.print-settings.v1") ?? "{}"
  ))).toEqual({ textSize: "larger" });
  const preview = page.frameLocator('iframe[title="Printer test slip live preview"]');
  await expect(preview.locator(".receipt")).toContainText("CONTENT WIDTH");
  await expect(preview.locator(".receipt")).toContainText("44 mm");
  await expect(preview.locator("body")).toHaveCSS("font-size", "13px");
  await expect(preview.locator("body")).not.toHaveCSS("-webkit-text-stroke-width", "0.15px");
  const previewAlignment = await preview.locator(".receipt").evaluate((element) => {
    const bodyRect = element.ownerDocument.body.getBoundingClientRect();
    const receiptRect = element.getBoundingClientRect();
    const bodyStyle = getComputedStyle(element.ownerDocument.body);
    return {
      left: receiptRect.left - bodyRect.left - Number.parseFloat(bodyStyle.paddingLeft),
      right: bodyRect.right - Number.parseFloat(bodyStyle.paddingRight) - receiptRect.right,
      paddingLeft: Number.parseFloat(getComputedStyle(element).paddingLeft),
      paddingRight: Number.parseFloat(getComputedStyle(element).paddingRight)
    };
  });
  expect(previewAlignment.left).toBeCloseTo(previewAlignment.right, 1);
  expect(previewAlignment.paddingLeft).toBeCloseTo(previewAlignment.paddingRight, 1);

  await page.getByRole("button", { name: "Print test slip" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-print-requested", "true");
  await expect(page.locator('iframe[data-receipt-print-frame="true"]')).toHaveCount(1);
  await finishReceiptPrint(page);
});

test("reprinting a committed order prints saved session totals without committing or changing stock", async ({ page }) => {
  const writeRequests: string[] = [];
  await setUp(page, true);
  page.on("request", (request) => {
    if (request.url().includes("/api/") && request.method() !== "GET") {
      writeRequests.push(`${request.method()} ${new URL(request.url()).pathname}`);
    }
  });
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
    if (url.pathname === "/api/pos/dining/sessions") {
      await route.fulfill({ json: { sessions: [session] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/orders/order-1") {
      await route.fulfill({ json: { order: committedOrder } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Table 4, Occupied" }).click();
  await page.getByRole("button", { name: "Reprint", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-print-requested", "true");
  const printFrame = page.locator('iframe[data-receipt-print-frame="true"]');
  await expect(printFrame).toHaveAttribute("title", "Order DO-PRINT-001");
  const content = page.frameLocator('iframe[data-receipt-print-frame="true"]');
  await expect(content.locator("body")).toContainText("REPRINT");
  await expect(content.locator("body")).toContainText("DO-PRINT-001");
  await expect(content.locator("body")).toContainText("PHP 350.00");
  await expect(content.locator(".receipt-page")).toHaveCount(2);
  await expect(content.locator(".kitchen-station-title")).toHaveText(["HOT KITCHEN", "ROLL KITCHEN"]);
  await expect(page.locator("body")).toHaveAttribute("data-print-count", "1");
  expect(writeRequests).toEqual([]);
  await finishReceiptPrint(page);
});

test("takeout prints its kitchen slip before checkout and the receipt after payment finishes", async ({ page }) => {
  let releaseCheckout = () => {};
  const checkoutGate = new Promise<void>((resolve) => {
    releaseCheckout = resolve;
  });
  let checkoutStartedResolve = () => {};
  const checkoutStarted = new Promise<void>((resolve) => {
    checkoutStartedResolve = resolve;
  });

  await setUp(page);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: [{
        id: "product-1",
        name: "California Roll",
        category: "Sushi",
        price: 100,
        kitchen_station: "roll",
        is_available: true,
        available_stock: 5
      }] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: { restaurant_name: "Katana Sushi", receipt_paper_size: "58mm" } } });
      return;
    }
    if (url.pathname === "/api/pos/transaction" && route.request().method() === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body.previewOnly) {
        await route.fulfill({ json: {
          subtotal: 100,
          tax: 0,
          discount_base_snapshot: 0,
          discount_rate_snapshot: 0.2,
          discounted_guest_count: 0,
          discount_amount: 0,
          total: 100
        } });
        return;
      }
      checkoutStartedResolve();
      await checkoutGate;
      const transactionNumber = String(body.transactionNumber);
      await route.fulfill({ status: 201, json: { transaction: {
        id: "transaction-1",
        transaction_number: transactionNumber,
        transaction_type: "takeout",
        subtotal: 100,
        tax: 0,
        total: 100,
        payment_method: "cash",
        cash_received: 150,
        change_due: 50,
        created_at: "2026-10-20T12:00:00.000Z",
        items: [{
          quantity: 1,
          unit_price: 100,
          total_price: 100,
          selling_product: { name: "California Roll", kitchen_station: "roll" }
        }]
      } } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("region", { name: "POS order builder" }).getByRole("button", { name: /California Roll Sushi/ }).click();
  await page.getByRole("button", { name: "Confirm and print" }).click();
  const orderSlipFrame = page.locator('iframe[data-receipt-print-frame="true"][title^="Order KTN-"]');
  await expect(orderSlipFrame).toHaveCount(1);
  const transactionNumber = (await orderSlipFrame.getAttribute("title"))?.replace("Order ", "");
  const orderSlip = page.frameLocator('iframe[data-receipt-print-frame="true"][title^="Order KTN-"]');
  await expect(orderSlip.locator(".kitchen-station-title")).toHaveText(["ROLL KITCHEN"]);
  await expect(orderSlip.locator("body")).toContainText(transactionNumber ?? "");
  await finishReceiptPrint(page);

  const payment = page.getByRole("dialog", { name: "Payment" });
  await payment.getByRole("button", { name: "Cash", exact: true }).click();
  await payment.getByLabel("Enter Amount Received").fill("150");

  await payment.getByRole("button", { name: "Complete payment" }).click();
  await checkoutStarted;
  await expect(page.locator('iframe[data-receipt-print-frame="true"]')).toHaveCount(0);
  releaseCheckout();
  await expect(page.locator("body")).toHaveAttribute("data-print-requested", "true");
  await expect(page.locator('iframe[data-receipt-print-frame="true"]')).toHaveCount(1);
  const printFrame = page.locator('iframe[data-receipt-print-frame="true"]').last();
  await expect(printFrame).toHaveAttribute("title", `Receipt ${transactionNumber}`);
  const content = page.frameLocator(`iframe[data-receipt-print-frame="true"][title="Receipt ${transactionNumber}"]`);
  await expect(content.locator("body")).toContainText(transactionNumber ?? "");
  await expect(content.locator("body")).toContainText("PAID");
  await finishReceiptPrint(page);
});
