// Finds the standard (base) ratings that fit a boat's design. The list uses
// short forms ("Cat 387 WK", "Erickson 381 SD", "J 105") while applications
// say "Catalina 387" or "J/Boats J/105", so both sides are broken into
// simple word and number pieces before comparing.

export interface StandardRating {
  id: string;
  design: string;
  rating: number | null;
  notes: string | null;
  hidden_at?: string | null;
}

export interface StandardMatch extends StandardRating {
  exact: boolean;
}

// Spellings that mean the same builder or model line.
const SAME: Record<string, string> = {
  cat: "catalina", col: "columbia", erickson: "ericson", hinkley: "hinckley", impluse: "impulse",
  oc: "oceanis", oce: "oceanis", lapwarth: "lapworth", macintosh: "mcintosh",
  i: "1", ii: "2", iii: "3", // "Mk II" is the same as "-2"
};
// Words that only say "this is a boat company".
const FILLER = new Set(["boats", "boat", "yachts", "yacht", "marine", "sailboats", "the", "mk", "mark"]);

export function designTokens(s: string): string[] {
  const words = s.toLowerCase()
    .replace(/c\s*&\s*c/g, "cc")
    .replace(/[²³]/g, (c) => (c === "²" ? "2" : "3"))
    .match(/[a-z]+|\d+/g) ?? [];
  const out: string[] = [];
  for (const w of words) {
    const t = SAME[w] ?? w;
    if (FILLER.has(t)) continue;
    if (out[out.length - 1] === t) continue; // "J/Boats J/105" → j 105
    out.push(t);
  }
  return out;
}

function startsWith(a: string[], b: string[]) {
  return b.length > 0 && b.length <= a.length && b.every((t, i) => a[i] === t);
}

/** Standard ratings for a design, best first: exact matches, then close ones. */
export function matchStandard(design: string, list: StandardRating[], limit = 6): StandardMatch[] {
  const q = designTokens(design);
  // need at least a name and a number ("Hunter 30"), or one long word ("Nonsuch")
  if (q.length === 0 || (q.length === 1 && q[0].length < 4)) return [];
  const exact: StandardMatch[] = [];
  const close: StandardMatch[] = [];
  for (const s of list) {
    if (s.hidden_at) continue;
    const t = designTokens(s.design);
    if (t.length === q.length && startsWith(t, q)) exact.push({ ...s, exact: true });
    else if (q.length >= 2 && (startsWith(t, q) || startsWith(q, t)) && t.length >= 2) close.push({ ...s, exact: false });
  }
  return [...exact, ...close].slice(0, limit);
}

/** The rating to suggest: only when every exact match agrees on one number. */
export function suggestedRating(matches: StandardMatch[]): number | null {
  const exact = matches.filter((m) => m.exact && m.rating !== null);
  if (exact.length === 0) return null;
  const first = exact[0].rating;
  return exact.every((m) => m.rating === first) ? first : null;
}
