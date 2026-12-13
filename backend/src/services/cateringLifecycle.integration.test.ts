import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import path from "node:path";
import jwt from "jsonwebtoken";

const dotenv = require("dotenv") as typeof import("dotenv");
dotenv.config({ path: path.resolve(__dirname, "..", "..", ".env") });
process.env.NODE_ENV = "test";
process.env.SEND_EMAILS_IN_DEVELOPMENT = "false";

const expectedDatabaseName = "katana_sushi_dev_step4_7_phase2_pos_test";
const testDatabaseUrl = process.env.CATERING_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error("CATERING_LIFECYCLE_TEST_DATABASE_URL must target the approved catering test copy.");
}

const testDatabase = new URL(testDatabaseUrl);
if (
  testDatabase.hostname !== "localhost" ||
  testDatabase.port !== "5433" ||
  testDatabase.pathname.slice(1) !== expectedDatabaseName
) {
  throw new Error("Catering lifecycle integration tests only run on the approved local test copy.");
}

process.env.DATABASE_URL = testDatabaseUrl;
process.env.DIRECT_URL = testDatabaseUrl;

const { app, prisma } = require("../app") as typeof import("../app");
const { checkDatabaseHealth } = require("../lib/database") as typeof import("../lib/database");

let server: ReturnType<typeof app.listen>;
let baseUrl = "";
let authorization = "";
let fixtureSequence = 0;
const testRunId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const createdReservationReferences: string[] = [];
const createdMaterialIds: string[] = [];
const createdPackageIds: string[] = [];
const createdProductIds: string[] = [];

function nextFixtureId() {
  fixtureSequence += 1;
  return `catering-lifecycle-${testRunId}-${fixtureSequence}`;
}

