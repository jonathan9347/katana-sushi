import { expect, test, type Locator, type Page } from "@playwright/test";

const tables = [
  ...Array.from({ length: 10 }, (_, index) => {
    const table_number = index + 1;
    return {
      id: `table-extra-${table_number}`,
      table_number,
      capacity: 4,
      status: "available",
      linked_to_table_id: null,
      unavailable_reason: null,
      active_session: null
    };
  }),
  {
    id: "table-1",
    table_number: 11,
    capacity: 4,
    status: "occupied",
    linked_to_table_id: null,
    unavailable_reason: null,
    active_session: {
      id: "session-1",
      display_order_id: "01",
      guests: [{ id: "guest-1" }],
      orders: [{
        order_type: "unlimited",
        items: [{ unit_price: 0 }, { unit_price: 100 }]
      }],
      unlimited_sessions: [{ status: "active" }]
    }
  },
  {
    id: "table-2",
    table_number: 12,
    capacity: 4,
    status: "available",
    linked_to_table_id: null,
    unavailable_reason: null,
    active_session: null
  },
  {
    id: "table-3",
    table_number: 13,
    capacity: 4,
    status: "unavailable",
    linked_to_table_id: "table-1",
    unavailable_reason: "linked",
    active_session: null
  },
  {
    id: "table-4",
    table_number: 14,
    capacity: 4,
    status: "available",
    linked_to_table_id: null,
    unavailable_reason: null,
    active_session: null
  },
  ...Array.from({ length: 2 }, (_, index) => {
    const table_number = index + 15;
    return {
      id: `table-${table_number}`,
      table_number,
      capacity: 4,
      status: "available",
      linked_to_table_id: null,
      unavailable_reason: null,
      active_session: null
    };
  })
];

