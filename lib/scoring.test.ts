import { test } from "node:test";
import assert from "node:assert/strict";
import {
  correctedTime, discardCount, formatDuration, formatTime, parseTime, pursuitStart, scoreRace, scoreSeries,
  type SeriesCell,
} from "./scoring.ts";

test("parses times the way people type them", () => {
  assert.equal(parseTime("18:02:30"), 64950);
  assert.equal(parseTime("18:02"), 64920);
  assert.equal(parseTime("6:02:30 pm"), 64950);
  assert.equal(parseTime("180230"), 64950);
  assert.equal(parseTime("25:00"), null);
  assert.equal(parseTime(""), null);
  assert.equal(formatTime(64950), "18:02:30");
  assert.equal(formatDuration(3750), "1:02:30");
});

test("pursuit starts match the May 2025 sheet (course A)", () => {
  const A = { distanceNm: 6.36, refRating: 225, refTime: parseTime("18:00:00")! };
  assert.equal(formatTime(pursuitStart(225, A)), "18:00:00"); // Wings
  assert.equal(formatTime(pursuitStart(168, A)), "18:06:03"); // sheet: 18:06:03 (Let's Do Boat Stuff)
  assert.equal(formatTime(pursuitStart(-6, A)), "18:24:29");  // sheet: 18:24:30 (Passion)
});

test("time on distance and time on time", () => {
  assert.equal(correctedTime(3600, 100, { method: "tod", distanceNm: 6, startType: "class" }), 3000);
  assert.equal(Math.round(correctedTime(3600, 100, { method: "tot", distanceNm: null, startType: "class", totA: 650, totB: 550 })!), 3600);
  assert.equal(correctedTime(3600, null, { method: "none", distanceNm: null, startType: "class" }), 3600);
});

test("a class race: places, ties and codes", () => {
  const setup = { startType: "class" as const, method: "tod" as const, distanceNm: 5, classStart: parseTime("18:00")! };
  const entries = [
    { id: "fast", rating: 60 }, { id: "slow", rating: 180 }, { id: "mid", rating: 120 },
    { id: "tie", rating: 120 }, { id: "dnf", rating: 100 }, { id: "nope", rating: 90 }, { id: "scp", rating: 120 },
  ];
  const t = (s: string) => parseTime(s);
  const rows = scoreRace(setup, entries, [
    { entryId: "fast", finishTime: t("19:00:00"), code: null },   // 3600 - 300 = 3300
    { entryId: "slow", finishTime: t("19:10:00"), code: null },   // 4200 - 900 = 3300 (tie with fast)
    { entryId: "mid", finishTime: t("19:05:00"), code: null },    // 3900 - 600 = 3300 (three-way tie)
    { entryId: "tie", finishTime: t("19:06:00"), code: null },    // 3960 - 600 = 3360
    { entryId: "dnf", finishTime: null, code: "DNF" },
    { entryId: "scp", finishTime: t("19:07:00"), code: "SCP", penaltyPct: 20 }, // 4020-600 = 3420, place 5
  ]);
  const by = Object.fromEntries(rows.map((r) => [r.entryId, r]));
  assert.equal(by.fast.points, 2);
  assert.equal(by.slow.points, 2);
  assert.equal(by.mid.points, 2);
  assert.equal(by.tie.points, 4);
  assert.equal(by.scp.points, 5 + 2);  // 20% of 8 = 1.6 -> 2
  assert.equal(by.dnf.points, 8);      // 7 entries + 1
  assert.equal(by.nope.code, "DNC");
  assert.equal(by.nope.points, 8);
});

test("a pursuit race is scored on finish order", () => {
  const pursuit = { distanceNm: 6, refRating: 200, refTime: parseTime("18:00")! };
  const setup = { startType: "pursuit" as const, method: "tod" as const, distanceNm: 6, classStart: null, pursuit };
  const rows = scoreRace(setup, [{ id: "a", rating: 200 }, { id: "b", rating: 100 }], [
    { entryId: "a", finishTime: parseTime("19:00:05"), code: null },
    { entryId: "b", finishTime: parseTime("19:00:00"), code: null },
  ]);
  assert.equal(rows[0].entryId, "b");
  assert.equal(rows[0].start, parseTime("18:10:00"));
  assert.equal(rows[1].points, 2);
});

test("discards follow the rule", () => {
  assert.equal(discardCount("", 10), 0);
  assert.equal(discardCount("4,8", 3), 0);
  assert.equal(discardCount("4,8", 4), 1);
  assert.equal(discardCount("4, 8", 9), 2);
});

test("series totals, discards and tie-breaks", () => {
  const cell = (points: number | null, code: SeriesCell["code"] = null): SeriesCell => ({ points, code, discardable: code !== "DNE" });
  const races = [
    { id: "r1", cells: new Map([["A", cell(1)], ["B", cell(2)], ["C", cell(3)]]) },
    { id: "r2", cells: new Map([["A", cell(3)], ["B", cell(1)], ["C", cell(2)]]) },
    { id: "r3", cells: new Map([["A", cell(2)], ["B", cell(3)], ["C", cell(4, "DNE")]]) },
    { id: "r4", cells: new Map([["A", cell(4, "DNF")], ["B", cell(null, "RDG")]]) },
  ];
  const rows = scoreSeries(["A", "B", "C"], races, 4, "4");
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  // A: 1+3+2+4 = 10, discard 4 -> 6
  assert.equal(by.A.net, 6);
  // B: RDG = average of 2,1,3 = 2 -> 2+1+3+2 = 8, discard 3 -> 5
  assert.equal(by.B.cells[3].points, 2);
  assert.equal(by.B.net, 5);
  // C: missing r4 -> DNC 4; DNE can't be discarded, so the DNC goes: 3+2+4 = 9
  assert.equal(by.C.cells[3].code, "DNC");
  assert.equal(by.C.cells[3].discarded, true);
  assert.equal(by.C.net, 9);
  assert.deepEqual(rows.map((r) => r.key), ["B", "A", "C"]);
});

test("a tie on points is broken by best scores, then the last race", () => {
  const c = (p: number): SeriesCell => ({ points: p, code: null, discardable: true });
  const races = [
    { id: "1", cells: new Map([["X", c(1)], ["Y", c(2)]]) },
    { id: "2", cells: new Map([["X", c(3)], ["Y", c(2)]]) },
  ];
  const rows = scoreSeries(["X", "Y"], races, 3, "");
  assert.equal(rows[0].key, "X"); // X has a first; Y does not
  assert.equal(rows[0].tieNote, "Tie broken by RRS A8");
  const races2 = [
    { id: "1", cells: new Map([["X", c(1)], ["Y", c(2)]]) },
    { id: "2", cells: new Map([["X", c(2)], ["Y", c(1)]]) },
  ];
  assert.equal(scoreSeries(["X", "Y"], races2, 3, "")[0].key, "Y"); // same scores: better in the last race
});