async function request(
  pathName: string,
  options: { method?: string; body?: unknown; authorized?: boolean } = {}
) {
  return fetch(`${baseUrl}${pathName}`, {
    method: options.method ?? "PUT",
    headers: {
      ...(options.authorized === false ? {} : { Authorization: authorization }),
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" })
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
}

async function createReservation(input: {
  status: string;
  paidAmount?: number;
  totalPrice?: number;
}) {
  const fixtureId = nextFixtureId();
  const reservationId = `CAT-${fixtureId}`;
  const fullyPaid = Boolean(input.paidAmount) && input.paidAmount === input.totalPrice;
  createdReservationReferences.push(reservationId);
  const reservation = await prisma.cateringReservation.create({
    data: {
      reservation_id: reservationId,
      customer_name: "Catering lifecycle integration fixture",
      customer_phone: "09000000000",
      customer_email: `${fixtureId}@example.invalid`,
      event_date: new Date(),
      package_total: input.totalPrice ?? 0,
      total_price: input.totalPrice ?? 0,
      payment_plan: input.paidAmount ? fullyPaid ? "full_payment" : "downpayment" : "pay_at_venue",
      downpayment_percent: input.paidAmount ? fullyPaid ? 100 : 50 : 0,
      downpayment_amount: input.paidAmount ?? 0,
      downpayment_status: input.paidAmount ? "paid" : "pending",
      full_payment_paid: fullyPaid,
      remaining_balance: Math.max((input.totalPrice ?? 0) - (input.paidAmount ?? 0), 0),
      final_payment_status: fullyPaid ? "paid" : "pending",
      status: input.status,
      ingredients_locked: true
    }
  });
  if (input.paidAmount) {
    await prisma.reservationPayment.create({
      data: {
        catering_reservation_id: reservation.id,
        payment_stage: fullyPaid ? "full_payment" : "downpayment",
        method: "cash",
        amount: input.paidAmount,
        source: "staff"
      }
    });
  }

  return reservation;
}

async function createMaterialLock(reservationId: string) {
  const fixtureId = nextFixtureId();
  const material = await prisma.rawMaterial.create({
    data: {
      name: `Catering lifecycle material ${fixtureId}`,
      category: "Integration Test",
      unit: "g",
      current_stock: 20n,
      reorder_level: 0n,
      cost_per_unit: 1
    }
  });
  createdMaterialIds.push(material.id);
  const batch = await prisma.materialBatch.create({
    data: {
      raw_material_id: material.id,
      batch_number: `CAT-LIFECYCLE-${fixtureId}`,
      quantity: 20n,
      remaining_quantity: 20n
    }
  });
  const lock = await prisma.cateringIngredientLock.create({
    data: {
      catering_reservation_id: reservationId,
      raw_material_id: material.id,
      reserved_quantity: 4n,
      unit: "g"
    }
  });
  return { material, batch, lock };
}

async function createSushiPackageFixture(stockQuantity: bigint) {
  const fixtureId = nextFixtureId();
  const material = await prisma.rawMaterial.create({
    data: {
      name: `Catering lifecycle material ${fixtureId}`,
      category: "Integration Test",
      unit: "g",
      current_stock: stockQuantity,
      reorder_level: 0n,
      cost_per_unit: 1
    }
  });
  createdMaterialIds.push(material.id);
  await prisma.materialBatch.create({
    data: {
      raw_material_id: material.id,
      batch_number: `CAT-LIFECYCLE-${fixtureId}`,
      quantity: stockQuantity,
      remaining_quantity: stockQuantity
    }
  });
  const productNames = Array.from({ length: 9 }, (_, index) => `Catering lifecycle product ${fixtureId} ${index + 1}`);
  const products = await Promise.all(productNames.map((name) => prisma.sellingProduct.create({
    data: {
      name,
      category: "Integration Test",
      price: 50,
      is_available: true,
      is_deleted: false,
      is_sold_a_la_carte: true,
      recipes: {
        create: {
          total_yield_quantity: 1n,
          yield_unit: "portion",
          recipe_ingredients: {
            create: {
              raw_material_id: material.id,
              quantity_per_yield: 2n,
              unit: "g"
            }
          }
        }
      }
    }
  })));
  createdProductIds.push(...products.map((product) => product.id));
  const stationPackage = await prisma.cateringPackage.create({
    data: {
      name: `Catering lifecycle package ${fixtureId}`,
      stationType: "sushi_station",
      isActive: true,
      pricePerPerson: 50,
      minPax: 2,
      maxPax: 20,
      items: { inclusions: productNames }
    }
  });
  createdPackageIds.push(stationPackage.id);
  return { fixtureId, material, product: products[0], stationPackage };
}

async function createPendingSushiReservation(
  packageId: string,
  fixtureId: string,
  paymentPlan: "downpayment" | "full_payment" = "downpayment"
) {
  const reservationId = `CAT-${fixtureId}`;
  createdReservationReferences.push(reservationId);
  return prisma.cateringReservation.create({
    data: {
      reservation_id: reservationId,
      customer_name: "Catering lifecycle approval fixture",
      customer_phone: "09000000000",
      customer_email: `${fixtureId}@example.invalid`,
      event_date: new Date(),
      headcount: 2,
      package_id: packageId,
      package_ids: [packageId],
      package_snapshot: [{ packageId, stationType: "sushi_station", quantity: 2 }],
      package_total: 100,
      total_price: 100,
      payment_plan: paymentPlan,
      downpayment_percent: paymentPlan === "full_payment" ? 100 : 50,
      downpayment_amount: 0,
      downpayment_status: "pending",
      remaining_balance: 100,
      final_payment_status: "pending",
      status: "pending_approval"
    }
  });
}

function manilaDateAfter(days: number) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date()).split("-").map(Number);
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return date.toISOString().slice(0, 10);
}

before(async () => {
  const database = await prisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
  assert.equal(database[0]?.name, expectedDatabaseName, "Tests must connect to the approved catering test copy.");
  assert.equal(await checkDatabaseHealth(), true, "The approved catering test copy must be reachable.");

  const admin = await prisma.user.findFirst({
    where: { role: "admin", is_active: true },
    select: { id: true, email: true }
  });
  assert.ok(admin, "The approved test copy must contain an active admin account.");
  const secret = process.env.JWT_SECRET?.trim();
  assert.ok(secret, "JWT_SECRET must be configured for staff route authorization tests.");
  authorization = `Bearer ${jwt.sign(
    { sub: admin.id, email: admin.email, role: "admin" },
    secret
  )}`;

  server = app.listen(0);
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }

  const reservations = createdReservationReferences.length > 0
    ? await prisma.cateringReservation.findMany({
      where: { reservation_id: { in: createdReservationReferences } },
      select: { id: true, inquiry_id: true }
    })
    : [];
  if (reservations.length > 0) {
    await prisma.cateringReservation.deleteMany({
      where: { id: { in: reservations.map((reservation) => reservation.id) } }
    });
    const inquiryIds = reservations.flatMap((reservation) => reservation.inquiry_id ? [reservation.inquiry_id] : []);
    if (inquiryIds.length > 0) {
      await prisma.cateringInquiry.deleteMany({ where: { id: { in: inquiryIds } } });
    }
  }
  if (createdPackageIds.length > 0) {
    await prisma.cateringPackage.deleteMany({
      where: { id: { in: createdPackageIds } }
    });
  }
  if (createdProductIds.length > 0) {
    await prisma.sellingProduct.deleteMany({
      where: { id: { in: createdProductIds } }
    });
  }
  if (createdMaterialIds.length > 0) {
    // Inventory movements are append-only, so archive fixture materials without deleting their audit trail.
    await prisma.rawMaterial.updateMany({
      where: { id: { in: createdMaterialIds } },
      data: { is_deleted: true }
    });
  }
  await prisma.$disconnect();
});

