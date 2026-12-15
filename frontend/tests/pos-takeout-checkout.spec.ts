import { expect, test } from "@playwright/test";
import { expectReceiptPrint, finishReceiptPrint } from "./printAssertions";

test("takeout checkout creates one immediate sale and receipt without entering dine-in flow", async ({ page }) => {
  const checkoutBodies: Array<Record<string, unknown>> = [];
  const diningRequests: string[] = [];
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
      window.parent.document.body.setAttribute("data-print-requested", "true");
    };
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/pos/dining/") || url.pathname === "/api/pos/kitchen/orders") {
      diningRequests.push(`${route.request().method()} ${url.pathname}`);
      await route.fulfill({ json: {} });
      return;
    }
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
      await route.fulfill({ json: { settings: {
        restaurant_name: "Katana Sushi",
        tax_rate_percent: 0,
        receipt_paper_size: "80mm",
        receipt_footer: "Thank you"
      } } });
      return;
    }
    if (url.pathname === "/api/pos/transaction" && route.request().method() === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body.previewOnly) {
        await route.fulfill({ json: {
          subtotal: 200,
          tax: 0,
          discount_base_snapshot: 200,
          discount_rate_snapshot: 0.2,
          discounted_guest_count: body.applyDiscount ? body.seniorPwdCount : 0,
          discount_amount: 0,
          total: 200
        } });
        return;
      }
      checkoutBodies.push(body);
      const transactionNumber = String(body.transactionNumber);
      await route.fulfill({ status: 201, json: { transaction: {
        id: "transaction-1",
        transaction_number: transactionNumber,
        customer_name: typeof body.customerName === "string" ? body.customerName : null,
        transaction_type: "takeout",
        subtotal: 200,
        tax: 0,
        total: 200,
        payment_method: "cash",
        cash_received: 250,
        change_due: 50,
        created_at: "2026-10-19T16:00:00.000Z",
        items: [{
          quantity: 2,
          unit_price: 100,
          total_price: 200,
          selling_product: { name: "California Roll", kitchen_station: "roll" }
        }]
      } } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Takeout", exact: true }).click();
  await expect(page.getByRole("region", { name: "POS order builder" })).toContainText("Menu");
  const menuProduct = page.getByRole("region", { name: "POS order builder" }).getByRole("button", { name: /California Roll Sushi/ });
  await menuProduct.click();
  await page.getByRole("button", { name: "Increase California Roll" }).click();
  const orderBuilder = page.getByRole("region", { name: "POS order builder" });
  const customerField = orderBuilder.getByRole("textbox", { name: "Customer name or order no. (optional)" });
  await customerField.fill("100");
  await expect(orderBuilder).toContainText("Order no. is 1 to 99, or type a name");
  await expect(page.getByRole("button", { name: "Confirm and print" })).toBeDisabled();
  await customerField.fill("Aiko7");
  await expect(orderBuilder).not.toContainText("Order no. is 1 to 99, or type a name");
  await customerField.fill("0");
  await expect(orderBuilder).toContainText("Order no. is 1 to 99, or type a name");
  await customerField.fill("42");
  await expect(orderBuilder).not.toContainText("Order no. is 1 to 99, or type a name");
  const cart = page.getByTestId("pos-cart-panel");
  await expect(cart.locator(".pos-cart-line-name")).toHaveText("California Roll");
  await expect(cart.locator(".pos-quantity-stepper")).toContainText("2");
  await page.setViewportSize({ width: 800, height: 600 });
  await page.getByRole("button", { name: "Confirm and print" }).click();
  const orderSlipFrame = page.locator('iframe[data-receipt-print-frame="true"][title^="Order KTN-"]');
  await expect(orderSlipFrame).toHaveCount(1);
  const transactionNumber = (await orderSlipFrame.getAttribute("title"))?.replace("Order ", "");
  expect(transactionNumber).toMatch(/^KTN-\d{8}-[A-F0-9]{32}$/);
  const orderSlip = page.frameLocator('iframe[data-receipt-print-frame="true"][title^="Order KTN-"]');
  await expect(orderSlip.locator(".order-details .details-line")).toContainText("Roll");
  await expect(orderSlip.locator("body")).toContainText("Takeout");
  await expect(orderSlip.locator("body")).toContainText("No. 42");
  await expect(orderSlip.locator("body")).not.toContainText(transactionNumber ?? "");
  await expect(orderSlip.locator("body")).not.toContainText("PHP");
  await expect(page.getByRole("dialog", { name: "Payment" })).toHaveCount(0);
  expect(checkoutBodies).toHaveLength(0);
  await finishReceiptPrint(page);

  const payment = page.getByRole("dialog", { name: "Payment" });
  await expect(payment).toContainText("PHP 200.00");
  await expect(payment.getByRole("button", { name: "Close dialog" })).toBeFocused();
  await expect(payment.getByText("Payment Method")).toHaveCount(0);
  await expect(payment.getByRole("button", { name: "GCash", exact: true })).toHaveCount(0);
  await expect(payment.getByRole("button", { name: "BPI (Bank Transfer)", exact: true })).toHaveCount(0);
  const cashInput = payment.getByLabel("Enter Amount Received");
  await cashInput.press("Enter");
  await expect(cashInput).not.toBeFocused();
  await expect(cashInput).toBeInViewport();
  await expect(payment.getByRole("button", { name: "Complete payment" })).toBeInViewport();
  await cashInput.fill("200");
  await expect(cashInput).toHaveValue("200");
  await expect(payment.getByText("Change: PHP 0.00")).toBeVisible();
  await cashInput.fill("250");
  await expect(payment.getByText("Change: PHP 50.00")).toBeVisible();

  await cashInput.press("Enter");
  const receipt = await expectReceiptPrint(page, `Receipt ${transactionNumber}`);
  const receiptLogo = receipt.locator("img.receipt-logo");
  await expect(receiptLogo).toHaveAttribute("src", /^data:image\/png;base64,/);
  expect(await receiptLogo.evaluate((logo) => parseFloat(getComputedStyle(logo).width))).toBeGreaterThan(110);
  await expect(receipt.locator("body")).not.toContainText("KATANA SUSHI");
  await expect(receiptLogo).toHaveJSProperty("complete", true);
  expect(await receiptLogo.evaluate((logo) => logo.naturalWidth)).toBeGreaterThan(0);
  await expect(receipt.locator("body")).not.toContainText(transactionNumber ?? "");
  await expect(receipt.locator("body")).toContainText(`Txn ID: KTN-${transactionNumber?.slice(-8).toUpperCase()}`);
  await expect(receipt.locator("body")).toContainText("Takeout");
  await expect(receipt.locator("body")).toContainText("No. 42");
  await expect(receipt.locator("body")).toContainText("California Roll");
  await expect(receipt.locator(".item-quantity")).toContainText("2x");
  await expect(receipt.locator("body")).not.toContainText("Table");
  await expect(receipt.locator("body")).not.toContainText("Order POS-TAKEOUT-001");

  expect(checkoutBodies).toHaveLength(1);
  expect(checkoutBodies[0]).toMatchObject({
    transactionNumber,
    customerName: "42",
    transactionType: "takeout",
    paymentMethod: "cash",
    cashReceived: 250,
    items: [{ productId: "product-1", quantity: 2, unitPrice: 100 }]
  });
  expect(checkoutBodies[0]).not.toHaveProperty("tableId");
  expect(checkoutBodies[0]).not.toHaveProperty("sessionId");
  expect(checkoutBodies[0]).toMatchObject({
    applyDiscount: false,
    guestCount: 1,
    seniorPwdCount: 0
  });
  expect(checkoutBodies[0]).not.toHaveProperty("orderType");
  expect(diningRequests).toEqual([]);
  await expect(page.getByRole("button", { name: "Confirm and print" })).toBeDisabled();
  await expect(page.getByText("Payment completed.")).toBeVisible();
  await finishReceiptPrint(page);
});

