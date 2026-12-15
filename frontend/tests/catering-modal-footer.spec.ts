import { expect, test, type Page } from "@playwright/test";

type BookingState = {
  status: string;
  recorded: number;
  balance: number;
  can_decline?: boolean;
  can_record_payment?: boolean;
  can_approve?: boolean;
  can_cancel?: boolean;
  can_start?: boolean;
  can_end?: boolean;
  expectedActions: string[];
  hint?: string;
};

const states: Array<{ name: string; state: BookingState }> = [
  {
    name: "pending with no payment",
    state: {
      status: "pending_approval", recorded: 0, balance: 10000,
      can_decline: true, can_record_payment: true, can_approve: false,
      can_cancel: false, can_start: false, can_end: false,
      expectedActions: ["Decline request", "Record payment"]
    }
  },
  {
    name: "pending below the required amount",
    state: {
      status: "pending_approval", recorded: 1000, balance: 9000,
      can_decline: false, can_record_payment: true, can_approve: false,
      can_cancel: false, can_start: false, can_end: false,
      expectedActions: ["Record payment"], hint: "Required for approval"
    }
  },
  {
    name: "pending at the required amount",
    state: {
      status: "pending_approval", recorded: 5000, balance: 5000,
      can_decline: false, can_record_payment: true, can_approve: true,
      can_cancel: false, can_start: false, can_end: false,
      expectedActions: ["Approve request", "Record payment"]
    }
  },
  {
    name: "approved",
    state: {
      status: "approved", recorded: 5000, balance: 5000,
      can_decline: false, can_record_payment: true, can_approve: false,
      can_cancel: true, can_start: true, can_end: false,
      expectedActions: ["Cancel event", "Start event", "Record payment"]
    }
  },
  {
    name: "started with a balance",
    state: {
      status: "in_progress", recorded: 5000, balance: 5000,
      can_decline: false, can_record_payment: true, can_approve: false,
      can_cancel: false, can_start: false, can_end: false,
      expectedActions: ["Record payment"]
    }
  },
  {
    name: "started with no balance",
    state: {
      status: "in_progress", recorded: 10000, balance: 0,
      can_decline: false, can_record_payment: false, can_approve: false,
      can_cancel: false, can_start: false, can_end: true,
      expectedActions: ["End event"]
    }
  },
  {
    name: "terminal",
    state: {
      status: "cancelled", recorded: 5000, balance: 5000,
      can_decline: false, can_record_payment: false, can_approve: false,
      can_cancel: false, can_start: false, can_end: false,
      expectedActions: []
    }
  }
];