test("catering booking records the selected 50% or 100% plan without collecting payment", async () => {
  const packageId = "pkg_whole_tuna";
  const eventDate = manilaDateAfter(2);

  for (const plan of [
    { paymentPlan: "downpayment" as const, percent: 50 },
    { paymentPlan: "full_payment" as const, percent: 100 }
  ]) {
    const fixtureId = nextFixtureId();
    const reservationId = `CAT-${fixtureId}`;
    createdReservationReferences.push(reservationId);
    const response = await request("/api/catering/reservations", {
      method: "POST",
      authorized: false,
      body: {
        customer_name: `Catering lifecycle ${fixtureId}`,
        customer_phone: `09${String(100000000 + fixtureSequence).slice(-9)}`,
        customer_email: `${fixtureId}@example.invalid`,
        event_date: eventDate,
        event_time: "12:00",
        venue_address: "Integration Test Venue",
        event_type: "Birthday",
        package_id: packageId,
        package_ids: [packageId],
        package_quantities: { [packageId]: 20 },
        payment_plan: plan.paymentPlan,
        reservation_id: reservationId
      }
    });
    assert.equal(response.status, 201, await response.clone().text());

    const [reservation, payments, responseBody] = await Promise.all([
      prisma.cateringReservation.findUniqueOrThrow({ where: { reservation_id: reservationId } }),
      prisma.reservationPayment.count({ where: { catering_reservation: { reservation_id: reservationId } } }),
      response.json()
    ]);
    assert.equal(reservation.status, "pending_approval");
    assert.equal(reservation.payment_plan, plan.paymentPlan);
    assert.equal(reservation.downpayment_percent, plan.percent);
    assert.equal(Number(reservation.downpayment_amount), 0);
    assert.equal(Number(reservation.remaining_balance), Number(reservation.total_price));
    assert.equal(reservation.full_payment_paid, false);
    assert.equal(payments, 0);
    assert.equal(responseBody.paid_amount, 0);
    assert.equal(responseBody.required_payment_amount, Number((Number(reservation.total_price) * plan.percent / 100).toFixed(2)));
  }
});

