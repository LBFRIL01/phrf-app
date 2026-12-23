// Clock times as people type them, and back.

/** "18:02:30", "18:02", "6:02:30 pm", "180230" -> seconds after midnight. */
export function parseTime(text: string | null | undefined): number | null {
  if (!text) return null;
  let t = String(text).trim().toLowerCase();
  if (!t) return null;
  let pm = false;
  let am = false;
  if (/\s*(pm|p)$/.test(t)) { pm = true; t = t.replace(/\s*(pm|p)$/, ""); }
  else if (/\s*(am|a)$/.test(t)) { am = true; t = t.replace(/\s*(am|a)$/, ""); }
  let h: number, m: number, s = 0;
  const colon = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  const digits = t.match(/^(\d{2})(\d{2})(\d{2})?$/);
  if (colon) { h = +colon[1]; m = +colon[2]; s = colon[3] ? +colon[3] : 0; }
  else if (digits) { h = +digits[1]; m = +digits[2]; s = digits[3] ? +digits[3] : 0; }
  else return null;
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (h > 23 || m > 59 || s > 59) return null;
  return h * 3600 + m * 60 + s;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Seconds after midnight -> "18:02:30". */
export function formatTime(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec)) return "";
  const v = ((Math.round(sec) % 86400) + 86400) % 86400;
  return `${pad(Math.floor(v / 3600))}:${pad(Math.floor((v % 3600) / 60))}:${pad(v % 60)}`;
}
