import assert from "node:assert/strict";
import test from "node:test";
import { kitchenStationSchema } from "./productKitchenStation";

test("accepts only hot and roll kitchen stations", () => {
  assert.equal(kitchenStationSchema.parse("hot"), "hot");
  assert.equal(kitchenStationSchema.parse("roll"), "roll");
  assert.equal(kitchenStationSchema.safeParse("cold").success, false);
  assert.equal(kitchenStationSchema.safeParse("").success, false);
  assert.equal(kitchenStationSchema.safeParse(null).success, false);
});