async function openPosWithTableMocks(
  page: Page,
  role = "cashier",
  onCreateTable: (capacity: number) => void = () => {},
  onSeat: (tableId: string) => void = () => {},
  onCombine: (sourceTableId: string, targetTableId: string) => void = () => {},
  includeUnlimitedSession = false,
  onAvailabilityChange: (tableId: string, status: string) => void = () => {},
  onUncombine: (tableId: string) => void = () => {},
  productCount = 1,
  sessionOrders: Array<{
    id: string;
    order_number: string;
    status: string;
    order_type: string;
    items: Array<{
      id: string;
      name_snapshot: string;
      quantity: number;
      unit_price: number;
      total_price: number;
    }>;
  }> = [],
  manyCategorySevenItems = false,
  soldOutFirstProduct = false,
  productCategories: string[] = []
) {
  const mockedTables = tables.map((table) => {
    const rootId = table.linked_to_table_id ?? table.id;
    const groupMembers = tables.filter((candidate) => (candidate.linked_to_table_id ?? candidate.id) === rootId);
    const rootSession = table.linked_to_table_id
      ? tables.find((candidate) => candidate.id === rootId)?.active_session ?? null
      : table.active_session;
    return {
      ...table,
      combined_capacity: groupMembers.reduce((total, member) => total + member.capacity, 0),
      combined_table_numbers: groupMembers.map((member) => member.table_number).sort((left, right) => left - right),
      active_session: rootSession
        ? {
            ...rootSession,
            unlimited_sessions: includeUnlimitedSession ? [{ status: "active" }] : []
          }
        : null
    };
  });
  let createdSession: {
    id: string;
    status: string;
    table_id: string;
    table: { id: string; table_number: number; capacity: number };
    guests: Array<{ id: string; guest_number: number }>;
    orders: unknown[];
    unlimited_sessions: unknown[];
  } | null = null;
  await page.addInitScript((storedRole) => {
    localStorage.setItem("katana_token", "playwright-token");
    localStorage.setItem("katana_role", storedRole);
    localStorage.setItem("katana_user", JSON.stringify({
      id: "staff-1",
      email: "staff@example.test",
      name: "Test Staff",
      role: storedRole
    }));
  }, role);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/products") {
      await route.fulfill({ json: { products: Array.from({ length: productCount }, (_, index) => ({
        id: `product-${index + 1}`,
        name: index === 0 ? "California Roll" : `POS Product ${index + 1}`,
        category: productCategories[index] ?? (productCount === 1
          ? "Sushi"
          : manyCategorySevenItems && index < 20
            ? "Category 07"
            : `Category ${String(Math.floor(index / 2) + 1).padStart(2, "0")}`),
        price: 100,
        is_available: true,
        available_stock: soldOutFirstProduct && index === 0 ? 0 : 10,
        cart_compatibility: {
          a_la_carte: { allowed: true, classification: "a_la_carte_only" },
          unlimited: { allowed: false, classification: "a_la_carte_only" }
        }
      })) } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables" && route.request().method() === "GET") {
      await route.fulfill({ json: { tables: mockedTables } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "GET") {
      await route.fulfill({ json: { sessions: [{
        id: "session-1",
        status: "active",
        table_id: "table-1",
        table: { id: "table-1", table_number: 11, capacity: 4 },
        guests: [{ id: "guest-1", guest_number: 1 }],
        orders: sessionOrders,
        unlimited_sessions: includeUnlimitedSession ? [{
          id: "unlimited-1",
          pax_count: 2,
          price_per_pax: 700,
          status: "active",
          ends_at: new Date(Date.now() + 90 * 60_000).toISOString(),
          first_round_at: null,
          extensions: []
        }] : []
      }, ...(createdSession ? [createdSession] : [])] } });
      return;
    }
    if (url.pathname === "/api/admin/unlimited/settings") {
      await route.fulfill({ json: { settings: { price_per_person: 700, extension_minutes: 30 } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/upcoming-reservations") {
      await route.fulfill({ json: { reservations: [
        {
          id: "reservation-1",
          time: "07:30 PM",
          customer_name: "Ava Guest",
          party_size: 3,
          table_numbers: [12],
          temporary_table_numbers: [],
          state: "late"
        },
        {
          id: "reservation-2",
          time: "07:00 PM",
          customer_name: "Milo Booked",
          party_size: 2,
          table_numbers: [11],
          temporary_table_numbers: [],
          state: "arrived"
        }
      ] } });
      return;
    }
    if (url.pathname === "/api/pos/dining/sessions" && route.request().method() === "POST") {
      const tableId = route.request().postDataJSON().tableId as string;
      onSeat(tableId);
      createdSession = {
        id: "session-new",
        status: "active",
        table_id: tableId,
        table: { id: tableId, table_number: 14, capacity: 4 },
        guests: [],
        orders: [],
        unlimited_sessions: []
      };
      await route.fulfill({ status: 201, json: { session: { id: "session-new" } } });
      return;
    }
    if (url.pathname === "/api/pos/dining/tables" && route.request().method() === "POST") {
      const capacity = route.request().postDataJSON().capacity as number;
      onCreateTable(capacity);
      await route.fulfill({ status: 201, json: { table: { ...mockedTables[3], id: "table-5", table_number: 17 } } });
      return;
    }
    const availabilityMatch = url.pathname.match(/^\/api\/pos\/dining\/tables\/([^/]+)\/availability$/);
    if (availabilityMatch && route.request().method() === "PATCH") {
      const tableId = decodeURIComponent(availabilityMatch[1]);
      const status = route.request().postDataJSON().status as string;
      const selected = mockedTables.find((table) => table.id === tableId);
      if (selected) {
        const rootId = selected.linked_to_table_id ?? selected.id;
        const group = mockedTables.filter((table) => (table.linked_to_table_id ?? table.id) === rootId);
        for (const table of group) {
          table.status = status;
          table.unavailable_reason = status === "unavailable" ? "Unavailable" : null;
        }
      }
      onAvailabilityChange(tableId, status);
      await route.fulfill({ json: { table: selected ?? null } });
      return;
    }
    const uncombineMatch = url.pathname.match(/^\/api\/pos\/dining\/tables\/([^/]+)\/uncombine$/);
    if (uncombineMatch && route.request().method() === "POST") {
      const tableId = decodeURIComponent(uncombineMatch[1]);
      const group = mockedTables.filter((table) => (table.linked_to_table_id ?? table.id) === tableId);
      if (group.some((table) => table.active_session)) {
        await route.fulfill({
          status: 409,
          json: { message: "A table group with an active session cannot be uncombined." }
        });
        return;
      }
      for (const table of group) {
        table.status = "available";
        table.linked_to_table_id = null;
        table.unavailable_reason = null;
        table.combined_table_numbers = [table.table_number];
        table.combined_capacity = table.capacity;
      }
      onUncombine(tableId);
      await route.fulfill({ json: { table_ids: group.map((table) => table.id) } });
      return;
    }
    const combineMatch = url.pathname.match(/^\/api\/pos\/dining\/tables\/([^/]+)\/combine$/);
    if (combineMatch && route.request().method() === "POST") {
      const sourceTableId = decodeURIComponent(combineMatch[1]);
      const targetTableId = route.request().postDataJSON().targetTableId as string;
      const source = mockedTables.find((table) => table.id === sourceTableId);
      const target = mockedTables.find((table) => table.id === targetTableId);
      if (source && target) {
        const groupNumbers = [...new Set([
          ...(target.combined_table_numbers ?? [target.table_number]),
          source.table_number
        ])].sort((left, right) => left - right);
        const combinedCapacity = (target.combined_capacity ?? target.capacity) + source.capacity;
        source.status = "unavailable";
        source.linked_to_table_id = target.id;
        source.unavailable_reason = `Combined with Table ${target.table_number}`;
        source.active_session = target.active_session;
        for (const member of mockedTables.filter((table) =>
          table.id === target.id || table.linked_to_table_id === target.id
        )) {
          member.combined_table_numbers = groupNumbers;
          member.combined_capacity = combinedCapacity;
        }
      }
      onCombine(sourceTableId, targetTableId);
      await route.fulfill({ status: 200, json: { table_ids: [sourceTableId, targetTableId] } });
      return;
    }
    await route.fulfill({ json: {} });
  });
  await page.goto("/staff/pos");
}

test("POS category tabs follow the custom order and normalize category names", async ({ page }) => {
  const productCategories = [
    "  bEvErAgE  ",
    "Baked   Sushi",
    "Nigiri",
    "Hoso Maki",
    "  GYOZAI  ",
    "Futo   Maki",
    "Classic Roll",
    "Fried Roll",
    "Special Roll",
    "Sashimi",
    "Gyozai",
    "New salad",
    "Beverage"
  ];
  await openPosWithTableMocks(
    page,
    "cashier",
    undefined,
    undefined,
    undefined,
    false,
    undefined,
    undefined,
    productCategories.length,
    [],
    false,
    false,
    productCategories
  );
  await page.getByRole("button", { name: "Dine-in walk-in", exact: true }).click();

  const categoryTabs = page.getByRole("group", { name: "Filter menu by category" }).getByRole("button");
  const tabNames = await categoryTabs.evaluateAll((buttons) =>
    buttons.map((button) => button.childNodes[0]?.textContent?.trim() ?? "")
  );
  expect(tabNames).toEqual([
    "All",
    "Classic Roll",
    "Gyozai",
    "Special Roll",
    "Fried Roll",
    "Futo Maki",
    "Hoso Maki",
    "Baked Sushi",
    "New salad",
    "Nigiri",
    "Sashimi",
    "Beverage"
  ]);
  await expect(categoryTabs.nth(2).locator("span")).toHaveText("2");
  await expect(categoryTabs.last().locator("span")).toHaveText("2");

  await categoryTabs.nth(2).click();
  await expect(page.locator(".pos-menu-item")).toHaveCount(2);
});

test("compact cart header and scrolling item list fit laptop and tablet viewports", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openPosWithTableMocks(page, "cashier", undefined, undefined, undefined, false, undefined, undefined, 8);
  await page.getByRole("button", { name: "Dine-in walk-in", exact: true }).click();

  const cartPanel = page.getByTestId("pos-cart-panel");
  await expect(page.getByRole("heading", { name: "Order", exact: true })).toHaveCount(0);

  const viewports = [
    { width: 1366, height: 768 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 }
  ];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await cartPanel.scrollIntoViewIfNeeded();
    await expect(cartPanel.locator(".pos-cart-empty")).toBeVisible();
    await expect(cartPanel.locator(".pos-order-footer")).toBeVisible();
  }

  await page.setViewportSize(viewports[0]);
  const products = page.locator(".pos-menu-item");
  await expect(products).toHaveCount(8);
  for (let index = 0; index < 8; index += 1) {
    await products.nth(index).click();
  }
  await expect(cartPanel.locator(".pos-cart-lines .pos-cart-line")).toHaveCount(8);

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await cartPanel.scrollIntoViewIfNeeded();
    const layout = await cartPanel.evaluate((panel) => {
      const header = panel.querySelector<HTMLElement>(".pos-order-header")!;
      const context = header.querySelector<HTMLElement>(".pos-order-header-context")!;
      const actions = header.querySelector<HTMLElement>(".pos-order-header-actions")!;
      const list = panel.querySelector<HTMLElement>(".pos-cart-lines")!;
      const footer = panel.querySelector<HTMLElement>(".pos-order-footer")!;
      const listRect = list.getBoundingClientRect();
      const footerRect = footer.getBoundingClientRect();
      const contextRect = context.getBoundingClientRect();
      const actionsRect = actions.getBoundingClientRect();
      return {
        headerHeight: header.getBoundingClientRect().height,
        contextCenter: (contextRect.top + contextRect.bottom) / 2,
        actionsCenter: (actionsRect.top + actionsRect.bottom) / 2,
        visibleRows: Array.from(list.querySelectorAll<HTMLElement>(".pos-cart-line"))
          .filter((row) => {
            const rect = row.getBoundingClientRect();
            return rect.top >= listRect.top - 1 && rect.bottom <= listRect.bottom + 1;
          }).length,
        rowHeight: Math.min(...Array.from(
          list.querySelectorAll<HTMLElement>(".pos-cart-line"),
          (row) => row.getBoundingClientRect().height
        )),
        quantityButtonSize: Math.min(...Array.from(
          list.querySelectorAll<HTMLElement>(".pos-quantity-stepper button"),
          (button) => Math.min(button.getBoundingClientRect().width, button.getBoundingClientRect().height)
        )),
        footerInViewport: footerRect.top >= 0 && footerRect.bottom <= window.innerHeight
      };
    });

    expect(layout.headerHeight).toBeLessThanOrEqual(52);
    expect(Math.abs(layout.contextCenter - layout.actionsCenter)).toBeLessThanOrEqual(4);
    expect(layout.visibleRows).toBeGreaterThanOrEqual(5);
    expect(layout.rowHeight).toBeGreaterThanOrEqual(40);
    expect(layout.quantityButtonSize).toBeGreaterThanOrEqual(40);
    expect(layout.footerInViewport).toBe(true);
    await expect(page.getByRole("heading", { name: "Order", exact: true })).toHaveCount(0);
  }
});

test("menu product dragging adds once per drop and tapping still adds", async ({ page }) => {
  await openPosWithTableMocks(page, "cashier", undefined, undefined, undefined, false, undefined, undefined, 1);
  await page.getByRole("button", { name: "Dine-in walk-in", exact: true }).click();

  const product = page.locator(".pos-menu-item").first();
  const cartPanel = page.getByTestId("pos-cart-panel");
  await product.dragTo(cartPanel);
  await expect(cartPanel.locator(".pos-cart-line-name")).toHaveText("California Roll");
  await expect(cartPanel.locator(".pos-quantity-stepper")).toContainText("1");

  await product.dragTo(cartPanel);
  await expect(cartPanel.locator(".pos-quantity-stepper")).toContainText("2");

  await product.dragTo(page.locator(".pos-menu-header"));
  await expect(cartPanel.locator(".pos-quantity-stepper")).toContainText("2");

  await product.click();
  await expect(cartPanel.locator(".pos-quantity-stepper")).toContainText("3");

  await cartPanel.getByRole("button", { name: "Increase California Roll" }).click();
  await expect(cartPanel.locator(".pos-quantity-stepper")).toContainText("4");

  await product.focus();
  await page.keyboard.press("Enter");
  await expect(cartPanel.locator(".pos-quantity-stepper")).toContainText("5");
});

test("sold-out menu products cannot be dragged into the cart", async ({ page }) => {
  await openPosWithTableMocks(page, "cashier", undefined, undefined, undefined, false, undefined, undefined, 1, [], false, true);
  await page.getByRole("button", { name: "Dine-in walk-in", exact: true }).click();

  const product = page.locator(".pos-menu-item").first();
  const cartPanel = page.getByTestId("pos-cart-panel");
  await expect(product).toBeDisabled();
  await expect(product).toHaveAttribute("draggable", "false");
  await expect(cartPanel.locator(".pos-cart-line")).toHaveCount(0);
});

test("touch press-and-hold can drag a menu product to the cart on a tablet viewport", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openPosWithTableMocks(page, "cashier", undefined, undefined, undefined, false, undefined, undefined, 1);
  await page.getByRole("button", { name: "Dine-in walk-in", exact: true }).click();

  const product = page.locator(".pos-menu-item").first();
  const cartPanel = page.getByTestId("pos-cart-panel");
  await product.scrollIntoViewIfNeeded();
  const start = await product.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
  });
  const pointerId = 41;
  await product.evaluate((element, point) => {
    element.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 41,
      pointerType: "touch",
      isPrimary: true,
      clientX: point.x,
      clientY: point.y
    }));
  }, start);
  await page.waitForTimeout(225);

  for (let attempt = 0; attempt < 80; attempt += 1) {
    const cartBounds = await cartPanel.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return { top: bounds.top, bottom: bounds.bottom };
    });
    if (cartBounds.top >= 0 && cartBounds.bottom <= 768) break;
    await page.evaluate((id) => {
      window.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true,
        pointerId: id,
        pointerType: "touch",
        isPrimary: true,
        clientX: window.innerWidth / 2,
        clientY: window.innerHeight - 24
      }));
    }, pointerId);
  }

  const target = await cartPanel.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
  });
  await page.evaluate(({ id, x, y }) => {
    window.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true,
      pointerId: id,
      pointerType: "touch",
      isPrimary: true,
      clientX: x,
      clientY: y
    }));
  }, { id: pointerId, ...target });
  await expect(page.locator(".pos-product-drag-preview-touch")).toBeVisible();
  await expect(cartPanel).toHaveClass(/is-drop-target/);
  await expect(cartPanel.getByText("Drop to add")).toBeVisible();
  await page.evaluate(({ id, x, y }) => {
    window.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: id,
      pointerType: "touch",
      isPrimary: true,
      clientX: x,
      clientY: y
    }));
  }, { id: pointerId, ...target });

  await expect(cartPanel.locator(".pos-cart-line-name")).toHaveText("California Roll");
  await expect(cartPanel.locator(".pos-quantity-stepper")).toContainText("1");
});

