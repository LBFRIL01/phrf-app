import { test } from "node:test";
import assert from "node:assert/strict";
import { bearing, courseLegs, nauticalMiles, parseMarkList, type Mark } from "./marks.ts";

// From the CCYC Corpus Christi Bay Race Course Marks chart (decimal minutes)
const dm = (d: number, m: number) => d + m / 60;
const MARKS: Mark[] = [
  { code: "THead", lat: dm(27, 47.556), lon: -dm(97, 23.298) },
  { code: "GAP", lat: dm(27, 48.0066), lon: -dm(97, 23.1783) },
  { code: "1", lat: dm(27, 47.412), lon: -dm(97, 22.698) },
  { code: "4", lat: dm(27, 47.4), lon: -dm(97, 19.002) },
  { code: "5", lat: dm(27, 46.74), lon: -dm(97, 20.016) },
  { code: "43", lat: dm(27, 48.585), lon: -dm(97, 14.1916) },
  { code: "NAS Pier", lat: dm(27, 42.066), lon: -dm(97, 15.162) },
  { code: "12", lat: dm(27, 43.098), lon: -dm(97, 13.122) },
];
const m = (c: string) => MARKS.find((x) => x.code === c)!;

test("distances agree with the chart's table", () => {
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.02, `${a} vs ${b}`);
  close(nauticalMiles(m("THead"), m("GAP")), 0.46);
  close(nauticalMiles(m("GAP"), m("1")), 0.729);
  close(nauticalMiles(m("GAP"), m("4")), 3.741);
  close(nauticalMiles(m("GAP"), m("5")), 3.067);
  close(nauticalMiles(m("GAP"), m("43")), 7.962);
  close(nauticalMiles(m("NAS Pier"), m("12")), 2.075);
  assert.equal(bearing(m("THead"), m("GAP")), 13);  // chart: 13°
  assert.equal(bearing(m("GAP"), m("THead")), 193); // chart: 193°
});

test("reads a course written several ways", () => {
  assert.deepEqual(parseMarkList("GAP 5 GAP", MARKS).codes, ["GAP", "5", "GAP"]);
  assert.deepEqual(parseMarkList("thead, nas pier, 12, T-head", MARKS), { codes: ["THead", "NAS Pier", "12", "THead"], unknown: [] });
  assert.deepEqual(parseMarkList("GAP-4-1-GAP", MARKS).codes, ["GAP", "4", "1", "GAP"]);
  assert.deepEqual(parseMarkList("GAP 99 GAP", MARKS).unknown, ["99"]);
});

test("course length is the sum of the legs", () => {
  const { legs, total } = courseLegs(["GAP", "5", "GAP"], MARKS);
  assert.equal(legs.length, 2);
  assert.equal(total, Math.round(2 * nauticalMiles(m("GAP"), m("5")) * 100) / 100);
  assert.equal(courseLegs(["GAP"], MARKS).total, null);
});

test("course total adds the line-to-gap run at both ends", async () => {
  const { courseTotal } = await import("./marks.ts");
  const m = [
    { code: "GAP", lat: 27 + 48.0066 / 60, lon: -(97 + 23.1783 / 60) },
    { code: "71", lat: 27 + 46.1220 / 60, lon: -(97 + 20.9430 / 60) },
  ];
  const plain = courseTotal(["GAP", "71", "GAP"], m)!;
  assert.equal(courseTotal(["GAP", "71", "GAP"], m, 0.46), Math.round((plain + 0.92) * 100) / 100);
  // course A from the May 2025 sheet is 6.36 nm; the chart gives within 0.05
  assert.ok(Math.abs(courseTotal(["GAP", "71", "GAP"], m, 0.46)! - 6.36) < 0.05);
  assert.equal(courseTotal(["GAP"], m, 0.46), null);
});
