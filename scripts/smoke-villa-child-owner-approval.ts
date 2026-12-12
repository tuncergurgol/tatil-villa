import assert from "node:assert/strict";
import {
  guestPickerAdultsChildrenLimits,
  validateAdultsChildrenCapacity,
} from "../lib/villa-child-owner-approval";

assert.deepEqual(guestPickerAdultsChildrenLimits(2, 0, { adults: 2, children: 0 }), {
  adultMax: 2,
  childMax: 1,
});

assert.deepEqual(guestPickerAdultsChildrenLimits(2, 0, { adults: 2, children: 1 }), {
  adultMax: 2,
  childMax: 1,
});

assert.equal(
  validateAdultsChildrenCapacity(2, 0, 2, 1).ok,
  true
);
assert.equal(
  validateAdultsChildrenCapacity(2, 0, 2, 2).ok,
  false
);
assert.equal(
  validateAdultsChildrenCapacity(2, 0, 3, 0).ok,
  false
);
assert.equal(
  validateAdultsChildrenCapacity(4, 2, 4, 2).ok,
  true
);

console.log("villa child owner approval smoke ok");