async function setUpCateringModal(page: Page, initialState: BookingState) {
  let bookingState = initialState;
  await page.context().addInitScript(() => {
    localStorage.setItem("katana_token", "playwright-token");
    localStorage.setItem("katana_role", "admin");
    localStorage.setItem("katana_user", JSON.stringify({
      id: "staff-1",
      email: "staff@example.test",
      name: "Test Staff",
      role: "admin"
    }));
  });

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/staff/reservations/overview") {
      await route.fulfill({
        json: {
          reservations: [{
            id: "catering-booking-1",
            type: "catering",
            reference: "CAT-TEST-1",
            customer_name: "Test Catering Guest",
            date: "2099-01-10T00:00:00.000Z",
            time: "12:00",
            guests: 30,
            status: bookingState.status === "cancelled" ? "pending_approval" : bookingState.status,
            table_numbers: [],
            package_name: "Sushi Station"
          }]
        }
      });
      return;
    }
    if (url.pathname === "/api/staff/catering/reservations" && route.request().method() === "GET") {
      await route.fulfill({
        json: {
          reservations: [{
            id: "catering-booking-1",
            reservation_id: "CAT-TEST-1",
            customer_name: "Test Catering Guest",
            customer_phone: "09123456789",
            customer_email: "guest@example.test",
            confirmed_date: "2099-01-10T00:00:00.000Z",
            event_time: "12:00",
            package_total: 10000,
            total_price: 10000,
            payment_plan: "downpayment",
            payment_plan_percent: 50,
            required_payment_amount: 5000,
            required_amount: 5000,
            amount_due_to_confirm: Math.max(5000 - bookingState.recorded, 0),
            net_paid: bookingState.recorded,
            recorded_amount: bookingState.recorded,
            remaining_balance: bookingState.balance,
            payment_status: bookingState.balance === 0 ? "Paid" : "Unpaid",
            status: bookingState.status,
            headcount: 30,
            inquiry: { status: "pending" },
            package: { name: "Sushi Station" },
            package_snapshot: [],
            payment_history: [],
            ...bookingState
          }]
        }
      });
      return;
    }
    if (url.pathname.endsWith("/activity")) {
      await route.fulfill({ json: { activity: [] } });
      return;
    }
    const action = url.pathname.match(/\/api\/staff\/catering\/reservations\/catering-booking-1\/(approve|decline|cancel|start-event|complete)$/)?.[1];
    if (action && route.request().method() === "PUT") {
      const nextState: Record<string, BookingState> = {
        approve: states[3].state,
        decline: { ...states[6].state, status: "declined" },
        cancel: states[6].state,
        "start-event": states[4].state,
        complete: { ...states[6].state, status: "completed" }
      };
      bookingState = nextState[action];
      await new Promise((resolve) => setTimeout(resolve, 100));
      await route.fulfill({ json: { reservation: { status: bookingState.status } } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/reservations?view=catering");
  await expect(page.getByRole("heading", { name: "Upcoming catering" })).toBeVisible();
  await page.getByRole("button", { name: /Test Catering Guest/ }).click();
  await page.getByRole("button", { name: "Open actions" }).click();
  await expect(page.locator(".staff-details-dialog")).toBeVisible();
}

for (const { name, state } of states) {
  test(`catering footer shows the exact actions for ${name}`, async ({ page }) => {
    await setUpCateringModal(page, state);
    const footer = page.locator(".staff-details-footer");
    const buttonNames = (await footer.getByRole("button").allTextContents()).map((label) => label.trim());

    expect(buttonNames).toEqual(["Print receipt", ...state.expectedActions, "Close"]);
    await expect(footer.getByRole("button", { name: "Record payment", exact: true })).toHaveCount(
      state.expectedActions.filter((label) => label === "Record payment").length
    );
    await expect(footer.locator("button:disabled")).toHaveCount(0);
    await expect(footer.getByText(/Confirm booking|Start event —|End event —|Review booking/)).toHaveCount(0);
    if (state.hint) await expect(footer).toContainText(state.hint);
  });
}

test("catering action confirmation refreshes the modal state", async ({ page }) => {
  await setUpCateringModal(page, states[2].state);
  const footer = page.locator(".staff-details-footer");

  await footer.getByRole("button", { name: "Approve request", exact: true }).click();
  await expect(footer.getByRole("button", { name: "Approving..." })).toBeVisible();
  await expect(page.locator(".staff-details-status")).toContainText("Approved");
  await expect(page.locator(".staff-balance-chip")).toContainText("₱5,000.00");
  await expect(footer.getByRole("button", { name: "Start event", exact: true })).toBeVisible();
  await expect(footer.getByRole("button", { name: "Approve request", exact: true })).toHaveCount(0);
});

test("declining a pending booking closes its details and removes it from active bookings", async ({ page }) => {
  await setUpCateringModal(page, states[0].state);

  await page.locator(".staff-details-footer")
    .getByRole("button", { name: "Decline request", exact: true })
    .click();
  const confirmation = page.getByRole("dialog", { name: "Decline request" });
  await confirmation.getByRole("button", { name: "Decline request", exact: true }).click();

  await expect(page.locator(".staff-details-dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Test Catering Guest/ })).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("declined and removed from active bookings");
});

test("pending booking can open the existing manual payment dialog", async ({ page }) => {
  await setUpCateringModal(page, states[0].state);
  await page.locator(".staff-details-footer")
    .getByRole("button", { name: "Record payment", exact: true })
    .click();

  const paymentDialog = page.getByRole("dialog", { name: /Record payment/ });
  await expect(paymentDialog.getByRole("spinbutton", { name: "Amount received" })).toBeEnabled();
  await expect(paymentDialog.getByRole("button", { name: "Confirm payment" })).toBeEnabled();
  await expect(paymentDialog).toContainText("Payment does not approve the booking automatically.");
});

test("pending booking keeps decline and payment when optional API flags are missing", async ({ page }) => {
  const state: BookingState = {
    status: "pending",
    recorded: 0,
    balance: 10000,
    can_decline: undefined,
    can_record_payment: undefined,
    can_approve: undefined,
    can_cancel: undefined,
    can_start: undefined,
    can_end: undefined,
    expectedActions: []
  };
  await setUpCateringModal(page, state);
  const footer = page.locator(".staff-details-footer");

  await expect(footer.getByRole("button", { name: "Decline request", exact: true })).toBeVisible();
  await expect(footer.getByRole("button", { name: "Record payment", exact: true })).toBeVisible();
  await expect(footer.locator("button:disabled")).toHaveCount(0);
});

test("catering booking search matches short booking IDs and payment Txn IDs without separators", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("katana_token", "playwright-token");
    localStorage.setItem("katana_role", "admin");
    localStorage.setItem("katana_user", JSON.stringify({
      id: "admin-1",
      email: "admin@example.test",
      name: "Test Admin",
      role: "admin"
    }));
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/staff/catering/reservations" && route.request().method() === "GET") {
      await route.fulfill({
        json: {
          reservations: [{
            id: "booking-1",
            reservation_id: "C-7K3QX9AB",
            customer_name: "Searchable Catering Guest",
            confirmed_date: "2099-01-10T00:00:00.000Z",
            event_time: "12:00",
            package_total: 10000,
            total_price: 10000,
            payment_plan: "downpayment",
            payment_plan_percent: 50,
            required_payment_amount: 5000,
            required_amount: 5000,
            amount_due_to_confirm: 0,
            net_paid: 5000,
            recorded_amount: 5000,
            remaining_balance: 5000,
            payment_status: "Partial",
            status: "confirmed",
            headcount: 30,
            package: { name: "Sushi Station" },
            payment_history: [{
              id: "payment-1",
              payment_stage: "downpayment",
              method: "cash",
              amount: 5000,
              transaction_number: "M-2J3K4M5N"
            }]
          }]
        }
      });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("/staff/catering");
  const search = page.getByRole("searchbox", { name: "Search catering bookings" });
  const booking = page.getByRole("button", { name: /C-7K3QX9AB Searchable Catering Guest/ });
  await expect(booking).toBeVisible();
  await search.fill("c 7k3");
  await expect(booking).toBeVisible();
  await search.fill("m 2j3 k4m");
  await expect(booking).toBeVisible();
  await search.fill("unknown");
  await expect(booking).toHaveCount(0);
  await expect(page.getByText("No catering bookings match these filters.")).toBeVisible();
});

for (const confirmationCase of [
  { action: "Decline request", dialog: "Decline request", state: states[0].state },
  { action: "Cancel event", dialog: "Cancel event", state: states[3].state },
  { action: "Start event", dialog: "Start event", state: states[3].state },
  { action: "End event", dialog: "End event", state: states[5].state }
]) {
  test(`${confirmationCase.action} uses a two-button confirmation`, async ({ page }) => {
    await setUpCateringModal(page, confirmationCase.state);
    const footer = page.locator(".staff-details-footer");

    await footer.getByRole("button", { name: confirmationCase.action, exact: true }).click();
    const confirmation = page.getByRole("dialog", { name: confirmationCase.dialog });
    await expect(confirmation.getByRole("button")).toHaveCount(2);
    await expect(confirmation.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
    await expect(confirmation.getByRole("button", { name: confirmationCase.action, exact: true })).toBeVisible();
  });
}
