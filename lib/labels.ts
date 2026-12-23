import type { AppStatus, AppType, Role } from "./types";

export const STATUS_LABEL: Record<AppStatus, string> = {
  received: "Received",
  needs_info: "Needs info",
  in_review: "In review",
  rated: "Rated",
  appealed: "Appealed",
  withdrawn: "Withdrawn",
};

export const STATUS_HELP: Record<AppStatus, string> = {
  received: "We have your application. The rating chair will check it soon.",
  needs_info: "The committee needs something more from you. See the note below.",
  in_review: "The committee is reviewing and voting.",
  rated: "Your rating has been issued.",
  appealed: "Your appeal is under review.",
  withdrawn: "This application was closed without a rating.",
};

export const TYPE_LABEL: Record<AppType, string> = {
  new: "New boat",
  renewal: "Renewal",
  change: "Rating change",
  appeal: "Appeal",
};

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Boat owner",
  committee: "Committee member",
  chair: "Rating chair",
  race_officer: "Race officer",
  admin: "Admin",
};

// Rank on the rating side. A race officer (left over from when this app ran
// races) can edit the course library but is not on the rating committee, so
// ranks like a boat owner here (see canRunRaces).
const RANK: Record<Role, number> = { owner: 0, race_officer: 0, committee: 1, chair: 2, admin: 3 };

/** Race officers and admins can edit the course library. */
export function canRunRaces(role: Role | null | undefined): boolean {
  return role === "race_officer" || role === "admin";
}
export function hasRole(role: Role | null | undefined, min: Role): boolean {
  return role ? RANK[role] >= RANK[min] : false;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = value.length === 10 ? new Date(value + "T12:00:00") : new Date(value);
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "America/Chicago" });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  return new Date(value).toLocaleString("en-US", {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago",
  });
}

export const SAIL_NEEDED = "sail # needed";

export function boatTitle(b: { name?: string | null; sail_number: string | null }): string {
  const sail = b.sail_number || SAIL_NEEDED;
  return b.name ? `${b.name} (${sail})` : sail;
}

export type ImportKind = "applications" | "ratings" | "standard_ratings";
export const IMPORT_KIND_LABEL: Record<ImportKind, string> = {
  applications: "Past applications",
  ratings: "Ratings already assigned",
  standard_ratings: "Standard ratings list",
};

const TZ = "America/Chicago";
function wallParts(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return p as Record<"year" | "month" | "day" | "hour" | "minute" | "second", string>;
}

/** "2026-06-03T19:30" typed in Texas time -> an ISO timestamp. */
export function centralToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(local)) return null;
  const guess = new Date(local.slice(0, 16) + ":00Z");
  const w = wallParts(guess);
  const wallAsUtc = Date.UTC(+w.year, +w.month - 1, +w.day, +w.hour, +w.minute, +w.second);
  return new Date(guess.getTime() + (guess.getTime() - wallAsUtc)).toISOString();
}

/** An ISO timestamp -> "2026-06-03T19:30" in Texas time, for a datetime-local box. */
export function isoToCentralInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const w = wallParts(new Date(iso));
  return `${w.year}-${w.month}-${w.day}T${w.hour}:${w.minute}`;
}

/** A rating as the handbook writes it: 195, or 195P while provisional. */
export function ratingLabel(r: { rating: number; provisional?: boolean | null }): string {
  return `${r.rating}${r.provisional ? "P" : ""}`;
}
