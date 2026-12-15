import { expect, test, type Page } from "@playwright/test";
import { expectReceiptPrint, finishReceiptPrint } from "./printAssertions";

type TestProduct = {
  id: string;
  name: string;
  category: string;
  price: number;
  kitchen_station: "hot" | "roll" | null;
};

async function setUpTakeout(page: Page, products: TestProduct[], failPrint = false) {
  const checkoutBodies: Array<Record<string, unknown>> = [];
  await page.context().addInitScript((shouldFailPrint) => {
    localStorage.setItem("katana_token", "playwright-token");
    localStorage.setItem("katana_role", "cashier");
    localStorage.setItem("katana_user", JSON.stringify({
      id: "cashier-1",
      email: "cashier@example.test",
      name: "Test Cashier",
      role: "cashier"
    }));
    window.print = () => {
      if (shouldFailPrint) throw new Error("Mock print failure");
      const count = Number(localStorage.getItem("test-print-count") ?? "0") + 1;
      localStorage.setItem("test-print-count", String(count));
      window.parent.document.body.setAttribute("data-print-requested", "true");
      window.parent.document.body.setAttribute("data-print-count", String(count));
    };
  }, failPrint);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products } });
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
          subtotal: 100,
          tax: 0,
          discount_base_snapshot: 100,
          discount_rate_snapshot: 0.2,
          discounted_guest_count: 0,
          discount_amount: 0,
          total: 100
        } });
        return;
      }

      checkoutBodies.push(body);
      const orderItems = Array.isArray(body.items) ? body.items as Array<Record<string, unknown>> : [];
      const transactionNumber = String(body.transactionNumber);
      const total = orderItems.reduce((sum, item) =>
        sum + Number(item.unitPrice) * Number(item.quantity), 0);
      await route.fulfill({ status: 201, json: { transaction: {
        id: "transaction-test",
        transaction_number: transactionNumber,
        customer_name: typeof body.customerName === "string" ? body.customerName : null,
        transaction_type: "takeout",
        subtotal: total,
        tax: 0,
        total,
        payment_method: "cash",
        cash_received: total,
        change_due: 0,
        created_at: "2026-10-19T16:00:00.000Z",
        items: orderItems.map((item) => {
          const product = products.find((candidate) => candidate.id === item.productId);
          const quantity = Number(item.quantity);
          const unitPrice = Number(item.unitPrice);
          return {
            quantity,
            unit_price: unitPrice,
            total_price: unitPrice * quantity,
            selling_product: {
              name: product?.name ?? "Unknown product",
              kitchen_station: product?.kitchen_station ?? null
            }
          };
        })
      } } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos");
  await page.getByRole("button", { name: "Takeout", exact: true }).click();
  return checkoutBodies;
}

const rollProduct: TestProduct = {
  id: "roll-1",
  name: "California Roll",
  category: "Sushi",
  price: 100,
  kitchen_station: "roll"
};

const hotProduct: TestProduct = {
  id: "hot-1",
  name: "Gyozai",
  category: "Hot",
  price: 150,
  kitchen_station: "hot"
};

test("takeout roll-only order prints one slip and opens payment after print", async ({ page }) => {
  const checkoutBodies = await setUpTakeout(page, [rollProduct]);
  await page.getByRole("region", { name: "POS order builder" })
    .getByRole("button", { name: /California Roll Sushi/ }).click();
  await page.getByRole("button", { name: "Confirm and print", exact: true }).click();

  const orderSlipFrame = page.locator('iframe[data-receipt-print-frame="true"][title^="Order KTN-"]');
  await expect(orderSlipFrame).toHaveCount(1);
  const orderNumber = (await orderSlipFrame.getAttribute("title"))?.replace("Order ", "");
  const orderSlip = page.frameLocator('iframe[data-receipt-print-frame="true"][title^="Order KTN-"]');
  await expect(orderSlip.locator(".order-details .details-line")).toHaveText(["Takeout · Roll · Test Cashier"]);
  await expect(orderSlip.locator(".slip-pair")).toHaveCount(0);
  await expect(orderSlip.locator("body")).not.toContainText(orderNumber ?? "");
  await expect(page.getByRole("dialog", { name: "Payment" })).toHaveCount(0);
  expect(checkoutBodies).toHaveLength(0);

  await finishReceiptPrint(page);
  await expect(page.getByRole("dialog", { name: "Payment" })).toBeVisible();
});

test("takeout hot and roll items print two matching slips in one job before payment", async ({ page }) => {
  const checkoutBodies = await setUpTakeout(page, [rollProduct, hotProduct]);
  const menu = page.getByRole("region", { name: "POS order builder" });
  await menu.getByRole("button", { name: /California Roll Sushi/ }).click();
  await menu.getByRole("button", { name: /Gyozai Hot/ }).click();
  await page.getByRole("button", { name: "Confirm and print", exact: true }).click();

  const orderSlip = page.frameLocator('iframe[data-receipt-print-frame="true"][title^="Order KTN-"]');
  const frame = page.locator('iframe[data-receipt-print-frame="true"][title^="Order KTN-"]');
  await expect(frame).toHaveCount(1);
  const orderNumber = (await frame.getAttribute("title"))?.replace("Order ", "");
  await expect(orderSlip.locator(".receipt-page")).toHaveCount(2);
  await expect(orderSlip.locator(".order-details .details-line")).toHaveText([
    "Takeout · Hot · Test Cashier",
    "Takeout · Roll · Test Cashier"
  ]);
  await expect(orderSlip.locator(".slip-pair")).toHaveCount(0);
  await expect(orderSlip.locator("body")).not.toContainText(orderNumber ?? "");
  await expect(orderSlip.locator("body")).toContainText("Gyozai");
  await expect(orderSlip.locator("body")).toContainText("California Roll");
  await expect(page.locator("body")).toHaveAttribute("data-print-count", "1");
  expect(checkoutBodies).toHaveLength(0);

  await finishReceiptPrint(page);
  await expect(page.getByRole("dialog", { name: "Payment" })).toBeVisible();
});

test("closing takeout checkout keeps the locked cart and resumes without reprinting", async ({ page }) => {
  const checkoutBodies = await setUpTakeout(page, [rollProduct]);
  const menu = page.getByRole("region", { name: "POS order builder" });
  const productButton = menu.getByRole("button", { name: /California Roll Sushi/ });
  await productButton.click();
  await page.getByRole("button", { name: "Confirm and print", exact: true }).click();
  await finishReceiptPrint(page);

  const payment = page.getByRole("dialog", { name: "Payment" });
  await expect(payment).toBeVisible();
  await payment.getByRole("button", { name: "Close dialog" }).click();
  const cart = page.getByTestId("pos-cart-panel");
  await expect(cart.locator(".pos-cart-line-name")).toHaveText("California Roll");
  await expect(cart).toContainText("Slips already printed");
  await expect(page.getByRole("button", { name: "Checkout", exact: true })).toBeEnabled();
  await expect(productButton).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem("test-print-count"))).toBe("1");
  expect(checkoutBodies).toHaveLength(0);

  await page.reload();
  await expect(page.getByTestId("pos-cart-panel").locator(".pos-cart-line-name")).toHaveText("California Roll");
  await expect(page.getByTestId("pos-cart-panel")).toContainText("Slips already printed");
  await page.getByRole("button", { name: "Checkout", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Payment" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("test-print-count"))).toBe("1");
  expect(checkoutBodies).toHaveLength(0);
});

test("takeout print failure keeps the cart and does not open checkout", async ({ page }) => {
  const checkoutBodies = await setUpTakeout(page, [rollProduct], true);
  await page.getByRole("region", { name: "POS order builder" })
    .getByRole("button", { name: /California Roll Sushi/ }).click();
  await page.getByRole("button", { name: "Confirm and print", exact: true }).click();

  await expect(page.getByRole("alert")).toContainText("could not be printed");
  await expect(page.getByRole("dialog", { name: "Payment" })).toHaveCount(0);
  await expect(page.getByTestId("pos-cart-panel").locator(".pos-cart-line-name")).toHaveText("California Roll");
  await expect(page.getByRole("button", { name: "Confirm and print", exact: true })).toBeEnabled();
  expect(checkoutBodies).toHaveLength(0);
});

test("takeout payment prints the customer receipt once after the kitchen slip", async ({ page }) => {
  const checkoutBodies = await setUpTakeout(page, [rollProduct]);
  await page.getByRole("region", { name: "POS order builder" })
    .getByRole("button", { name: /California Roll Sushi/ }).click();
  await page.getByRole("button", { name: "Confirm and print", exact: true }).click();
  const orderFrame = page.locator('iframe[data-receipt-print-frame="true"][title^="Order KTN-"]');
  await expect(orderFrame).toHaveCount(1);
  const transactionNumber = (await orderFrame.getAttribute("title"))?.replace("Order ", "");
  await finishReceiptPrint(page);

  const payment = page.getByRole("dialog", { name: "Payment" });
  await expect(payment.getByRole("button", { name: "Cash", exact: true })).toHaveCount(0);
  await payment.getByLabel("Enter Amount Received").fill("100");
  await payment.getByRole("button", { name: "Complete payment" }).click();
  const receipt = await expectReceiptPrint(page, `Receipt ${transactionNumber}`);
  await expect(receipt.locator("body")).toContainText("TOTAL");
  await expect(receipt.locator("body")).not.toContainText(transactionNumber ?? "");
  await expect(receipt.locator("body")).toContainText(`Txn ID: KTN-${transactionNumber?.slice(-8).toUpperCase()}`);
  await expect(page.getByText("Payment completed.")).toBeVisible();
  expect(await page.locator('iframe[data-receipt-print-frame="true"]').count()).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem("test-print-count"))).toBe("2");
  expect(checkoutBodies).toHaveLength(1);
  expect(checkoutBodies[0].transactionNumber).toBe(transactionNumber);
  await finishReceiptPrint(page);
});