test("dropping a product on an existing table switches to Confirm and print", async ({ page }) => {
  await openPosWithTableMocks(page, "cashier", undefined, undefined, undefined, false, undefined, undefined, 1);
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("button", { name: "Select Tables 11 + 13, Occupied" }).click();

  const cartPanel = page.getByTestId("pos-cart-panel");
  await page.locator(".pos-menu-item").first().dragTo(cartPanel);
  await expect(cartPanel.getByRole("button", { name: "Confirm and print", exact: true })).toBeVisible();
});

async function expectTileDoesNotOverflow(tile: Locator) {
  const dimensions = await tile.evaluate((element) => ({
    clientHeight: element.clientHeight,
    clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight,
    scrollWidth: element.scrollWidth
  }));
  expect(dimensions.scrollHeight).toBeLessThanOrEqual(dimensions.clientHeight);
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
}

test("walk-in board is a pure status grid and stages free-table choice without seating", async ({ page }) => {
  let sessionCreationCount = 0;
  await openPosWithTableMocks(page, "cashier", undefined, () => { sessionCreationCount += 1; });
  await page.setViewportSize({ width: 768, height: 900 });

  await page.getByRole("button", { name: "Dine-in walk-in", exact: true }).click();
  await page.getByRole("button", { name: /California Roll/ }).click();
  await page.getByRole("button", { name: "Proceed" }).click();

  const tableBoard = page.getByRole("region", { name: "Table board" });
  await expect(tableBoard.locator(".pos-table-card")).toHaveCount(15);
  await expect(tableBoard).toBeVisible();
  await expect(tableBoard.getByRole("region", { name: "Available tables", exact: true })).toBeVisible();
  await expect(tableBoard.getByRole("region", { name: "Occupied tables", exact: true })).toBeVisible();
  await expect(tableBoard.getByRole("region", { name: "Reserved tables", exact: true })).toBeVisible();
  await expect(tableBoard.getByRole("region", { name: "Unavailable tables", exact: true })).toBeVisible();
  await expect(tableBoard.getByRole("button", { name: "Select Table 14, Available" })).toBeVisible();
  const combinedTable = tableBoard.getByRole("article", { name: "Tables 11 + 13, Occupied" });
  await expect(combinedTable).toBeVisible();
  await expect(combinedTable).toContainText("8 seats combined");
  await expect(combinedTable).toContainText("Occupied");
  await expect(combinedTable).toContainText("Order ID 01");
  await expect(combinedTable).toContainText("Booked · Milo Booked");
  await expect(combinedTable).toContainText("Mix");
  await expectTileDoesNotOverflow(combinedTable);
  await page.setViewportSize({ width: 1024, height: 900 });
  await expectTileDoesNotOverflow(combinedTable);
  await expect(tableBoard.getByRole("article", { name: "Table 12, Reserved" })).toBeVisible();
  await expect(tableBoard.getByRole("article", { name: "Table 13, Unavailable" })).toHaveCount(0);
  await expect(tableBoard.getByText("Upcoming reservations")).toHaveCount(0);
  await expect(tableBoard.getByText("Active tables")).toHaveCount(0);
  await expect(tableBoard.getByRole("button", { name: "Seat walk-in" })).toHaveCount(0);

  await page.evaluate(() => window.dispatchEvent(new CustomEvent("katana-toast", {
    detail: { message: "Dismissible notification", kind: "success" }
  })));
  const dismissibleToast = page.getByRole("status").filter({ hasText: "Dismissible notification" });
  await expect(dismissibleToast).toBeVisible();
  await dismissibleToast.getByRole("button", { name: "Dismiss notification" }).click();
  await expect(dismissibleToast).toHaveCount(0);

  await tableBoard.getByRole("button", { name: "Select Table 14, Available" }).click();
  await expect(page.getByRole("region", { name: "POS order builder" })).toBeVisible();
  await expect(page.getByTestId("pos-cart-panel").locator(".pos-order-header-context"))
    .toHaveAttribute("title", "Table 14 selected");
  const selectionToast = page.getByRole("status").filter({ hasText: "Table 14 selected for dine in" });
  await expect(selectionToast).toBeVisible();
  await expect(selectionToast).toHaveCount(0, { timeout: 3000 });
  expect(sessionCreationCount).toBe(0);
});

