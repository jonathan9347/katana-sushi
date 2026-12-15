import { expect, test } from "@playwright/test";

test("public pickup status accepts a separator-free partial reference and sends its phone", async ({ page }) => {
  let lookupPath = "";
  let lookupPhone = "";
  await page.route("**/api/takeout/orders/**", async (route) => {
    const url = new URL(route.request().url());
    lookupPath = url.pathname;
    lookupPhone = url.searchParams.get("phone") ?? "";
    await route.fulfill({
      json: {
        order: {
          status: "ready",
          payment_plan: "pay_at_pickup",
          payment_status: "unpaid",
          ready_at: "2026-12-11T18:43:00+08:00",
          pickup_time: null,
          total: 220,
          items: []
        }
      }
    });
  });

  await page.goto("/reservation/status");
  await page.getByLabel("Booking ID").fill("p 7k3q");
  await page.getByLabel("Phone used for pickup").fill("09123456789");
  await page.getByRole("button", { name: "Check status" }).click();

  await expect(page.getByRole("heading", { name: "Ready for pickup" })).toBeVisible();
  expect(lookupPath).toBe("/api/takeout/orders/P7K3Q");
  expect(lookupPhone).toBe("09123456789");
});

test("public status routes new table and catering IDs to their existing lookups", async ({ page }) => {
  const lookups: string[] = [];
  await page.route("**/api/reservations/status/**", async (route) => {
    lookups.push(new URL(route.request().url()).pathname);
    await route.fulfill({ json: { status: "confirmed" } });
  });
  await page.route("**/api/catering/reservations/status/**", async (route) => {
    lookups.push(new URL(route.request().url()).pathname);
    await route.fulfill({ json: { status: "confirmed" } });
  });

  await page.goto("/reservation/status?bookingId=R-7K3QX9AB");
  await expect(page.getByRole("heading", { name: "Table confirmed" })).toBeVisible();
  await page.goto("/reservation/status?bookingId=C-7K3QX9AB");
  await expect(page.getByRole("heading", { name: "Booking confirmed" })).toBeVisible();

  expect([...new Set(lookups)]).toEqual([
    "/api/reservations/status/R-7K3QX9AB",
    "/api/catering/reservations/status/C-7K3QX9AB"
  ]);
});

test("public status searches an unprefixed four-character fragment across reference types", async ({ page }) => {
  const lookups = new Set<string>();
  let pickupPhone = "";
  await page.route("**/api/reservations/status/**", async (route) => {
    lookups.add("table");
    await route.fulfill({ status: 404, json: { message: "Booking not found" } });
  });
  await page.route("**/api/catering/reservations/status/**", async (route) => {
    lookups.add("catering");
    await route.fulfill({ status: 404, json: { message: "Booking not found" } });
  });
  await page.route("**/api/takeout/orders/**", async (route) => {
    const url = new URL(route.request().url());
    lookups.add(url.pathname);
    pickupPhone = url.searchParams.get("phone") ?? "";
    await route.fulfill({
      json: {
        order: {
          status: "ready",
          payment_plan: "pay_at_pickup",
          payment_status: "unpaid",
          ready_at: null,
          pickup_time: null,
          total: 220,
          items: []
        }
      }
    });
  });

  await page.goto("/reservation/status");
  await page.getByLabel("Booking ID").fill("7k3q");
  await page.getByLabel("Phone used for pickup").fill("09123456789");
  await page.getByRole("button", { name: "Check status" }).click();

  await expect(page.getByRole("heading", { name: "Ready for pickup" })).toBeVisible();
  expect([...lookups].sort()).toEqual(["/api/takeout/orders/7K3Q", "catering", "table"].sort());
  expect(pickupPhone).toBe("09123456789");
});
