import { expect, test, type Page } from "@playwright/test";
import { renderBillSlip, renderCateringReceipt, renderOrderSlipPages, renderPaidReceipt, renderPrinterTestSlip } from "../src/print/receiptTemplates";
import { RECEIPT_LOGO_DATA_URL } from "../src/print/receiptLogo";
import { getPrintProfile } from "../src/print/printConfig";
import { renderPrintPreviewDocument } from "../src/pages/staff/pos/printLayout";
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
  expect(hotOnly.pages[0]).toContain("Hot");
  expect(hotOnly.pages[0]).not.toContain("HOT KITCHEN");
  expect(hotOnly.pages[0]).not.toContain("1 OF 1");
  expect(hotOnly.pages[0]).not.toContain("NOT A RECEIPT");
  expect(hotOnly.pages[0]).not.toContain("DO-PRINT-001");
  expect(hotOnly.pages[0]).not.toContain("PHP");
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
  expect(rollOnly.pages[0]).toContain("Roll");
  expect(rollOnly.pages[0]).not.toContain("ROLL KITCHEN");
  expect(rollOnly.pages[0]).toContain("Iced Tea");

  const mixed = renderOrderSlipPages(committedOrder, { roundNumber: 3, guestsAdded: 2 });
  expect(mixed.pages).toHaveLength(2);
  expect(mixed.pages[0]).toContain("Hot");
  expect(mixed.pages[0]).not.toContain("1 OF 2");
  expect(mixed.pages[0]).toContain("Rnd 3");
  expect(mixed.pages[0]).toContain("+2 guests");
  expect(mixed.pages[0]).not.toContain("DO-PRINT-001");
  expect(mixed.pages[0]).not.toContain("California Roll");
  expect(mixed.pages[1]).toContain("Roll");
  expect(mixed.pages[1]).not.toContain("2 OF 2");
  expect(mixed.pages[1]).not.toContain("DO-PRINT-001");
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
  expect(unassigned.pages[0]).toContain("Unassigned");
});

