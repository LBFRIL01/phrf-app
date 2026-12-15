import { redirect } from "next/navigation";

// Start times now live on the combined Boats & ratings list. Old links and
// bookmarks land there, on the same course.
export default async function StartTimes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const p = Object.entries({ course: sp.course, q: sp.q, time: sp.time }).filter(([, v]) => v) as [string, string][];
  redirect(p.length ? `/?${new URLSearchParams(p)}` : "/");
}