test("all sixteen tables fit in the table board without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openPosWithTableMocks(page);
  await page.getByRole("button", { name: "Dine-in walk-in", exact: true }).click();
  await page.getByRole("button", { name: /California Roll/ }).click();
  await page.getByRole("button", { name: "Proceed" }).click();

  const tableBoard = page.getByRole("region", { name: "Table board" });
  await expect(tableBoard.locator(".pos-table-card")).toHaveCount(15);
  for (const viewport of [{ width: 1920, height: 1080 }, { width: 800, height: 1024 }]) {
    await page.setViewportSize(viewport);
    const dimensions = await tableBoard.evaluate((board) => ({
      scrollHeight: board.scrollHeight,
      clientHeight: board.clientHeight,
      lastTableBottom: Math.max(...Array.from(
        board.querySelectorAll(".pos-table-card"),
        (table) => table.getBoundingClientRect().bottom
      )),
      viewportHeight: window.innerHeight
    }));
    expect(dimensions.scrollHeight).toBeLessThanOrEqual(dimensions.clientHeight);
    expect(dimensions.lastTableBottom).toBeLessThanOrEqual(dimensions.viewportHeight);
  }
});

test("menu header sticks to the POS scroll area after order paths scroll away on desktop and tablet", async ({ page }) => {
  await openPosWithTableMocks(page, "cashier", undefined, undefined, undefined, false, undefined, undefined, 64, [], true);
  await page.getByRole("button", { name: "Dine-in walk-in", exact: true }).click();

  const workspace = page.locator(".pos-order-workspace");
  const orderPaths = page.getByRole("group", { name: "Choose order path" });
  const orderPathSummary = page.locator(".pos-current-path");
  const orderProgress = page.getByRole("navigation", { name: "Order progress" });
  const menuCard = page.locator(".pos-menu-card");
  const menuHeader = menuCard.locator(".pos-menu-header");
  const menuTitle = menuHeader.getByRole("heading", { name: "Menu" });
  const search = menuHeader.getByRole("searchbox", { name: "Search menu products" });
  const categories = menuHeader.getByRole("group", { name: "Filter menu by category" });
  const cartPanel = page.getByTestId("pos-cart-panel");

  for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 900 }]) {
    await page.setViewportSize(viewport);
    const workspaceScrolls = viewport.width >= 1100;
    await expect(orderPaths).toBeVisible();
    await expect(orderPathSummary).toBeVisible();
    await expect(orderProgress).toBeVisible();
    await expect(menuCard).toBeVisible();
    const dimensions = await page.evaluate((useWorkspace) => {
      const workspaceElement = document.querySelector<HTMLElement>(".pos-order-workspace")!;
      const scrollElement = useWorkspace ? workspaceElement : document.scrollingElement!;
      return {
        clientHeight: scrollElement.clientHeight,
        scrollHeight: scrollElement.scrollHeight,
        menuOverflowY: getComputedStyle(document.querySelector<HTMLElement>(".pos-menu-card")!).overflowY
      };
    }, workspaceScrolls);
    expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.clientHeight);
    expect(dimensions.menuOverflowY).toBe("visible");

    const cartTopBeforeScroll = workspaceScrolls ? (await cartPanel.boundingBox())?.y : null;
    if (workspaceScrolls) {
      await workspace.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
    } else {
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight }));
    }
    await expect.poll(() => workspaceScrolls
      ? workspace.evaluate((element) => element.scrollTop)
      : page.evaluate(() => window.scrollY)
    ).toBeGreaterThan(0);
    await expect(menuTitle).toBeVisible();
    await expect(search).toBeVisible();
    await expect(categories).toBeVisible();

    const scrollLayout = await page.evaluate((useWorkspace) => {
      const workspaceElement = document.querySelector<HTMLElement>(".pos-order-workspace")!;
      const scrollportTop = useWorkspace
        ? workspaceElement.getBoundingClientRect().top + workspaceElement.clientTop
        : 0;
      const header = document.querySelector<HTMLElement>(".pos-menu-header")!;
      const grid = document.querySelector<HTMLElement>(".pos-menu-grid")!;
      const headerRect = header.getBoundingClientRect();
      const pathRect = document.querySelector<HTMLElement>('[aria-label="Choose order path"]')!.getBoundingClientRect();
      const summaryRect = document.querySelector<HTMLElement>(".pos-current-path")!.getBoundingClientRect();
      const progressRect = document.querySelector<HTMLElement>('[aria-label="Order progress"]')!.getBoundingClientRect();
      return {
        scrollportTop,
        headerTop: headerRect.top,
        headerBottom: headerRect.bottom,
        headerHeight: headerRect.height,
        gridTop: grid.getBoundingClientRect().top,
        pathBottom: pathRect.bottom,
        summaryBottom: summaryRect.bottom,
        progressBottom: progressRect.bottom,
        position: getComputedStyle(header).position,
        backgroundColor: getComputedStyle(header).backgroundColor,
        zIndex: Number(getComputedStyle(header).zIndex)
      };
    }, workspaceScrolls);
    expect(scrollLayout.pathBottom).toBeLessThanOrEqual(scrollLayout.scrollportTop + 1);
    expect(scrollLayout.summaryBottom).toBeLessThanOrEqual(scrollLayout.scrollportTop + 1);
    expect(scrollLayout.progressBottom).toBeLessThanOrEqual(scrollLayout.scrollportTop + 1);
    expect(scrollLayout.position).toBe("sticky");
    expect(scrollLayout.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(scrollLayout.zIndex).toBeGreaterThan(0);
    expect(Math.abs(scrollLayout.headerTop - scrollLayout.scrollportTop)).toBeLessThanOrEqual(1);
    expect(scrollLayout.headerBottom).toBeGreaterThan(scrollLayout.headerTop);

    const categoryLayout = await categories.evaluate((element) => ({
      flexWrap: getComputedStyle(element).flexWrap,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth
    }));
    expect(categoryLayout.flexWrap).toBe("nowrap");
    expect(categoryLayout.scrollHeight).toBeLessThanOrEqual(categoryLayout.clientHeight);
    expect(categoryLayout.scrollWidth).toBeGreaterThan(categoryLayout.clientWidth);

    await categories.getByRole("button", { name: /Category 07/ }).click();
    await expect(menuCard.locator(".pos-menu-item")).toHaveCount(20);
    await expect.poll(() => page.evaluate((useWorkspace) => {
      const workspaceElement = document.querySelector<HTMLElement>(".pos-order-workspace")!;
      const scrollportTop = useWorkspace
        ? workspaceElement.getBoundingClientRect().top + workspaceElement.clientTop
        : 0;
      const header = document.querySelector<HTMLElement>(".pos-menu-header")!;
      const grid = document.querySelector<HTMLElement>(".pos-menu-grid")!;
      return Math.abs(
        grid.getBoundingClientRect().top
        - scrollportTop
        - header.getBoundingClientRect().height
      );
    }, workspaceScrolls)).toBeLessThanOrEqual(2);
    await categories.getByRole("button", { name: /^All/ }).click();
    await expect(menuCard.locator(".pos-menu-item")).toHaveCount(64);
    await expect.poll(() => page.evaluate((useWorkspace) => {
      const workspaceElement = document.querySelector<HTMLElement>(".pos-order-workspace")!;
      const scrollportTop = useWorkspace
        ? workspaceElement.getBoundingClientRect().top + workspaceElement.clientTop
        : 0;
      const header = document.querySelector<HTMLElement>(".pos-menu-header")!;
      const grid = document.querySelector<HTMLElement>(".pos-menu-grid")!;
      return Math.abs(
        grid.getBoundingClientRect().top
        - scrollportTop
        - header.getBoundingClientRect().height
      );
    }, workspaceScrolls)).toBeLessThanOrEqual(2);

    if (workspaceScrolls) {
      const cartTopAfterScroll = (await cartPanel.boundingBox())?.y;
      expect(cartTopAfterScroll).toBeDefined();
      expect(Math.abs(cartTopAfterScroll! - cartTopBeforeScroll!)).toBeLessThanOrEqual(1);
      await expect(cartPanel.locator(".pos-order-footer")).toBeVisible();
    } else {
      await cartPanel.scrollIntoViewIfNeeded();
      await expect(cartPanel.locator(".pos-order-footer")).toBeVisible();
    }
  }
});