test("POS print templates use compact details, short labels, and word-safe item amounts", () => {
  const tableOrder = renderOrderSlipPages(committedOrder, {
    cashierName: "Admin",
    tableNumbers: [3, 4]
  }).pages[1];
  expect(tableOrder).toContain("T3+4");
  expect(tableOrder).toContain('class="details-date">Oct 20, 8:00 PM</span>');
  expect(tableOrder).toContain("Roll");
  expect(tableOrder).toContain("Admin");
  expect(tableOrder).not.toContain("Station subtotal");
  expect(tableOrder).not.toContain("End of order slip");
  expect(tableOrder).not.toContain("Txn ID:");

  const takeoutOrder = {
    ...committedOrder,
    table_number_snapshot: null,
    customer_name: null
  };
  const namedSlip = renderOrderSlipPages(takeoutOrder, {
    orderType: "TAKEOUT",
    customerName: "Aiko",
    cashierName: "Admin"
  }).pages[0];
  expect(namedSlip).toContain("Takeout");
  expect(namedSlip).toContain("Aiko");

  const numberedSlip = renderOrderSlipPages(takeoutOrder, {
    orderType: "TAKEOUT",
    customerName: "7"
  }).pages[0];
  expect(numberedSlip).toContain("No. 7");
  const emptySlip = renderOrderSlipPages(takeoutOrder, {
    orderType: "TAKEOUT",
    customerName: ""
  }).pages[0];
  expect(emptySlip).not.toContain("No.");
  expect(emptySlip).not.toContain("CUSTOMER");

  const bill = renderBillSlip({
    table_number: 3,
    a_la_carte_lines: [{ name: "California Roll", quantity: 1, total_price: 220 }],
    unlimited_order_lines: [{ name: "Iced Tea", quantity: 2, total_price: 180 }],
    unlimited_lines: [{ name: "Unlimited round 1", quantity: 4, unit_price: 599, total_price: 2396 }],
    leftover_lines: [],
    subtotal: 2796,
    unlimited_amount: 2396,
    leftover_amount: 0,
    discount_base_snapshot: 0,
    discount_rate_snapshot: 0,
    discounted_guest_count: 0,
    discount_amount: 0,
    total: 2396
  }, {
    printedAt: new Date("2026-12-11T18:41:00+08:00"),
    tableNumbers: [3, 4]
  });
  expect(bill).toContain("T3+4");
  expect(bill).toContain('class="details-date">Dec 11, 6:41 PM</span>');
  expect(bill).toContain("4x");
  expect(bill).toContain("Unli rnd 1 @599");
  expect(bill).toContain("Unli sub");
  expect(bill).toContain("TOTAL DUE");
  expect(bill).toContain("220.00");
  expect(bill).toContain("PHP 2,396.00");
  expect(bill).not.toContain("NOT A RECEIPT");
  expect(bill).not.toContain("Txn ID:");
  expect(bill).not.toContain("KATANA SUSHI");
  expect(bill).not.toContain("PHP 220.00");
  expect((bill.match(/PHP /g) ?? [])).toHaveLength(1);

  const receipt = renderPaidReceipt({
    transaction_number: "T261211-042",
    transaction_type: "takeout",
    customer_name: "42",
    created_at: "2026-12-11T18:43:00+08:00",
    payment_method: "cash",
    subtotal: 2396,
    tax: 0,
    total: 2396,
    cash_received: 2500,
    change_due: 104,
    items: [{
      quantity: 1,
      name_snapshot: "California Roll with Avocado",
      total_price: 2396
    }]
  });
  expect(receipt).toContain("Takeout");
  expect(receipt.replace(/<wbr>/g, "")).toContain("Txn ID:</span> <strong class=\"transaction-id-value\">T261211-042</strong>");
  expect(receipt).toContain("No. 42");
  expect(receipt).toContain("TOTAL");
  expect(receipt).toContain("Pay");
  expect(receipt).toContain("CASH");
  expect(receipt).toContain("Rcvd");
  expect(receipt).toContain("Chg");
  expect(receipt).not.toContain("PAID");
  expect(receipt).not.toContain("KATANA SUSHI");
  expect((receipt.match(/PHP /g) ?? [])).toHaveLength(1);

  const tableReceipt = renderPaidReceipt({
    transaction_number: "D-7K3QX9AB",
    transaction_type: "dine_in",
    table_number_snapshot: 1,
    customer_name: "",
    created_at: "2026-12-11T18:43:00+08:00",
    payment_method: "cash",
    subtotal: 220,
    tax: 0,
    total: 220,
    cash_received: 250,
    change_due: 30,
    items: [{ quantity: 1, name_snapshot: "California Roll", total_price: 220 }]
  });
  expect(tableReceipt).toContain("T1");
  expect(tableReceipt.replace(/<wbr>/g, "")).toContain("Txn ID:</span> <strong class=\"transaction-id-value\">D-7K3QX9AB</strong>");
  expect(tableReceipt).toContain("Rcvd");
  expect(tableReceipt).toContain("Chg");
  expect(tableReceipt).not.toContain("details-customer");
});

test("catering receipt normalizes payment status and omits unavailable venue", () => {
  const content = renderCateringReceipt({
    type: "catering",
    reference: "C-7K3QX9AB",
    customer_name: "Test Customer",
    payment_status: "Fully Paid",
    payment_history: [
      {
        id: "payment-1",
        payment_stage: "downpayment",
        method: "cash",
        amount: 400,
        transaction_number: "M-2J3K4M5N"
      },
      {
        id: "payment-2",
        payment_stage: "remaining_balance",
        method: "cash",
        amount: 400,
        transaction_number: "MP-20261211-FF770F86C5E24ACB9C6174161F7C19C8"
      }
    ]
  }, {
    totalPaid: 800,
    remainingBalance: 0,
    total: 800,
    printedAt: new Date("2026-11-28T10:00:00+08:00")
  });

  expect(content).toContain("FULLY PAID");
  expect(content).toContain("BOOKING ID");
  expect(content).toContain("C-7K3QX9AB");
  expect(content.replace(/<wbr>/g, "")).toContain("Txn ID:</span> <strong class=\"transaction-id-value\">MP-20261211-FF770F86C5E24ACB9C6174161F7C19C8</strong>");
  expect(content).toContain("Txn ID: <strong>M-2J3K4M5N</strong>");
  expect(content.replace(/<wbr>/g, "")).toContain("Txn ID: <strong>MP-20261211-FF770F86C5E24ACB9C6174161F7C19C8</strong>");
  expect(content).toContain("PHP 800.00");
  expect(content).not.toContain("N/A");
});

