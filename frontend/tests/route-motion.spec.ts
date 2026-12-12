import { expect, test } from "@playwright/test";

test("customer route transitions use the same forward and back navigation flow", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('[data-route-motion="initial"]')).toBeVisible();

  const customerNavigation = page.getByRole("navigation", { name: "Customer navigation" }).first();
  await page.evaluate(() => window.scrollTo({ top: 480, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const savedScrollY = await page.evaluate(() => window.scrollY);
  await customerNavigation.getByRole("link", { name: "Menu", exact: true }).click();
  await expect(page).toHaveURL(/\/menu$/);
  await expect(page.getByRole("heading", { name: "Discover your next favorite bite" })).toBeVisible();
  await expect(page.locator('[data-route-motion="forward"]')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('[data-route-motion="back"]')).toBeVisible();
  await expect(customerNavigation.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(savedScrollY);
});

test("route navigation honors reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  const customerNavigation = page.getByRole("navigation", { name: "Customer navigation" }).first();
  await customerNavigation.getByRole("link", { name: "Menu", exact: true }).click();
  await expect(page).toHaveURL(/\/menu$/);
  await expect(page.getByRole("heading", { name: "Discover your next favorite bite" })).toBeVisible();

  const animationName = await page.locator(".app-route-motion").evaluate((element) =>
    getComputedStyle(element).animationName
  );
  expect(animationName).toBe("none");
});

test("route transitions remain interactive with four-times CPU throttling", async ({ page }) => {
  test.setTimeout(60_000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    const target = window as Window & {
      __routeFrameSamples?: number[];
    };
    target.__routeFrameSamples = [];
    const sampleFrame = (time: number) => {
      target.__routeFrameSamples?.push(time);
      requestAnimationFrame(sampleFrame);
    };
    requestAnimationFrame(sampleFrame);
  });

  await page.goto("/");
  const customerNavigation = page.getByRole("navigation", { name: "Customer navigation" }).first();
  await customerNavigation.getByRole("link", { name: "Menu", exact: true }).click();
  const forwardRoute = page.locator('[data-route-motion="forward"]');
  await expect(forwardRoute).toBeVisible();
  const startTime = await forwardRoute.evaluate(() => performance.now());
  await expect(page.getByRole("heading", { name: "Discover your next favorite bite" })).toBeVisible();
  await page.getByRole("button", { name: "Classic Roll", exact: true }).first().click();
  await page.waitForTimeout(350);

  const profile = await page.evaluate((start) => {
    const target = window as Window & { __routeFrameSamples?: number[] };
    const samples = (target.__routeFrameSamples ?? []).filter(
      (time) => time >= start && time <= start + 350
    );
    const intervals = samples.slice(1).map((time, index) => time - samples[index]);
    return {
      frames: samples.length,
      droppedFrames: intervals.filter((interval) => interval > 25).length,
      longestFrameMs: Math.max(0, ...intervals)
    };
  }, startTime);

  console.log(
    `4x CPU route profile: ${profile.frames} animation frames, ` +
    `${profile.droppedFrames} gaps above 25ms, longest gap ${profile.longestFrameMs.toFixed(1)}ms`
  );
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await cdp.detach();
});