test("customers can create repeated catering bookings for the same event details", async () => {
  const eventDate = manilaDateAfter(4);
  const fixtureId = nextFixtureId();
  const customer = {
    customer_name: `Catering repeat ${fixtureId}`,
    customer_phone: `09${String(100000000 + fixtureSequence).slice(-9)}`,
    customer_email: `${fixtureId}@example.invalid`,
    event_date: eventDate,
    event_time: "12:00",
    venue_address: "Integration Test Venue",
    event_type: "Birthday",
    package_id: "pkg_whole_tuna",
    package_ids: ["pkg_whole_tuna"],
    package_quantities: { pkg_whole_tuna: 20 },
    payment_plan: "downpayment" as const
  };

  const bookingIds = [`CAT-${fixtureId}-first`, `CAT-${fixtureId}-second`];
  const responses = await Promise.all(bookingIds.map(async (reservationId) => {
    createdReservationReferences.push(reservationId);
    return request("/api/catering/reservations", {
      method: "POST",
      authorized: false,
      body: { ...customer, reservation_id: reservationId }
    });
  }));

  assert.deepEqual(responses.map((response) => response.status), [201, 201]);
  await Promise.all(bookingIds.map((reservationId) =>
    prisma.cateringReservation.findUniqueOrThrow({ where: { reservation_id: reservationId } })
  ));
});

test("50% and 100% plans stay pending after payments and approve only after their threshold", async () => {
  for (const plan of [
    { paymentPlan: "downpayment" as const, percent: 50, firstPayment: 20 },
    { paymentPlan: "full_payment" as const, percent: 100, firstPayment: 40 }
  ]) {
    const fixture = await createSushiPackageFixture(1000n);
    const reservation = await createPendingSushiReservation(
      fixture.stationPackage.id,
      `${fixture.fixtureId}-reservation`,
      plan.paymentPlan
    );
    const earlyApproval = await request(`/api/staff/catering/reservations/${reservation.id}/approve`, {
      body: { mobilization_fee: 0 }
    });
    assert.equal(earlyApproval.status, 409);
    assert.match(
      (await earlyApproval.json()).message,
      new RegExp(`PHP ${(100 * plan.percent / 100).toFixed(2)} more`)
    );

    const first = await request(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
      method: "POST",
      body: { amount: plan.firstPayment, idempotency_key: `${fixture.fixtureId}-partial-payment-key` }
    });
    assert.equal(first.status, 200, await first.clone().text());
    const partialResult = await first.json() as { reservation: { status: string; net_paid: number } };
    assert.equal(partialResult.reservation.status, "pending_approval");
    assert.equal(partialResult.reservation.net_paid, plan.firstPayment);

    const requiredAmount = 100 * plan.percent / 100;
    const thresholdPayment = await request(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
      method: "POST",
      body: {
        amount: requiredAmount - plan.firstPayment,
        idempotency_key: `${fixture.fixtureId}-threshold-payment-key`
      }
    });
    assert.equal(thresholdPayment.status, 200, await thresholdPayment.clone().text());
    const thresholdResult = await thresholdPayment.json() as {
      reservation: { status: string; net_paid: number; remaining_balance: number; required_payment_amount: number };
    };
    assert.equal(thresholdResult.reservation.status, "pending_approval");
    assert.equal(thresholdResult.reservation.net_paid, requiredAmount);
    assert.equal(thresholdResult.reservation.remaining_balance, 100 - requiredAmount);
    assert.equal(thresholdResult.reservation.required_payment_amount, requiredAmount);
    assert.equal(
      await prisma.cateringIngredientLock.count({ where: { catering_reservation_id: reservation.id } }),
      0
    );

    const approval = await request(`/api/staff/catering/reservations/${reservation.id}/approve`, {
      body: { mobilization_fee: 0 }
    });
    assert.equal(approval.status, 200, await approval.clone().text());
    const approved = await approval.json() as { reservation: { status: string; can_start: boolean } };
    assert.equal(approved.reservation.status, "confirmed");
    assert.equal(approved.reservation.can_start, true);
    assert.equal(
      await prisma.cateringIngredientLock.count({ where: { catering_reservation_id: reservation.id } }) > 0,
      true
    );
    assert.equal(
      await prisma.reservationActivity.count({
        where: {
          catering_reservation_id: reservation.id,
          event_type: { in: ["catering.approved", "catering.payment_recorded"] }
        }
      }),
      3
    );
  }
});