test("short and legacy transaction numbers wrap within the 48 mm receipt without overlap", async ({ page }) => {
  const profile = getPrintProfile();
  const transaction = (transaction_number: string) => renderPaidReceipt({
    transaction_number,
    transaction_type: "dine_in",
    created_at: "2026-12-11T18:43:00+08:00",
    payment_method: "cash",
    subtotal: 220,
    tax: 0,
    total: 220,
    cash_received: 220,
    change_due: 0,
    items: [{ quantity: 1, name_snapshot: "California Roll", total_price: 220 }]
  });
  async function measure(transaction_number: string) {
    await page.setContent(renderPrintPreviewDocument("Receipt", transaction(transaction_number), profile));
    return page.locator(".receipt-transaction-id").evaluate((element) => {
      const title = element.parentElement?.querySelector(".receipt-title");
      const details = element.parentElement?.nextElementSibling;
      const number = element.querySelector<HTMLElement>(".transaction-id-value");
      const range = document.createRange();
      if (number) range.selectNodeContents(number);
      return {
        idLineCount: new Set(Array.from(range.getClientRects()).map((rect) => Math.round(rect.top))).size,
        idHeight: element.getBoundingClientRect().height,
        idTop: element.getBoundingClientRect().top,
        idBottom: element.getBoundingClientRect().bottom,
        titleBottom: title?.getBoundingClientRect().bottom ?? 0,
        detailsTop: details?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY,
        color: number ? getComputedStyle(number).color : "",
        fontSize: number ? Number.parseFloat(getComputedStyle(number).fontSize) : 0,
        border: getComputedStyle(element).borderWidth
      };
    });
  }

  const short = await measure("T261211-042");
  expect(short.idLineCount).toBe(1);
  expect(short.idTop).toBeGreaterThanOrEqual(short.titleBottom);
  expect(short.idBottom).toBeLessThanOrEqual(short.detailsTop);
  expect(short.color).toBe("rgb(0, 0, 0)");
  expect(short.fontSize).toBe(11);
  expect(short.border).toBe("0px");

  const legacy = await measure("KTN-20261211-FF770F86C5E24ACB9C6174161F7C19C8");
  expect(legacy.idLineCount).toBe(2);
  expect(legacy.fontSize).toBe(8);
  expect(legacy.idHeight).toBeGreaterThan(short.idHeight);
  expect(legacy.idTop).toBeGreaterThanOrEqual(legacy.titleBottom);
  expect(legacy.idBottom).toBeLessThanOrEqual(legacy.detailsTop);
  expect(renderPrinterTestSlip(profile)).not.toContain("Txn ID:");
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
  expect(printContent).toContain("TEXT SIZE\nNormal (10 px)");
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
      itemFontSize: Number.parseFloat(getComputedStyle(element.querySelector(".item-row")!).fontSize),
      amountFontSize: Number.parseFloat(getComputedStyle(element.querySelector(".item-amount")!).fontSize),
      amountWidth: element.querySelector<HTMLElement>(".item-amount")?.getBoundingClientRect().width ?? 0,
      totalFontSize: Number.parseFloat(getComputedStyle(element.querySelector(".total-amount")!).fontSize),
      totalWhiteSpace: getComputedStyle(element.querySelector(".total-amount")!).whiteSpace,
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
  expect(layout.fontSize).toBe(10);
  expect(layout.titleFontSize).toBeCloseTo(16.5, 1);
  expect(layout.itemFontSize).toBeCloseTo(13, 1);
  expect(layout.amountFontSize).toBeCloseTo(11, 1);
  expect(layout.amountWidth).toBeCloseTo((24 * 96) / 25.4, 1);
  expect(layout.totalFontSize).toBeCloseTo(14, 1);
  expect(layout.totalWhiteSpace).toBe("nowrap");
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
  await expect(content.locator("body")).not.toContainText("DO-PRINT-001");
  await expect(content.locator("body")).not.toContainText("PHP 350.00");
  await expect(content.locator(".receipt-page")).toHaveCount(2);
  await expect(content.locator(".order-details .details-line")).toHaveText([
    "T4 · Hot · Test Cashier",
    "T4 · Roll · Test Cashier"
  ]);
  await expect(content.locator("body")).not.toContainText("DO-PRINT-001");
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
  await expect(orderSlip.locator(".order-details .details-line")).toContainText("Roll");
  await expect(orderSlip.locator("body")).not.toContainText(transactionNumber ?? "");
  await finishReceiptPrint(page);

  const payment = page.getByRole("dialog", { name: "Payment" });
  await expect(payment.getByRole("button", { name: "Cash", exact: true })).toHaveCount(0);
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
  await expect(content.locator(".receipt-transaction-id")).toContainText(`Txn ID: ${transactionNumber}`);
  await expect(content.locator("body")).not.toContainText("PAID");
  await finishReceiptPrint(page);
});
