// Spreadsheet rows for the two rating imports:
//  - ratings already assigned (for example the pursuit start sheet)
//  - the standard (base) ratings list for common designs
// Column names are matched loosely, like the application import.

import { parseDate, type ImportProblem } from "./import.ts";

export interface RatingImportRow {
  boat_name: string;
  owner_name: string;
  sail_number: string;
  make: string;
  model: string;
  rating: string;
  configuration: string;
  effective_on: string;
  notes: string;
}

export interface StandardImportRow {
  design: string;
  rating: string;
  notes: string;
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function pick(rec: Record<string, string>, names: string[]): string {
  const wanted = names.map(key);
  for (const [h, v] of Object.entries(rec)) if (wanted.includes(key(h))) return (v ?? "").toString().trim();
  return "";
}

/** "Hinckley Pilot 35" → Hinckley / Pilot 35; "J-24 (ODR)" → J / 24 (ODR); "CS36" → CS / 36. */
export function splitDesign(design: string): { make: string; model: string } {
  const d = design.trim().replace(/\s+/g, " ");
  if (!d) return { make: "", model: "" };
  const m = d.match(/^([A-Za-z]{1,3})[- ]?(\d.*)$/);
  if (m) return { make: m[1], model: m[2] };
  const i = d.indexOf(" ");
  return i < 0 ? { make: d, model: "" } : { make: d.slice(0, i), model: d.slice(i + 1) };
}

/** A rating like 195, +87, -6 or 195p (p = provisional). */
export function parseRatingCell(s: string): { rating: string; provisional: boolean } | null {
  const m = s.trim().match(/^\+?(-?\d{1,3})\s*(p)?$/i);
  if (!m) return null;
  return { rating: String(parseInt(m[1], 10)), provisional: Boolean(m[2]) };
}

const YES = /^(y|yes|true|x|p|provisional)$/i;

export function mapRatingRows(records: Record<string, string>[]): { rows: RatingImportRow[]; problems: ImportProblem[]; skipped: number } {
  const rows: RatingImportRow[] = [];
  const problems: ImportProblem[] = [];
  let skipped = 0;
  const seen = new Map<string, number>();
  records.forEach((rec, i) => {
    const n = i + 1;
    if (Object.values(rec).every((v) => !String(v ?? "").trim())) return;
    const boat_name = pick(rec, ["boat name", "boat", "yacht", "yacht name", "name"]);
    const sail_number = pick(rec, ["sail no", "sail number", "sail", "sail #", "sail num"]);
    const ratingCell = pick(rec, ["phrf rating", "rating", "phrf", "final rating"]);
    const design = pick(rec, ["boat make", "design", "make/model", "make and model", "boat model", "model"]);
    // a class line such as "Any ODR J22" is not one boat
    if ((!boat_name && !sail_number) || /^any\b/i.test(boat_name)) {
      skipped++;
      problems.push({ row: n, level: "warning", message: `"${boat_name || design || "blank"}" is a class line, not a boat; skipped. Class ratings belong in the standard list.` });
      return;
    }
    const r = parseRatingCell(ratingCell);
    if (!r) {
      problems.push({ row: n, level: "error", message: `Rating "${ratingCell}" must be a whole number of seconds per mile (a trailing p for provisional is fine).` });
      return;
    }
    const provisional = r.provisional || YES.test(pick(rec, ["provisional", "prov"]));
    const date = parseDate(pick(rec, ["times verified", "verified", "date verified", "effective", "effective date", "date rated", "rating date", "date"]));
    if (date === null) problems.push({ row: n, level: "warning", message: "Date not understood; using today." });
    const notes = [provisional ? "Provisional" : "", pick(rec, ["notes", "note", "comments", "adjustments"])].filter(Boolean).join(". ");
    const configuration = pick(rec, ["configuration", "config", "rating type"]);
    const { make, model } = splitDesign(design);
    if (!sail_number) problems.push({ row: n, level: "warning", message: `No sail number for ${boat_name}; matched by boat name.` });
    const k = `${sail_number}|${boat_name}|${configuration}`.toLowerCase();
    if (seen.has(k)) problems.push({ row: n, level: "warning", message: `Same boat and configuration as row ${seen.get(k)}; the later row wins.` });
    else seen.set(k, n);
    rows.push({ boat_name, owner_name: pick(rec, ["skipper", "owner", "owner name", "helm"]), sail_number, make, model,
      rating: r.rating, configuration, effective_on: date ?? "", notes });
  });
  return { rows, problems, skipped };
}

export function mapStandardRows(records: Record<string, string>[]): { rows: StandardImportRow[]; problems: ImportProblem[] } {
  const rows: StandardImportRow[] = [];
  const problems: ImportProblem[] = [];
  records.forEach((rec, i) => {
    const n = i + 1;
    if (Object.values(rec).every((v) => !String(v ?? "").trim())) return;
    const design = pick(rec, ["design", "boat", "boat make", "make/model", "make and model", "model", "class"]);
    const ratingCell = pick(rec, ["phrf", "rating", "base", "base rating", "phrf rating", "standard rating"]);
    const notes = pick(rec, ["notes", "note", "comments", "remarks"]);
    if (!design) { problems.push({ row: n, level: "error", message: "No design (make and model)." }); return; }
    let rating = "";
    if (ratingCell) {
      const r = parseRatingCell(ratingCell);
      if (!r) { problems.push({ row: n, level: "error", message: `Rating "${ratingCell}" for ${design} must be a whole number.` }); return; }
      rating = r.rating;
    } else {
      problems.push({ row: n, level: "warning", message: `${design} has no rating; it is listed without one.` });
    }
    rows.push({ design, rating, notes });
  });
  return { rows, problems };
}
