// The one combined boat list: ratings, pursuit start times and (for the
// committee) boat records. Pure, so it can be unit tested.

export interface ListBoat {
  boat_id: string;
  sail_number: string | null;
  boat_name: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
  rating: number | null;
  provisional: boolean;
  expires_on: string | null;
  owners?: string;
}

export interface ListCourse { name: string; distanceNm: number; refRating: number; refTime: number }

export type SortKey = "start" | "name" | "sail" | "rating" | "design";
export type Filter = "all" | "provisional" | "expired" | "unrated" | "no_sail";

export const SORT_KEYS: SortKey[] = ["start", "name", "sail", "rating", "design"];
export const FILTERS: [Filter, string][] = [
  ["all", "All"], ["provisional", "Provisional (P)"], ["expired", "Expired"], ["unrated", "No rating"], ["no_sail", "Sail # needed"],
];
export const COMMITTEE_FILTERS: Filter[] = ["unrated", "no_sail"];

/** Pursuit start, in seconds after midnight: slower boats (higher ratings) start earlier. */
export function startTime(rating: number | null, c: ListCourse): number | null {
  if (rating == null) return null;
  return Math.round(c.refTime + (c.refRating - rating) * c.distanceNm);
}

const text = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
const design = (b: ListBoat) => [b.make, b.model].filter(Boolean).join(" ");

/** Sail numbers sort as numbers where they are numbers ("USA 9" before "USA 10"). */
function compareText(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
}

export function matches(b: ListBoat, q: string): boolean {
  const s = text(q);
  if (!s) return true;
  return [b.sail_number, b.boat_name, b.make, b.model, design(b), b.owners].some((v) => text(v).includes(s));
}

export function passes(b: ListBoat, f: Filter, today: string): boolean {
  switch (f) {
    case "provisional": return b.rating != null && b.provisional;
    case "expired": return b.rating != null && !!b.expires_on && b.expires_on < today;
    case "unrated": return b.rating == null;
    case "no_sail": return !b.sail_number;
    default: return true;
  }
}

/**
 * Sort the list. Earliest start first is the same order on every course
 * (highest rating first), so "start" does not need to know the course.
 * Boats without a rating always go last. desc flips the chosen order.
 */
export function sortBoats(rows: ListBoat[], key: SortKey, desc = false): ListBoat[] {
  const byName = (a: ListBoat, b: ListBoat) => compareText(text(a.boat_name), text(b.boat_name)) || compareText(text(a.sail_number), text(b.sail_number));
  const cmp = (a: ListBoat, b: ListBoat): number => {
    switch (key) {
      case "start": return (b.rating! - a.rating!) || byName(a, b);
      case "rating": return (a.rating! - b.rating!) || byName(a, b);
      case "sail": {
        if (!a.sail_number !== !b.sail_number) return a.sail_number ? -1 : 1;
        return compareText(text(a.sail_number), text(b.sail_number)) || byName(a, b);
      }
      case "design": return compareText(text(design(a)), text(design(b))) || byName(a, b);
      default: return byName(a, b);
    }
  };
  const needsRating = key === "start" || key === "rating";
  const rated = rows.filter((r) => !needsRating || r.rating != null);
  const unrated = needsRating ? rows.filter((r) => r.rating == null).sort(byName) : [];
  const sorted = [...rated].sort(cmp);
  if (desc) sorted.reverse();
  return [...sorted, ...unrated];
}