test("takeout checkout applies the shared Senior/PWD discount to the server-calculated total and receipt", async ({ page }) => {
  const checkoutBodies: Array<Record<string, unknown>> = [];
  await page.context().addInitScript(() => {
    localStorage.setItem("katana_token", "playwright-token");
    localStorage.setItem("katana_role", "cashier");
    localStorage.setItem("katana_user", JSON.stringify({
      id: "cashier-1",
      email: "cashier@example.test",
      name: "Test Cashier",
      role: "cashier"
    }));
    window.print = () => window.parent.document.body.setAttribute("data-print-requested", "true");
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: [{
        id: "product-1",
        name: "California Roll",
        category: "Sushi",
        price: 1000,
        kitchen_station: "roll",
        is_available: true,
        available_stock: 5
      }] } });
      return;
    }
    if (url.pathname === "/api/settings/system") {
      await route.fulfill({ json: { settings: {
        restaurant_name: "Katana Sushi",
        tax_rate_percent: 0,
        receipt_paper_size: "80mm",
        receipt_footer: "Thank you"
      } } });
      return;
    }
    if (url.pathname === "/api/pos/transaction" && route.request().method() === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const amount = body.applyDiscount
        ? Math.round((1000 * Number(body.seniorPwdCount) / Number(body.guestCount) * 0.2) * 100) / 100
        : 0;
      const total = 1000 - amount;
      if (body.previewOnly) {
        await route.fulfill({ json: {
          subtotal: 1000,
          tax: 0,
          discount_base_snapshot: 1000,
          discount_rate_snapshot: 0.2,
          discounted_guest_count: body.applyDiscount ? body.seniorPwdCount : 0,
          discount_amount: amount,
          total
        } });
        return;
      }
      checkoutBodies.push(body);
      const transactionNumber = String(body.transactionNumber);
      await route.fulfill({ status: 201, json: { transaction: {
        id: "transaction-2",
        transaction_number: transactionNumber,
        customer_name: typeof body.customerName === "string" ? body.customerName : null,
        transaction_type: "takeout",
        subtotal: 1000,
        tax: 0,
        discount_amount: amount,
        discount_base_snapshot: 1000,
        discount_rate_snapshot: 0.2,
        guest_count: 10,
        discount_guest_count: 3,
        total,
        payment_method: "cash",
        cash_received: 1000,
        change_due: 60,
        created_at: "2026-10-19T16:00:00.000Z",
        items: [{
          quantity: 1,
          unit_price: 1000,
          total_price: 1000,
          selling_product: { name: "California Roll", kitchen_station: "roll" }
        }]
      } } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Takeout", exact: true }).click();
  await page.getByRole("region", { name: "POS order builder" }).getByRole("button", { name: /California Roll Sushi/ }).click();
  await page.getByRole("button", { name: "Confirm and print" }).click();
  await expect(page.locator('iframe[data-receipt-print-frame="true"][title^="Order KTN-"]')).toHaveCount(1);
  await finishReceiptPrint(page);

  const payment = page.getByRole("dialog", { name: "Payment" });
  await expect(payment).toContainText("PHP 1,000.00");
  await payment.getByRole("button", { name: "Apply Discount" }).click();
  await payment.getByLabel("Checkout guest count").fill("10");
  await payment.getByLabel("Senior/PWD guest count").fill("3");
  await expect(payment).toContainText("PHP 940.00");
  await payment.getByLabel("Enter Amount Received").fill("1000");
  await expect(payment.getByText("Change: PHP 60.00")).toBeVisible();

  await payment.getByRole("button", { name: "Complete payment" }).click();
  const receipt = await expectReceiptPrint(page, "Receipt " + String(checkoutBodies[0].transactionNumber));
  await expect(receipt.locator("body")).toContainText("Takeout");
  await expect(receipt.locator("body")).toContainText("Senior/PWD discount");
  await expect(receipt.locator("body")).toContainText("60.00");
  await expect(receipt.locator("body")).toContainText("TOTAL");
  await expect(receipt.locator("body")).toContainText("PHP 940.00");
  await expect(receipt.locator("body")).not.toContainText("CUSTOMER");
  await expect(receipt.locator("body")).not.toContainText("No.");
  expect(checkoutBodies).toHaveLength(1);
  expect(checkoutBodies[0]).toMatchObject({
    transactionType: "takeout",
    applyDiscount: true,
    guestCount: 10,
    seniorPwdCount: 3,
    cashReceived: 1000
  });
  await finishReceiptPrint(page);
});