test("manual catering payments reject overpayment and idempotent retries create one row", async () => {
  const fixture = await createSushiPackageFixture(1000n);
  const reservation = await createPendingSushiReservation(fixture.stationPackage.id, `${fixture.fixtureId}-reservation`);

  const overpayment = await request(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
    method: "POST",
    body: { amount: 100.01, idempotency_key: `${fixture.fixtureId}-overpayment-key` }
  });
  assert.equal(overpayment.status, 400);
  assert.match((await overpayment.json()).message, /remaining balance of PHP 100\.00/);
  const fractionalOverpayment = await request(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
    method: "POST",
    body: { amount: 100.001, idempotency_key: `${fixture.fixtureId}-fractional-overpayment-key` }
  });
  assert.equal(fractionalOverpayment.status, 400);

  const requestBody = {
    amount: 25,
    idempotency_key: `${fixture.fixtureId}-retry-payment-key`,
    note: "Cash received at the office"
  };
  const first = await request(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
    method: "POST",
    body: requestBody
  });
  const retry = await request(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
    method: "POST",
    body: requestBody
  });
  assert.equal(first.status, 200, await first.clone().text());
  assert.equal(retry.status, 200, await retry.clone().text());
  assert.equal(
    await prisma.reservationPayment.count({
      where: { catering_reservation_id: reservation.id, idempotency_key: requestBody.idempotency_key }
    }),
    1
  );
  const reusedKey = await request(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
    method: "POST",
    body: { ...requestBody, amount: 20 }
  });
  assert.equal(reusedKey.status, 409);
});

test("staff booking details expose payment amounts and lifecycle action availability", async () => {
  const fixture = await createSushiPackageFixture(1000n);
  const reservation = await createPendingSushiReservation(fixture.stationPackage.id, `${fixture.fixtureId}-reservation`);

  const pendingResponse = await request(`/api/staff/catering/reservations/${reservation.id}`, { method: "GET" });
  assert.equal(pendingResponse.status, 200, await pendingResponse.clone().text());
  const pendingBody = await pendingResponse.json() as { reservation: Record<string, any> };
  assert.equal(pendingBody.reservation.status, "pending_approval");
  assert.equal(pendingBody.reservation.payment_plan, "downpayment");
  assert.equal(pendingBody.reservation.payment_plan_percent, 50);
  assert.equal(pendingBody.reservation.required_amount, 50);
  assert.equal(pendingBody.reservation.recorded_amount, 0);
  assert.equal(pendingBody.reservation.remaining_balance, 100);
  assert.equal(pendingBody.reservation.can_decline, true);
  assert.equal(pendingBody.reservation.can_record_payment, true);
  assert.equal(pendingBody.reservation.can_approve, false);
  assert.equal(pendingBody.reservation.can_cancel, false);
  assert.equal(pendingBody.reservation.can_start, false);
  assert.equal(pendingBody.reservation.can_end, false);

  const payment = await request(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
    method: "POST",
    body: { amount: 50, idempotency_key: `${fixture.fixtureId}-detail-payment-key` }
  });
  assert.equal(payment.status, 200, await payment.clone().text());
  const paidResponse = await request(`/api/staff/catering/reservations/${reservation.id}`, { method: "GET" });
  const paidBody = await paidResponse.json() as { reservation: Record<string, any> };
  assert.equal(paidBody.reservation.status, "pending_approval");
  assert.equal(paidBody.reservation.can_decline, false);
  assert.equal(paidBody.reservation.can_approve, true);
});

