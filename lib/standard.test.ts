import { test } from "node:test";
import assert from "node:assert/strict";
import { designTokens, matchStandard, suggestedRating, type StandardRating } from "./standard.ts";

const list: StandardRating[] = [
  { id: "1", design: "J 105", rating: 87, notes: null },
  { id: "2", design: "Cat 387 WK", rating: 135, notes: null },
  { id: "3", design: "Hunter 30 SD", rating: 180, notes: null },
  { id: "4", design: "Hunter 30 SD", rating: 186, notes: "+6 for non stock 115 Genoa" },
  { id: "5", design: "Hunter 30", rating: 183, notes: null },
  { id: "6", design: "C & C 38-2", rating: 117, notes: null },
  { id: "7", design: "J 24", rating: 168, notes: null },
  { id: "8", design: "Erickson 381 SD", rating: 120, notes: null },
  { id: "9", design: "X-412", rating: 63, notes: null },
  { id: "10", design: "Tartan 10", rating: 126, notes: null, hidden_at: "2026-01-01" },
];

test("design names are broken into comparable pieces", () => {
  assert.deepEqual(designTokens("J/Boats J/105"), ["j", "105"]);
  assert.deepEqual(designTokens("J-105"), ["j", "105"]);
  assert.deepEqual(designTokens("Catalina 387"), ["catalina", "387"]);
  assert.deepEqual(designTokens("C&C 38-2"), ["cc", "38", "2"]);
  assert.deepEqual(designTokens("X Yacht X412"), ["x", "412"]);
  assert.deepEqual(designTokens("Catalina 400 MK II"), ["catalina", "400", "2"]);
});

test("finds exact and close standard ratings", () => {
  assert.deepEqual(matchStandard("J/Boats J/105", list).map((m) => [m.id, m.exact]), [["1", true]]);
  assert.deepEqual(matchStandard("Catalina 387", list).map((m) => [m.id, m.exact]), [["2", false]]);
  assert.deepEqual(matchStandard("Hunter 30 SD", list).map((m) => m.id), ["3", "4", "5"]);
  assert.deepEqual(matchStandard("C&C 38-2", list).map((m) => m.id), ["6"]);
  assert.deepEqual(matchStandard("Ericson 381 Shoal", list).map((m) => m.id), []);
  assert.deepEqual(matchStandard("Ericson 381 SD", list).map((m) => m.id), ["8"]);
  assert.deepEqual(matchStandard("X Yacht X412", list).map((m) => m.id), ["9"]);
  assert.deepEqual(matchStandard("J 245", list), []);
  assert.deepEqual(matchStandard("Tartan 10", list), [], "hidden rows are ignored");
  assert.deepEqual(matchStandard("J", list), [], "too vague");
});

test("suggests a rating only when the exact matches agree", () => {
  assert.equal(suggestedRating(matchStandard("J 105", list)), 87);
  assert.equal(suggestedRating(matchStandard("Hunter 30 SD", list)), null);
  assert.equal(suggestedRating(matchStandard("Catalina 387", list)), null);
});
