import { expect, test } from "@playwright/test";
import { expectReceiptPrint, finishReceiptPrint } from "./printAssertions";

test("filters purchase history by stable table ID and includes archived temporary tables", async ({ page }) => {
  let requestedTableId = "";
  let requestedSearch = "";
  await page.addInitScript(() => {
    localStorage.setItem("katana_token", "playwright-token");
    localStorage.setItem("katana_role", "cashier");
    localStorage.setItem("katana_user", JSON.stringify({
      id: "cashier-1",
      email: "cashier@example.test",
      name: "Test Cashier",
      role: "cashier"
    }));
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/pos/dining/history-tables") {
      await route.fulfill({
        json: {
          tables: [
            { id: "table-12-id", table_number: 12, is_archived: false, is_temporary: false },
            { id: "temporary-table-id", table_number: 77, is_archived: true, is_temporary: true }
          ]
        }
      });
      return;
    }
    if (url.pathname === "/api/pos/transactions/unified") {
      requestedTableId = url.searchParams.get("table_id") ?? "";
      requestedSearch = url.searchParams.get("search") ?? "";
      await route.fulfill({ json: { transactions: [], pagination: { page: 1, limit: 100, total: 0, pages: 0 } } });
      return;
    }
    if (url.pathname === "/api/pos/transactions/summary") {
      await route.fulfill({
        json: {
          totalSales: 0,
          totalTransactions: 0,
          averageOrderValue: 0,
          byType: {},
          byPayment: {}
        }
      });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos/history");

  const tableFilter = page.getByRole("combobox", { name: "Table" });
  await expect(tableFilter.locator('option[value="temporary-table-id"]')).toHaveText("Table 77 (temporary) (archived)");
  await tableFilter.selectOption("temporary-table-id");
  await expect.poll(() => requestedTableId).toBe("temporary-table-id");
  await page.getByPlaceholder("Search Txn ID, booking ID, or customer").fill("d 7k3-q9");
  await expect.poll(() => requestedSearch).toBe("d 7k3-q9");
});

test("history details reprint the transaction number stored on the record", async ({ page }) => {
  const transactionNumber = "D-7K3QX9AB";
  await page.addInitScript(() => {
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
    if (url.pathname === "/api/pos/dining/history-tables") {
      await route.fulfill({ json: { tables: [] } });
      return;
    }
    if (url.pathname === "/api/pos/transactions/unified") {
      await route.fulfill({
        json: {
          transactions: [{
            id: "transaction-1",
            transaction_number: transactionNumber,
            label: "Dine-in",
            customer_name: "Test Customer",
            transaction_type: "dine_in",
            subtotal: 220,
            tax: 0,
            total: 220,
            payment_method: "cash",
            cash_received: 220,
            change_due: 0,
            status: "completed",
            created_at: "2026-12-11T18:43:00+08:00",
            table_number: 4,
            items: [{
              id: "item-1",
              quantity: 1,
              unit_price: 220,
              total_price: 220,
              name_snapshot: "California Roll",
              selling_product: { name: "California Roll", category: "Rolls" }
            }]
          }],
          pagination: { page: 1, limit: 100, total: 1, pages: 1 }
        }
      });
      return;
    }
    if (url.pathname === "/api/pos/transactions/summary") {
      await route.fulfill({
        json: { totalSales: 220, totalTransactions: 1, averageOrderValue: 220, byType: {}, byPayment: {} }
      });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/pos/history");
  const transactionRow = page.getByRole("row").filter({ hasText: transactionNumber });
  await expect(transactionRow).toBeVisible();
  await transactionRow.getByRole("button").click();
  await expect(page.getByText(`Txn ID: ${transactionNumber}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy transaction number" })).toBeVisible();
  await page.getByRole("button", { name: "Print receipt" }).click();

  const receipt = await expectReceiptPrint(page, `Receipt ${transactionNumber}`);
  await expect(receipt.locator(".receipt-transaction-id")).toContainText(`Txn ID: ${transactionNumber}`);
  await finishReceiptPrint(page);
});