test("catering cannot start before confirmation and legacy approved bookings require the plan threshold", async () => {
  const pending = await createReservation({ status: "pending_approval", totalPrice: 100 });
  const unconfirmedStart = await request(`/api/staff/catering/reservations/${pending.id}/start-event`);
  assert.equal(unconfirmedStart.status, 409);
  assert.match((await unconfirmedStart.json()).message, /confirmed/i);
  const pendingCancellation = await request(`/api/staff/catering/reservations/${pending.id}/cancel`, {
    body: { reason: "A pending booking cannot be cancelled as an approved event." }
  });
  assert.equal(pendingCancellation.status, 409);
  assert.match((await pendingCancellation.json()).message, /approved catering booking/i);

  const legacyApproved = await createReservation({
    status: "approved",
    paidAmount: 20,
    totalPrice: 100
  });
  const { material } = await createMaterialLock(legacyApproved.id);
  const underpaidStart = await request(`/api/staff/catering/reservations/${legacyApproved.id}/start-event`);
  assert.equal(underpaidStart.status, 409);
  assert.match((await underpaidStart.json()).message, /PHP 30\.00 more/);
  assert.equal(
    Number((await prisma.rawMaterial.findUniqueOrThrow({ where: { id: material.id } })).current_stock),
    20
  );

  const legacyPaid = await createReservation({
    status: "approved",
    paidAmount: 50,
    totalPrice: 100
  });
  await createMaterialLock(legacyPaid.id);
  const legacyStart = await request(`/api/staff/catering/reservations/${legacyPaid.id}/start-event`);
  assert.equal(legacyStart.status, 200, await legacyStart.clone().text());
  assert.equal(
    (await prisma.cateringReservation.findUniqueOrThrow({ where: { id: legacyPaid.id } })).status,
    "in_progress"
  );
});

test("catering completion reports the balance due and succeeds after it is recorded", async () => {
  const reservation = await createReservation({
    status: "confirmed",
    paidAmount: 50,
    totalPrice: 100
  });
  await createMaterialLock(reservation.id);
  const start = await request(`/api/staff/catering/reservations/${reservation.id}/start-event`);
  assert.equal(start.status, 200, await start.clone().text());

  const unpaidCompletion = await request(`/api/staff/catering/reservations/${reservation.id}/complete`);
  assert.equal(unpaidCompletion.status, 409);
  assert.match((await unpaidCompletion.json()).message, /PHP 50\.00 is still due/);

  const balancePayment = await request(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
    method: "POST",
    body: { amount: 50, idempotency_key: `${reservation.id}-balance-payment-key` }
  });
  assert.equal(balancePayment.status, 200, await balancePayment.clone().text());
  const completion = await request(`/api/staff/catering/reservations/${reservation.id}/complete`);
  assert.equal(completion.status, 200, await completion.clone().text());
  assert.equal(
    (await prisma.cateringReservation.findUniqueOrThrow({ where: { id: reservation.id } })).status,
    "completed"
  );
});

test("concurrent catering approvals cannot oversell stock at the approval threshold", async () => {
  const fixture = await createSushiPackageFixture(6n);
  const reservations = await Promise.all([
    createPendingSushiReservation(fixture.stationPackage.id, `${fixture.fixtureId}-first`),
    createPendingSushiReservation(fixture.stationPackage.id, `${fixture.fixtureId}-second`)
  ]);
  const paymentResponses = await Promise.all(reservations.map((reservation, index) =>
    request(`/api/staff/catering/reservations/${reservation.id}/record-payment`, {
      method: "POST",
      body: {
        amount: 50,
        idempotency_key: `${fixture.fixtureId}-payment-${index}-key`
      }
    })
  ));
  assert.deepEqual(paymentResponses.map((response) => response.status), [200, 200]);

  const approvalResponses = await Promise.all(reservations.map((reservation) =>
    request(`/api/staff/catering/reservations/${reservation.id}/approve`, {
      body: { mobilization_fee: 0 }
    })
  ));
  assert.deepEqual(approvalResponses.map((response) => response.status).sort(), [200, 409]);

  const [updatedReservations, locks, reservedMovements] = await Promise.all([
    prisma.cateringReservation.findMany({
      where: { id: { in: reservations.map((reservation) => reservation.id) } },
      orderBy: { reservation_id: "asc" },
      select: { id: true, status: true }
    }),
    prisma.cateringIngredientLock.findMany({
      where: { catering_reservation_id: { in: reservations.map((reservation) => reservation.id) } }
    }),
    prisma.inventoryMovement.count({
      where: {
        raw_material_id: fixture.material.id,
        source_type: "catering",
        action: "Reserved"
      }
    })
  ]);
  assert.deepEqual(updatedReservations.map((reservation) => reservation.status).sort(), ["confirmed", "pending_approval"]);
  assert.equal(locks.length, 1);
  assert.equal(Number(locks[0].reserved_quantity), 4);
  assert.equal(reservedMovements, 1);
});

