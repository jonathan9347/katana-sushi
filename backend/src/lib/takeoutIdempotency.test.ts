import assert from "node:assert/strict";
import test from "node:test";
import { matchesTakeoutTransaction, type ExpectedTakeoutTransaction } from "./takeoutIdempotency";

const expected: ExpectedTakeoutTransaction = {
  transactionType: "takeout",
  customerName: "Ava Guest",
  paymentMethod: "cash",
  subtotal: 250,
  tax: 0,
  discountAmount: 0,
  discountBase: 250,
  discountRate: 0.2,
  guestCount: 1,
  discountGuestCount: 0,
  total: 250,
  cashReceived: 300,
  changeDue: 50,
  items: [
    { productId: "roll-1", quantity: 1, unitPrice: 100 },
    { productId: "hot-1", quantity: 1, unitPrice: 150 }
  ]
};

const existing = {
  transaction_type: "takeout",
  customer_name: "Ava Guest",
  payment_method: "cash",
  subtotal: 250,
  tax: 0,
  discount_amount: 0,
  discount_base_snapshot: 250,
  discount_rate_snapshot: 0.2,
  guest_count: 1,
  discount_guest_count: 0,
  total: 250,
  cash_received: 300,
  change_due: 50,
  items: [
    { selling_product_id: "hot-1", quantity: 1, unit_price: 150 },
    { selling_product_id: "roll-1", quantity: 1, unit_price: 100 }
  ]
};

test("recognizes a retry of the same takeout transaction regardless of item order", () => {
  assert.equal(matchesTakeoutTransaction(existing, expected), true);
});

test("rejects a takeout retry when its payment or order contents changed", () => {
  assert.equal(matchesTakeoutTransaction(existing, { ...expected, cashReceived: 250, changeDue: 0 }), false);
  assert.equal(matchesTakeoutTransaction(existing, {
    ...expected,
    items: [{ productId: "roll-1", quantity: 2, unitPrice: 100 }]
  }), false);
});
