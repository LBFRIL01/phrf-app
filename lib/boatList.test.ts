import { test } from "node:test";
import assert from "node:assert/strict";
import { matches, passes, sortBoats, startTime, type ListBoat } from "./boatList.ts";

const boat = (p: Partial<ListBoat>): ListBoat => ({
  boat_id: p.boat_name ?? "x", sail_number: null, boat_name: null, make: null, model: null, year: null,
  rating: null, provisional: false, expires_on: null, ...p,
});

const rows = [
  boat({ boat_name: "Fast", sail_number: "USA 10", rating: 90 }),
  boat({ boat_name: "Slow", sail_number: "USA 9", rating: 210, provisional: true }),
  boat({ boat_name: "Middle", sail_number: null, rating: 150, expires_on: "2025-12-31" }),
  boat({ boat_name: "Unrated", sail_number: "123" }),
  boat({ boat_name: "Also slow", sail_number: "55", rating: 210 }),
];
const names = (r: ListBoat[]) => r.map((b) => b.boat_name);

test("start time: slower boats start earlier", () => {
  const c = { name: "A", distanceNm: 6, refRating: 225, refTime: 18 * 3600 };
  assert.equal(startTime(225, c), 18 * 3600);
  assert.equal(startTime(219, c), 18 * 3600 + 36);
  assert.equal(startTime(null, c), null);
});

test("default order is earliest start first, ties by name, unrated last", () => {
  assert.deepEqual(names(sortBoats(rows, "start")), ["Also slow", "Slow", "Middle", "Fast", "Unrated"]);
});

test("reversed start order still keeps unrated boats last", () => {
  assert.deepEqual(names(sortBoats(rows, "start", true)), ["Fast", "Middle", "Slow", "Also slow", "Unrated"]);
});

test("sail numbers sort as numbers, missing ones last", () => {
  assert.deepEqual(names(sortBoats(rows, "sail")), ["Also slow", "Unrated", "Slow", "Fast", "Middle"]);
});

test("name sort", () => {
  assert.deepEqual(names(sortBoats(rows, "name")), ["Also slow", "Fast", "Middle", "Slow", "Unrated"]);
});

test("filters and search", () => {
  const today = "2026-06-01";
  assert.deepEqual(names(rows.filter((b) => passes(b, "provisional", today))), ["Slow"]);
  assert.deepEqual(names(rows.filter((b) => passes(b, "expired", today))), ["Middle"]);
  assert.deepEqual(names(rows.filter((b) => passes(b, "unrated", today))), ["Unrated"]);
  assert.deepEqual(names(rows.filter((b) => passes(b, "no_sail", today))), ["Middle"]);
  assert.ok(matches(boat({ make: "J/Boats", model: "J/24" }), "j/boats j/24"));
  assert.ok(matches(boat({ owners: "Pat Jones" }), "jones"));
  assert.ok(!matches(boat({ boat_name: "Fast" }), "slow"));
});