test("cancelling before preparation releases locks without consuming stock", async () => {
  const reservation = await createReservation({ status: "confirmed" });
  const { material, lock } = await createMaterialLock(reservation.id);

  const response = await request(`/api/staff/catering/reservations/${reservation.id}/cancel`, {
    body: { reason: "Integration test cancellation before preparation" }
  });
  assert.equal(response.status, 200, await response.clone().text());

  const [updatedMaterial, updatedLock, releasedMovements, wastedMovements] = await Promise.all([
    prisma.rawMaterial.findUniqueOrThrow({ where: { id: material.id } }),
    prisma.cateringIngredientLock.findUniqueOrThrow({ where: { id: lock.id } }),
    prisma.inventoryMovement.count({
      where: { source_reference: reservation.reservation_id, action: "Released" }
    }),
    prisma.inventoryMovement.count({
      where: { source_reference: reservation.reservation_id, action: "Wasted" }
    })
  ]);
  assert.equal(Number(updatedMaterial.current_stock), 20);
  assert.equal(updatedLock.is_released, true);
  assert.equal(releasedMovements, 1);
  assert.equal(wastedMovements, 0);
});

test("cancelling after the event starts is rejected without consuming or releasing stock", async () => {
  const reservation = await createReservation({ status: "in_progress" });
  const { material, batch, lock } = await createMaterialLock(reservation.id);

  const response = await request(`/api/staff/catering/reservations/${reservation.id}/cancel`, {
    body: { reason: "Integration test cancellation after preparation" }
  });
  assert.equal(response.status, 409);
  assert.match((await response.json()).message, /approved catering booking that has not started/i);

  const [updatedReservation, updatedMaterial, updatedBatch, updatedLock, wastedMovements] = await Promise.all([
    prisma.cateringReservation.findUniqueOrThrow({ where: { id: reservation.id } }),
    prisma.rawMaterial.findUniqueOrThrow({ where: { id: material.id } }),
    prisma.materialBatch.findUniqueOrThrow({ where: { id: batch.id } }),
    prisma.cateringIngredientLock.findUniqueOrThrow({ where: { id: lock.id } }),
    prisma.inventoryMovement.count({
      where: { source_reference: reservation.reservation_id, action: "Wasted" }
    })
  ]);
  assert.equal(updatedReservation.status, "in_progress");
  assert.equal(Number(updatedMaterial.current_stock), 20);
  assert.equal(Number(updatedBatch.remaining_quantity), 20);
  assert.equal(updatedLock.is_released, false);
  assert.equal(wastedMovements, 0);
});

