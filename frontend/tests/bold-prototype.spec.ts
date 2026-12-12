import { expect, test } from "@playwright/test";

test("development prototype previews all four screens and core interactions", async ({ page }) => {
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/api(?:\/|$)/.test(new URL(request.url()).pathname)) apiRequests.push(request.url());
  });

  await page.goto("/dev/prototype");
  await expect(page.getByRole("heading", { name: /made with intention/i })).toBeVisible();
  await expect(page.getByText("Development-only preview")).toBeVisible();
  await expect.poll(() => page.locator(".bp-home-hero-image").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Menu + cart" }).click();
  await expect(page.getByRole("heading", { name: "The menu." })).toBeVisible();
  const aburiChip = page.getByRole("navigation", { name: "Menu categories" }).getByRole("button", { name: "Aburi" });
  await aburiChip.click();
  await expect(aburiChip).toHaveAttribute("aria-current", "location");
  await page.getByRole("button", { name: "View Salmon Aburi details" }).click();
  await expect(page.getByRole("dialog", { name: "Salmon Aburi" })).toBeVisible();
  await expect.poll(() => page.locator(".bp-sheet-product-image").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Increase quantity" }).click();
  await page.getByRole("button", { name: /add to your order/i }).click();
  await expect(page.getByRole("status")).toContainText("Salmon Aburi added to your order");
  await page.getByRole("button", { name: "Open cart, 2 items" }).click();
  await expect(page.getByRole("dialog", { name: "Your order" })).toContainText("Salmon Aburi");
  await page.getByRole("button", { name: "Close sheet" }).click();

  await page.getByRole("button", { name: "Go back one preview" }).click();
  await expect(page.getByRole("heading", { name: /made with intention/i })).toBeVisible();
  await page.getByRole("button", { name: "Reservation flow" }).click();
  await expect(page.getByRole("heading", { name: /make a reservation/i })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Name")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Confirm preview" }).click();
  await expect(page.getByRole("heading", { name: /see you at the table/i })).toBeVisible();

  await page.getByRole("button", { name: "Staff dashboard" }).click();
  await expect(page.getByRole("heading", { name: /good afternoon, aiko/i })).toBeVisible();
  await page.getByRole("button", { name: "Phone" }).click();
  const frameWidth = await page.locator(".bp-device-frame").evaluate((element) => element.getBoundingClientRect().width);
  expect(frameWidth).toBeLessThanOrEqual(390);
  await expect(page.getByRole("navigation", { name: "Staff navigation" })).toBeVisible();
  await page.getByRole("button", { name: /replay skeleton/i }).click();
  await expect(page.getByRole("status", { name: "Loading preview" })).toBeVisible();
  expect(apiRequests).toEqual([]);
});
