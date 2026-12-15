// Race marks and course distances. A course is written as its marks in
// order, for example "GAP 5 GAP" or "THead, 55, THead"; its distance is the
// sum of the legs between the marks' charted positions.

export interface Mark { code: string; lat: number; lon: number; description?: string | null }

const key = (s: string) => s.trim().toUpperCase().replace(/[\s\-]/g, "");

/** Splits "GAP 5 GAP", "GAP-5-GAP" (only for numbered marks) or "GAP, NAS Pier, GAP" into mark codes. */
export function parseMarkList(text: string | null | undefined, marks: Mark[]): { codes: string[]; unknown: string[] } {
  const t = (text ?? "").trim();
  if (!t) return { codes: [], unknown: [] };
  const known = new Map(marks.map((m) => [key(m.code), m.code]));
  // multi-word codes such as "NAS Pier" are matched first
  let rest = t.replace(/\bT[\s-]?head\b/gi, "THEAD");
  const multi = marks.filter((m) => /\s/.test(m.code)).sort((a, b) => b.code.length - a.code.length);
  for (const m of multi) rest = rest.replace(new RegExp(m.code.replace(/\s+/g, "\\s+"), "gi"), key(m.code));
  const parts = rest.split(/[\s,;>→]+|(?<=\w)-(?=\w)/).map((p) => p.trim()).filter(Boolean);
  const codes: string[] = [];
  const unknown: string[] = [];
  for (const p of parts) {
    const code = known.get(key(p));
    if (code) codes.push(code); else unknown.push(p);
  }
  return { codes, unknown };
}

/** Great-circle distance in nautical miles. */
export function nauticalMiles(a: Pick<Mark, "lat" | "lon">, b: Pick<Mark, "lat" | "lon">): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return (2 * 6371008.8 * Math.asin(Math.sqrt(h))) / 1852;
}

/** True bearing from a to b, in whole degrees. */
export function bearing(a: Pick<Mark, "lat" | "lon">, b: Pick<Mark, "lat" | "lon">): number {
  const r = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
  return (Math.round(Math.atan2(y, x) / r) + 360) % 360;
}

export interface Leg { from: string; to: string; nm: number; bearing: number }

/** The legs of a course and its total length (rounded to hundredths of a mile). */
export function courseLegs(codes: string[], marks: Mark[]): { legs: Leg[]; total: number | null } {
  const by = new Map(marks.map((m) => [m.code, m]));
  const legs: Leg[] = [];
  for (let i = 1; i < codes.length; i++) {
    const a = by.get(codes[i - 1]);
    const b = by.get(codes[i]);
    if (!a || !b) return { legs, total: null };
    legs.push({ from: a.code, to: b.code, nm: nauticalMiles(a, b), bearing: bearing(a, b) });
  }
  if (!legs.length) return { legs, total: null };
  return { legs, total: Math.round(legs.reduce((s, l) => s + l.nm, 0) * 100) / 100 };
}

/** A course's full length: its legs plus the run from the line to the first mark and from the last mark back to the line. */
export function courseTotal(codes: string[], marks: Mark[], startFinishNm = 0): number | null {
  const { total } = courseLegs(codes, marks);
  if (total == null) return null;
  return Math.round((total + 2 * startFinishNm) * 100) / 100;
}
