import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTime, parseTime } from "./time.ts";

test("parses times the way people type them", () => {
  assert.equal(parseTime("18:02:30"), 64950);
  assert.equal(parseTime("18:02"), 64920);
  assert.equal(parseTime("6:02:30 pm"), 64950);
  assert.equal(parseTime("180230"), 64950);
  assert.equal(parseTime("25:00"), null);
  assert.equal(parseTime(""), null);
  assert.equal(formatTime(64950), "18:02:30");
});
