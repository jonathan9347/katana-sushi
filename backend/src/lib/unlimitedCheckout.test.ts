import assert from "node:assert/strict";
import test from "node:test";
import {
  buildUnlimitedPackageLines,
  keepPositiveQuantityLines,
  unlimitedPaxCountSchema,
  unlimitedRoundGuestCountSchema
} from "./unlimitedCheckout";

test("Unlimited round billing omits zero and unknown guest counts", () => {
  const lines = buildUnlimitedPackageLines({
    sessionId: "unlimited-1",
    paxCount: 7,
    pricePerPerson: 1500,
    rounds: [
      { round_number: 1, pax_count: 5 },
      { round_number: 2, pax_count: 0 },
      { round_number: 3, pax_count: 2 },
      { round_number: 4, pax_count: null }
    ]
  });

  assert.deepEqual(lines.map(({ name, covers, total }) => ({ name, covers, total })), [
    { name: "Unlimited round 1", covers: 5, total: 7500 },
    { name: "Unlimited round 3", covers: 2, total: 3000 }
  ]);
  assert.equal(lines.reduce((total, line) => total + line.total, 0), 10500);
});

test("first-round guest count must be positive while later-round count may be zero", () => {
  assert.equal(unlimitedPaxCountSchema.safeParse(5).success, true);
  assert.equal(unlimitedPaxCountSchema.safeParse(0).success, false);
  assert.equal(unlimitedRoundGuestCountSchema.safeParse({ additionalGuests: 0 }).success, true);
  assert.equal(unlimitedRoundGuestCountSchema.safeParse({ additionalGuests: 2 }).success, true);
});

test("checkout charge lines exclude all non-positive quantities", () => {
  const lines = keepPositiveQuantityLines([
    { name: "Round 1", quantity: 5 },
    { name: "Round 2", quantity: 0 },
    { name: "Invalid", quantity: -1 }
  ]);
  assert.deepEqual(lines, [{ name: "Round 1", quantity: 5 }]);
});
