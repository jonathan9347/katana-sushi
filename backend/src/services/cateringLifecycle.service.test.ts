import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getCateringLifecycleActionFields,
  getCateringLifecycleActionGuard,
  type CateringLifecycleAction,
  type CateringLifecycleSnapshot
} from "./cateringLifecycle.service";

function booking(
  status: string,
  netPaid = 0,
  total = 100,
  planPercent: 50 | 100 | null = 50,
  hasRecordedPayment = netPaid > 0
): CateringLifecycleSnapshot {
  return { status, total, netPaid, planPercent, hasRecordedPayment };
}

function assertGuard(
  action: CateringLifecycleAction,
  snapshot: CateringLifecycleSnapshot,
  allowed: boolean,
  code?: string
) {
  const result = getCateringLifecycleActionGuard(action, snapshot);
  assert.equal(result.allowed, allowed);
  if (!allowed && code && !result.allowed) {
    assert.equal(result.code, code);
  }
}

test("pending bookings accept payments without being approved and approve only at the plan threshold", () => {
  const unpaid = booking("pending_approval");
  const partial = booking("pending_approval", 25);
  const threshold = booking("pending_approval", 50);

  assertGuard("record_payment", unpaid, true);
  assertGuard("approve", unpaid, false, "APPROVAL_PAYMENT_DUE");
  const insufficient = getCateringLifecycleActionGuard("approve", partial);
  assert.equal(insufficient.allowed, false);
  if (!insufficient.allowed) assert.match(insufficient.message, /PHP 25\.00 more/);
  assertGuard("approve", threshold, true);
  assert.equal(getCateringLifecycleActionFields(partial).can_approve, false);
  assert.equal(getCateringLifecycleActionFields(threshold).can_approve, true);
});

test("100 percent plan requires the full total before approval", () => {
  assertGuard("approve", booking("pending_approval", 99.99, 100, 100), false, "APPROVAL_PAYMENT_DUE");
  assertGuard("approve", booking("pending_approval", 100, 100, 100), true);
});

test("decline is limited to pending bookings with no recorded payment", () => {
  assertGuard("decline", booking("pending"), true);
  assertGuard("decline", booking("pending_approval", 10), false, "BOOKING_HAS_PAYMENT");
  assertGuard("decline", booking("confirmed"), false, "BOOKING_NOT_PENDING");
});

test("approval is required before cancel or start and cancellation stops when event starts", () => {
  assertGuard("cancel", booking("pending_approval", 50), false, "BOOKING_NOT_APPROVED");
  assertGuard("start", booking("pending_approval", 50), false, "BOOKING_NOT_CONFIRMED");
  assertGuard("start", booking("confirmed", 20), false, "CATERING_CONFIRMATION_PAYMENT_DUE");
  assertGuard("cancel", booking("confirmed", 50), true);
  assertGuard("start", booking("confirmed", 50), true);
  assertGuard("cancel", booking("in_progress", 50), false, "BOOKING_NOT_APPROVED");
});

test("end is limited to started bookings with no remaining balance", () => {
  assertGuard("end", booking("confirmed", 100), false, "BOOKING_NOT_IN_PROGRESS");
  assertGuard("end", booking("in_progress", 50), false, "CATERING_BALANCE_DUE");
  const due = getCateringLifecycleActionGuard("end", booking("in_progress", 50));
  assert.equal(due.allowed, false);
  if (!due.allowed) assert.match(due.message, /PHP 50\.00 is still due/);
  assertGuard("end", booking("in_progress", 100), true);
  assert.equal(getCateringLifecycleActionFields(booking("preparing", 100)).can_end, true);
});

test("legacy status spellings retain their approved, started, and closed meanings", () => {
  assertGuard("start", booking("approved", 50), true);
  assertGuard("cancel", booking("approved", 50), true);
  assertGuard("end", booking("pending_final_payment", 100), true);
  assertGuard("record_payment", booking("canceled", 0), false, "BOOKING_CLOSED");
  assertGuard("decline", booking("expired"), false, "BOOKING_NOT_PENDING");
});
