import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const viewports = [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 }
];

const packages = [{
  id: "sushi-50-60",
  stationType: "sushi_station",
  name: "Sushi Station 50–60 pax",
  description: "50-60 pax",
  pricePerPerson: 0,
  minPax: 50,
  maxPax: 60,
  items: { pricingType: "flat", pricingModel: "tier", flatPrice: 6000 },
  imageUrl: null
}];

test("capture the redesigned catering booking layout and summary states", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const body = url.pathname === "/api/catering/packages"
      ? { packages }
      : url.pathname === "/api/settings/system"
        ? { settings: { timezone: "Asia/Manila", minimum_catering_pax: 10, default_downpayment_percent: 50 } }
        : {};
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body)
    });
  });

  const screenshotDirectory = join(process.cwd(), "test-results", "catering-layout", "after");
  mkdirSync(screenshotDirectory, { recursive: true });
  await page.setViewportSize(viewports[0]);
  await page.goto("/catering/book", { waitUntil: "domcontentloaded" });
  const summary = page.locator("#catering-mobile-details");

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: join(screenshotDirectory, `${viewport.width}x${viewport.height}-disabled-collapsed.png`)
    });
    if (viewport.width < 768) {
      await summary.getByRole("button", { name: "Expand booking summary" }).click();
      await expect(summary.getByRole("button", { name: "Review request" })).toBeDisabled();
      await page.screenshot({
        path: join(screenshotDirectory, `${viewport.width}x${viewport.height}-disabled-expanded.png`)
      });
      await summary.getByRole("button", { name: "Collapse booking summary" }).click();
      await expect(summary.getByRole("button", { name: "Expand booking summary" })).toHaveAttribute("aria-expanded", "false");
    }
  }

  await page.getByRole("button", { name: /50–60 pax/ }).click();
  await page.locator(".catering-event-panel").getByLabel("Event Date *").fill("2099-01-01");
  await page.locator(".catering-event-panel").getByLabel("Event Time *").fill("18:00");
  await page.locator(".catering-event-panel").getByLabel("Type of Event *").selectOption("Wedding");
  await summary.getByRole("checkbox", { name: /understand this reservation is pending staff approval/i }).check();
  await expect(summary.getByRole("button", { name: "Review request" })).toBeEnabled();

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: join(screenshotDirectory, `${viewport.width}x${viewport.height}-enabled-collapsed.png`)
    });
    if (viewport.width < 768) {
      await summary.getByRole("button", { name: "Expand booking summary" }).click();
      await expect(summary.getByRole("button", { name: "Review request" })).toBeEnabled();
      await page.screenshot({
        path: join(screenshotDirectory, `${viewport.width}x${viewport.height}-enabled-expanded.png`)
      });
      if (viewport.width === 390) {
        const fiftyPercent = summary.getByRole("radio", { name: /^50%/ });
        await fiftyPercent.focus();
        await fiftyPercent.press("ArrowRight");
        await expect(summary.getByRole("radio", { name: /^100%/ })).toBeChecked();
        await expect(summary.locator(".catering-booking-price-summary")).toContainText("₱6,000.00");
        await page.screenshot({
          path: join(screenshotDirectory, `${viewport.width}x${viewport.height}-enabled-expanded-100-percent.png`)
        });
      }
      await summary.getByRole("button", { name: "Collapse booking summary" }).click();
    }
  }
});
