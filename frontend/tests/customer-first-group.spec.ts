import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/products", (route) => route.fulfill({ json: { products: [] } }));
});

test("menu images reserve space and its actions stay usable on phone screens", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/menu", { waitUntil: "domcontentloaded" });

  await expect(page.locator(".menu-product-art img").first()).toHaveAttribute("loading", "eager");
  await expect(page.locator(".menu-product-art img").nth(1)).toHaveAttribute("loading", "lazy");
  const imageFrame = await page.locator(".menu-product-art").first().boundingBox();
  expect(imageFrame).not.toBeNull();
  expect(Math.abs((imageFrame!.width / imageFrame!.height) - 4 / 3)).toBeLessThan(0.05);

  const favorite = page.getByRole("button", { name: "Save California Maki to your picks" }).first();
  const favoriteSize = await favorite.boundingBox();
  expect(favoriteSize?.width).toBeGreaterThanOrEqual(44);
  expect(favoriteSize?.height).toBeGreaterThanOrEqual(44);
  await favorite.click();
  await expect(page.getByRole("button", { name: "Remove California Maki from your picks" }).first())
    .toHaveAttribute("aria-pressed", "true");

  const pickupLink = page.getByRole("link", { name: /Order for pickup/ }).first();
  const pickupSize = await pickupLink.boundingBox();
  expect(pickupSize?.height).toBeGreaterThanOrEqual(44);
  await pickupLink.click();
  await expect(page).toHaveURL(/\/takeout$/);
});

test("menu returns home without waiting on a decorative curtain", async ({ page }) => {
  await page.goto("/menu", { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: /Back to home/i }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 500 });
  await expect(page.getByText("Heading home…")).toHaveCount(0);
});

test("reserve hub keeps both booking paths and adds a route to reservation status", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/reserve");

  await expect(page.getByRole("heading", { name: "How would you like to book?" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Book a table/ })).toHaveAttribute("href", "/reserve/book");
  await expect(page.getByRole("link", { name: /Book catering/ })).toHaveAttribute("href", "/catering/book");
  await expect(page.getByRole("link", { name: /Check reservation status/ })).toHaveAttribute("href", "/reservation/status");
});
