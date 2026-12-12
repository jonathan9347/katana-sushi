import { expect, test } from "@playwright/test";

test("development design preview exposes tokenized, accessible component states", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/dev/design");

  await expect(page.getByRole("heading", { name: "Design foundations" })).toBeVisible();
  await expect(page.locator(".design-preview__swatch")).toHaveCount(20);
  await expect(page.locator(".design-preview__price")).toHaveCSS("font-variant-numeric", /tabular-nums/);
  await expect(page.getByRole("button", { name: "Primary" })).toHaveCSS("min-height", "44px");

  const initialTheme = await page.locator("html").getAttribute("data-theme");
  const alternateTheme = initialTheme === "dark" ? "light" : "dark";
  await page.getByRole("button", { name: `Preview ${alternateTheme} theme` }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", alternateTheme);
  await page.getByRole("button", { name: `Preview ${initialTheme} theme` }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", initialTheme);

  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(page.getByRole("tabpanel")).toHaveText("Activity tab content");

  const searchableSelect = page.getByRole("combobox", { name: "Preview material" });
  await searchableSelect.fill("Tun");
  await page.getByRole("option", { name: "Tuna" }).click();
  await expect(searchableSelect).toHaveValue("Tuna");

  await page.getByRole("button", { name: "Open dialog" }).click();
  await expect(page.getByRole("dialog", { name: "Preview dialog" })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByRole("dialog", { name: "Preview dialog" })).toHaveCount(0);

  await page.getByRole("button", { name: "Open drawer" }).click();
  await expect(page.getByRole("dialog", { name: "Preview drawer" })).toBeVisible();
  await page.getByRole("button", { name: "Close drawer" }).click();
  await expect(page.getByRole("dialog", { name: "Preview drawer" })).toHaveCount(0);

  await page.getByRole("button", { name: "Success toast" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Preview success notification" })).toBeVisible();
});