test("starting a fully paid catering event consumes stock once and completion does not deduct again", async () => {
  const reservation = await createReservation({
    status: "confirmed",
    paidAmount: 100,
    totalPrice: 100
  });
  const { material, batch, lock } = await createMaterialLock(reservation.id);
  const startResponse = await request(`/api/staff/catering/reservations/${reservation.id}/start-event`);
  assert.equal(startResponse.status, 200, await startResponse.clone().text());

  const [startedReservation, startedMaterial, startedBatch, startedLock] = await Promise.all([
    prisma.cateringReservation.findUniqueOrThrow({ where: { id: reservation.id } }),
    prisma.rawMaterial.findUniqueOrThrow({ where: { id: material.id } }),
    prisma.materialBatch.findUniqueOrThrow({ where: { id: batch.id } }),
    prisma.cateringIngredientLock.findUniqueOrThrow({ where: { id: lock.id } })
  ]);
  assert.equal(startedReservation.status, "in_progress");
  assert.equal(startedReservation.ingredients_locked, false);
  assert.equal(Number(startedMaterial.current_stock), 16);
  assert.equal(Number(startedBatch.remaining_quantity), 16);
  assert.equal(startedLock.is_released, true);

  const completeResponse = await request(`/api/staff/catering/reservations/${reservation.id}/complete`);
  assert.equal(completeResponse.status, 200, await completeResponse.clone().text());
  const retryResponse = await request(`/api/staff/catering/reservations/${reservation.id}/start-event`);
  assert.equal(retryResponse.status, 409);

  const [updatedReservation, updatedMaterial, updatedBatch, updatedLock, usedMovements, deductions] = await Promise.all([
    prisma.cateringReservation.findUniqueOrThrow({ where: { id: reservation.id } }),
    prisma.rawMaterial.findUniqueOrThrow({ where: { id: material.id } }),
    prisma.materialBatch.findUniqueOrThrow({ where: { id: batch.id } }),
    prisma.cateringIngredientLock.findUniqueOrThrow({ where: { id: lock.id } }),
    prisma.inventoryMovement.count({
      where: { source_reference: reservation.reservation_id, action: "Used" }
    }),
    prisma.inventoryTransaction.count({
      where: { reference: reservation.reservation_id, transaction_type: "deduct" }
    })
  ]);
  assert.equal(updatedReservation.status, "completed");
  assert.equal(Number(updatedMaterial.current_stock), 16);
  assert.equal(Number(updatedBatch.remaining_quantity), 16);
  assert.equal(updatedLock.is_released, true);
  assert.equal(usedMovements, 1);
  assert.equal(deductions, 1);
});

test("declining a catering booking with a payment is rejected", async () => {
  const reservation = await createReservation({
    status: "pending_approval",
    paidAmount: 500,
    totalPrice: 1000
  });

  const response = await request(`/api/staff/catering/reservations/${reservation.id}/decline`, {
    body: { reason: "Integration test decline; refund remains manual" }
  });
  assert.equal(response.status, 409);
  assert.match((await response.json()).message, /recorded payment cannot be declined/i);

  const [updatedReservation, payments] = await Promise.all([
    prisma.cateringReservation.findUniqueOrThrow({ where: { id: reservation.id } }),
    prisma.reservationPayment.findMany({
      where: { catering_reservation_id: reservation.id },
      select: { payment_stage: true, amount: true }
    })
  ]);
  assert.equal(updatedReservation.status, "pending_approval");
  assert.equal(payments.length, 1);
  assert.deepEqual(payments[0], { payment_stage: "downpayment", amount: 500 });
});

test("declining a pending unpaid booking releases its stock reservation", async () => {
  const reservation = await createReservation({ status: "pending_approval" });
  const { material, lock } = await createMaterialLock(reservation.id);
  const response = await request(`/api/staff/catering/reservations/${reservation.id}/decline`, {
    body: { reason: "Integration test unpaid decline" }
  });
  assert.equal(response.status, 200, await response.clone().text());

  const [updatedReservation, updatedMaterial, updatedLock] = await Promise.all([
    prisma.cateringReservation.findUniqueOrThrow({ where: { id: reservation.id } }),
    prisma.rawMaterial.findUniqueOrThrow({ where: { id: material.id } }),
    prisma.cateringIngredientLock.findUniqueOrThrow({ where: { id: lock.id } })
  ]);
  assert.equal(updatedReservation.status, "declined");
  assert.equal(Number(updatedMaterial.current_stock), 20);
  assert.equal(updatedLock.is_released, true);
});
