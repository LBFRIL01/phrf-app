import { test } from "node:test";
import assert from "node:assert/strict";
import { mapRatingRows, mapStandardRows, parseRatingCell, splitDesign } from "./ratingsImport.ts";

test("splits a design into builder and model", () => {
  assert.deepEqual(splitDesign("Hinckley Pilot 35"), { make: "Hinckley", model: "Pilot 35" });
  assert.deepEqual(splitDesign("J-24 (ODR)"), { make: "J", model: "24 (ODR)" });
  assert.deepEqual(splitDesign("CS36"), { make: "CS", model: "36" });
  assert.deepEqual(splitDesign("Nonsuch"), { make: "Nonsuch", model: "" });
});

test("reads ratings with a provisional p", () => {
  assert.deepEqual(parseRatingCell("195p"), { rating: "195", provisional: true });
  assert.deepEqual(parseRatingCell("-6"), { rating: "-6", provisional: false });
  assert.equal(parseRatingCell("fast"), null);
});

test("maps the pursuit sheet", () => {
  const { rows, problems, skipped } = mapRatingRows([
    { "Boat Name": "Caper", Skipper: "Buck Rawlston", "Boat Make": "Hinckley Pilot 35", "Sail No.": "1536", "PHRF Rating": "195p", "Times Verified": "5/13/25", "Course A start": "18:03:11" },
    { "Boat Name": "Gulf Breeze", Skipper: "Chris McMillan", "Boat Make": "Hunter 30", "Sail No.": "", "PHRF Rating": "183", Provisional: "yes", "Times Verified": "5/13/25" },
    { "Boat Name": "Any ODR J22", Skipper: "Any ODR J22", "Boat Make": "J-22 (ODR)", "Sail No.": "", "PHRF Rating": "180" },
    { "Boat Name": "", Skipper: "", "Boat Make": "J-80 (PHRF 155%)", "Sail No.": "", "PHRF Rating": "114" },
    { "Boat Name": "Oops", "PHRF Rating": "fast" },
  ]);
  assert.equal(skipped, 2);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { boat_name: "Caper", owner_name: "Buck Rawlston", sail_number: "1536", make: "Hinckley", model: "Pilot 35",
    rating: "195", configuration: "", effective_on: "2025-05-13", notes: "Provisional" });
  assert.equal(rows[1].notes, "Provisional");
  assert.equal(problems.filter((p) => p.level === "error").length, 1);
});

test("maps the standard list, allowing a blank rating", () => {
  const { rows, problems } = mapStandardRows([
    { Design: "J 105", PHRF: "87", Notes: "" },
    { Design: "Hinkley Southwester 42", PHRF: "", Notes: "" },
    { Design: "", PHRF: "12", Notes: "" },
  ]);
  assert.deepEqual(rows, [{ design: "J 105", rating: "87", notes: "" }, { design: "Hinkley Southwester 42", rating: "", notes: "" }]);
  assert.deepEqual(problems.map((p) => p.level), ["warning", "error"]);
});
