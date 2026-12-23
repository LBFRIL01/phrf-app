import Link from "next/link";
import { hasRole } from "@/lib/labels";
import type { Role } from "@/lib/types";

// Tabs shown at the top of every committee page, so the committee has one menu
// item ("Committee") and everything it needs inside it.
const TABS: { href: string; label: string; min: Role }[] = [
  { href: "/committee", label: "Applications", min: "committee" },
  { href: "/committee/meetings", label: "Meetings", min: "committee" },
  { href: "/announcements", label: "Announcements & documents", min: "committee" },
  { href: "/", label: "Boats & ratings", min: "committee" },
  { href: "/standards", label: "Standard ratings", min: "committee" },
  { href: "/committee/courses", label: "Courses", min: "admin" },
  { href: "/admin", label: "Admin", min: "admin" },
];

export function CommitteeNav({ role, current }: { role: Role | null | undefined; current: string }) {
  return (
    <nav className="tabs committee-nav" aria-label="Committee">
      {TABS.filter((t) => hasRole(role, t.min)).map((t) => (
        <Link key={t.href} href={t.href} className={current === t.href ? "active" : undefined}>{t.label}</Link>
      ))}
    </nav>
  );
}
