import { redirect } from "next/navigation";

// The committee's boat list is now the combined Boats & ratings list, which
// shows committee members owners, unrated boats and a link to each boat record.
export default async function Boats({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  redirect(sp.q ? `/?${new URLSearchParams({ q: sp.q })}` : "/");
}