test("existing a-la-carte tables open the cart without a session popup", async ({ page }) => {
  await openPosWithTableMocks(page);
  await page.getByRole("button", { name: "Existing table", exact: true }).click();

  const tableBoard = page.getByRole("region", { name: "Table board" });
  const orderBuilder = page.getByRole("region", { name: "POS order builder" });
  await expect(tableBoard).toBeVisible();
  await expect(orderBuilder.getByRole("button", { name: /California Roll/ })).toHaveCount(0);
  await expect(orderBuilder.getByRole("button", { name: "Proceed" })).toHaveCount(0);
  await expect(orderBuilder.getByRole("button", { name: "Checkout" })).toHaveCount(0);
  await expect(tableBoard.getByRole("button", { name: "Select Tables 11 + 13, Occupied" })).toBeVisible();
  await expect(tableBoard.getByRole("article", { name: "Table 12, Reserved" })).toBeVisible();
  await tableBoard.getByRole("button", { name: "Select Tables 11 + 13, Occupied" }).click();
  await expect(orderBuilder.getByRole("button", { name: /California Roll/ })).toBeVisible();
  await expect(orderBuilder.getByRole("button", { name: "Print bill", exact: true })).toBeVisible();
  await expect(orderBuilder.locator(".pos-order-header-context")).toHaveAttribute("title", "Table 11 selected");
  await expect(orderBuilder.getByRole("button", { name: "Open Table 11 session" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Table 11 session" })).toHaveCount(0);
  await expect(orderBuilder.getByRole("button", { name: "Checkout" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open table session tools" })).toHaveCount(0);
});

test("occupied a-la-carte table shows saved order status until draft items are added and removed", async ({ page }) => {
  await openPosWithTableMocks(
    page,
    "cashier",
    undefined,
    undefined,
    undefined,
    false,
    undefined,
    undefined,
    1,
    [{
      id: "order-1",
      order_number: "POS-0001",
      status: "committed",
      order_type: "ala_carte",
      items: [{
        id: "order-item-1",
        name_snapshot: "Salmon Maki",
        quantity: 2,
        unit_price: 150,
        total_price: 300
      }]
    }]
  );
  await page.getByRole("button", { name: "Existing table", exact: true }).click();

  const tableBoard = page.getByRole("region", { name: "Table board" });
  const orderBuilder = page.getByRole("region", { name: "POS order builder" });
  await tableBoard.getByRole("button", { name: "Select Tables 11 + 13, Occupied" }).click();

  const orderStatus = orderBuilder.getByRole("region", { name: "Order status" });
  await expect(orderStatus.getByText("Order POS-0001")).toBeVisible();
  await expect(orderStatus.getByText("Committed")).toBeVisible();
  await expect(orderStatus.getByText("Salmon Maki")).toBeVisible();
  await expect(orderStatus.getByText("2")).toBeVisible();
  await expect(orderStatus.getByText("PHP 150.00 each")).toBeVisible();
  await expect(orderStatus.getByText("300.00", { exact: true })).toBeVisible();
  await expect(orderBuilder.locator(".pos-order-footer").getByText("300.00", { exact: true })).toBeVisible();
  await expect(orderBuilder.locator(".pos-order-footer").getByText("PHP 300.00", { exact: true })).toBeVisible();
  await expect(orderBuilder.getByRole("button", { name: "Print bill", exact: true })).toBeVisible();

  await page.locator(".pos-menu-item").getByText("California Roll").click();
  await expect(orderBuilder.getByRole("region", { name: "Order status" })).toHaveCount(0);
  await expect(orderBuilder.getByText("Salmon Maki")).toHaveCount(0);
  await expect(orderBuilder.getByText("Subtotal")).toBeVisible();
  await expect(orderBuilder.getByRole("button", { name: "Confirm and print", exact: true })).toBeVisible();

  await orderBuilder.getByRole("button", { name: "Remove California Roll" }).click();
  await expect(orderBuilder.getByRole("region", { name: "Order status" }).getByText("Salmon Maki")).toBeVisible();
  await expect(orderBuilder.getByRole("button", { name: "Print bill", exact: true })).toBeVisible();
});

test("clicking an occupied Unlimited table opens and reopens its session popup after refresh", async ({ page }) => {
  await openPosWithTableMocks(page, "cashier", undefined, undefined, undefined, true);
  await page.getByRole("button", { name: "Existing table", exact: true }).click();

  const tableBoard = page.getByRole("region", { name: "Table board" });
  const occupiedTable = tableBoard.getByRole("button", { name: "Select Tables 11 + 13, Occupied" });
  await occupiedTable.click();

  const sessionDialog = page.getByRole("dialog", { name: "Table 11 session" });
  await expect(sessionDialog.getByRole("button", { name: "Start timer" })).toBeVisible();
  await expect(sessionDialog.getByRole("button", { name: "Add round" })).toBeVisible();
  await sessionDialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(tableBoard).toBeVisible();

  await tableBoard.getByRole("button", { name: "Select Tables 11 + 13, Occupied" }).click();
  await expect(sessionDialog.getByRole("button", { name: "Start timer" })).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await page.getByRole("region", { name: "Table board" })
    .getByRole("button", { name: "Select Tables 11 + 13, Occupied" }).click();
  await expect(page.getByRole("dialog", { name: "Table 11 session" })
    .getByRole("button", { name: "Start timer" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Table 11 session" })
    .getByRole("button", { name: "Add round" })).toBeVisible();
});

test("dragging one available table onto another combines them as one free group", async ({ page }) => {
  let combined: string[] = [];
  await openPosWithTableMocks(page, "cashier", undefined, undefined, (sourceId, targetId) => {
    combined = [sourceId, targetId];
  });
  await page.getByRole("button", { name: "Existing table", exact: true }).click();

  const tableBoard = page.getByRole("region", { name: "Table board" });
  await tableBoard.getByRole("button", { name: "Configure Table 14, Available" })
    .dragTo(tableBoard.getByRole("button", { name: "Configure Table 15, Available" }));

  await expect.poll(() => combined).toEqual(["table-4", "table-15"]);
  await expect(tableBoard.getByText("Tables 14 + 15").first()).toBeVisible();
  const combinedAvailableTable = tableBoard.getByRole("button", { name: "Configure Tables 14 + 15, Available" });
  await expect(combinedAvailableTable).toContainText("Tables 14 + 15");
  await expect(combinedAvailableTable).toContainText("8 seats combined");
  await expect(tableBoard.getByRole("region", { name: "Unavailable tables" })
    .getByRole("article", { name: "Table 14, Unavailable" })).toHaveCount(0);
});

test("dragging a free table onto an occupied table shares its active session", async ({ page }) => {
  let combined: string[] = [];
  await openPosWithTableMocks(page, "cashier", undefined, undefined, (sourceId, targetId) => {
    combined = [sourceId, targetId];
  }, true);
  await page.getByRole("button", { name: "Existing table", exact: true }).click();

  const tableBoard = page.getByRole("region", { name: "Table board" });
  await tableBoard.getByRole("button", { name: "Configure Table 14, Available" })
    .dragTo(tableBoard.getByRole("button", { name: "Select Tables 11 + 13, Occupied" }));

  await expect.poll(() => combined).toEqual(["table-4", "table-1"]);
  const occupiedTables = tableBoard.getByRole("region", { name: "Occupied tables", exact: true });
  const combinedTable = occupiedTables.getByRole("button", { name: "Select Tables 11 + 13 + 14, Occupied" });
  await expect(combinedTable).toBeVisible();
  await expect(occupiedTables.locator(".pos-table-card")).toHaveCount(1);
  await expect(occupiedTables.locator(".pos-table-status-heading > span")).toHaveText("1");
  await expect(combinedTable).toHaveCSS("grid-column-start", "span 2");
  await expect(combinedTable).toContainText("Tables 11 + 13 + 14");
  await expect(combinedTable).toContainText("12 seats combined");
  await expect(combinedTable).toContainText("Occupied");
  await expect(combinedTable).toContainText("Order ID 01");
  await expect(combinedTable).toContainText("Booked · Milo Booked");
  await expect(combinedTable).toContainText("Mix");
  for (const width of [768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await expectTileDoesNotOverflow(combinedTable);
  }
  await combinedTable.click();
  const sessionDialog = page.getByRole("dialog", { name: "Table 11 session" });
  await expect(sessionDialog.getByRole("button", { name: "Start timer" })).toBeVisible();
  await expect(sessionDialog.getByRole("button", { name: "Add round" })).toBeVisible();
});

test("Existing table can mark a table unavailable and available again", async ({ page }) => {
  const availabilityChanges: Array<[string, string]> = [];
  await openPosWithTableMocks(page, "cashier", undefined, undefined, undefined, false, (tableId, status) => {
    availabilityChanges.push([tableId, status]);
  });
  await page.getByRole("button", { name: "Existing table", exact: true }).click();

  const tableBoard = page.getByRole("region", { name: "Table board" });
  await tableBoard.getByRole("button", { name: "Configure Table 14, Available" }).click();
  const dialog = page.getByRole("dialog", { name: "Table 14" });
  await dialog.getByRole("button", { name: "Mark unavailable" }).click();
  await expect.poll(() => availabilityChanges).toEqual([["table-4", "unavailable"]]);
  await expect(tableBoard.getByRole("region", { name: "Unavailable tables" })
    .getByRole("button", { name: "Configure Table 14, Unavailable" })).toBeVisible();

  await tableBoard.getByRole("button", { name: "Configure Table 14, Unavailable" }).click();
  await page.getByRole("dialog", { name: "Table 14" })
    .getByRole("button", { name: "Mark available" }).click();
  await expect.poll(() => availabilityChanges).toEqual([
    ["table-4", "unavailable"],
    ["table-4", "available"]
  ]);
  await expect(tableBoard.getByRole("region", { name: "Available tables" })
    .getByRole("button", { name: "Configure Table 14, Available" })).toBeVisible();
});

test("combined available group can be marked unavailable and uncombined", async ({ page }) => {
  const availabilityChanges: Array<[string, string]> = [];
  let uncombinedTableId = "";
  await openPosWithTableMocks(
    page,
    "cashier",
    undefined,
    undefined,
    undefined,
    false,
    (tableId, status) => availabilityChanges.push([tableId, status]),
    (tableId) => { uncombinedTableId = tableId; }
  );
  await page.getByRole("button", { name: "Existing table", exact: true }).click();

  const tableBoard = page.getByRole("region", { name: "Table board" });
  await tableBoard.getByRole("button", { name: "Configure Table 14, Available" })
    .dragTo(tableBoard.getByRole("button", { name: "Configure Table 15, Available" }));
  const combinedTile = tableBoard.getByRole("button", { name: "Configure Tables 14 + 15, Available" });
  await combinedTile.click();
  await page.getByRole("dialog", { name: "Tables 14 + 15" })
    .getByRole("button", { name: "Mark unavailable" }).click();
  await expect.poll(() => availabilityChanges).toEqual([["table-15", "unavailable"]]);

  const unavailableTile = tableBoard.getByRole("button", { name: "Configure Tables 14 + 15, Unavailable" });
  await unavailableTile.click();
  const unavailableDialog = page.getByRole("dialog", { name: "Tables 14 + 15" });
  await expect(unavailableDialog.getByText("Uncombine is available only while the group is available.")).toBeVisible();
  await unavailableDialog.getByRole("button", { name: "Mark available" }).click();
  await expect(tableBoard.getByRole("button", { name: "Configure Tables 14 + 15, Available" })).toBeVisible();

  await tableBoard.getByRole("button", { name: "Configure Tables 14 + 15, Available" }).click();
  await page.getByRole("dialog", { name: "Tables 14 + 15" })
    .getByRole("button", { name: "Uncombine" }).click();
  await expect.poll(() => uncombinedTableId).toBe("table-15");
  await expect(tableBoard.getByRole("region", { name: "Available tables" })
    .getByRole("button", { name: "Configure Table 14, Available" })).toBeVisible();
  await expect(tableBoard.getByRole("region", { name: "Available tables" })
    .getByRole("button", { name: "Configure Table 15, Available" })).toBeVisible();
});

test("a free combined group exposes Uncombine and splits back into available tables", async ({ page }) => {
  let uncombinedTableId = "";
  await openPosWithTableMocks(
    page,
    "cashier",
    undefined,
    undefined,
    undefined,
    false,
    undefined,
    (tableId) => { uncombinedTableId = tableId; }
  );
  await page.getByRole("button", { name: "Existing table", exact: true }).click();

  const tableBoard = page.getByRole("region", { name: "Table board" });
  await tableBoard.getByRole("button", { name: "Configure Table 14, Available" })
    .dragTo(tableBoard.getByRole("button", { name: "Configure Table 15, Available" }));
  const groupTile = tableBoard.getByRole("button", { name: "Configure Tables 14 + 15, Available" });
  await groupTile.click();

  const dialog = page.getByRole("dialog", { name: "Tables 14 + 15" });
  await expect(dialog.getByRole("button", { name: "Uncombine" })).toBeVisible();
  await dialog.getByRole("button", { name: "Uncombine" }).click();

  await expect.poll(() => uncombinedTableId).toBe("table-15");
  await expect(tableBoard.getByRole("region", { name: "Available tables" })
    .getByRole("button", { name: "Configure Table 14, Available" })).toBeVisible();
  await expect(tableBoard.getByRole("region", { name: "Available tables" })
    .getByRole("button", { name: "Configure Table 15, Available" })).toBeVisible();
});

test("occupied combined group opens its session without availability or uncombine controls", async ({ page }) => {
  let uncombineCount = 0;
  await openPosWithTableMocks(
    page,
    "cashier",
    undefined,
    undefined,
    undefined,
    true,
    undefined,
    () => { uncombineCount += 1; }
  );
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  const tableBoard = page.getByRole("region", { name: "Table board" });
  await tableBoard.getByRole("button", { name: "Select Tables 11 + 13, Occupied" }).click();
  const sessionDialog = page.getByRole("dialog", { name: "Table 11 session" });
  await expect(sessionDialog.getByRole("button", { name: "Start timer" })).toBeVisible();
  await expect(sessionDialog.getByRole("button", { name: "Uncombine" })).toHaveCount(0);
  expect(uncombineCount).toBe(0);
});

test("table board is presented as a dialog and Escape follows the existing Back behavior", async ({ page }) => {
  await openPosWithTableMocks(page);
  await page.getByRole("button", { name: "Existing table", exact: true }).click();

  const boardDialog = page.getByRole("dialog", { name: "Table board" });
  await expect(boardDialog).toBeVisible();
  await expect(boardDialog).toHaveAttribute("aria-modal", "true");
  await page.keyboard.press("Escape");
  await expect(boardDialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Existing table", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Dine-in walk-in", exact: true })).toBeVisible();
});

test("adds a table with the selected seat capacity", async ({ page }) => {
  let createdCapacity = 0;
  await openPosWithTableMocks(page, "admin", (capacity) => { createdCapacity = capacity; });
  await page.getByRole("button", { name: "Existing table", exact: true }).click();
  await expect(page.getByRole("button", { name: /Manage tables/i })).toHaveCount(0);
  await page.getByRole("button", { name: "Add table", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Add table" });
  await dialog.getByLabel("New table seats").fill("6");
  await dialog.getByRole("button", { name: "Add table", exact: true }).click();
  await expect.poll(() => createdCapacity).toBe(6);
  await expect(dialog).toHaveCount(0);
});
