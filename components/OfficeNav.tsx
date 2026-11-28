import Link from "next/link";
import { EVENT_STATUS_SHORT, type RaceEvent } from "@/lib/races";

const TABS: [string, string][] = [["", "Setup"], ["/entries", "Entries"], ["/races", "Races and scoring"], ["/protests", "Protests"], ["/people", "Volunteers and record"]];

/** The heading and tabs on every race office page for one event. */
export function OfficeNav({ event, current }: { event: Pick<RaceEvent, "id" | "name" | "status">; current: string }) {
  return (
    <>
      <p className="small"><Link href="/race-office">← Race office</Link> · <Link href={`/races/${event.id}`}>Public page</Link></p>
      <h1>{event.name} <span className="badge">{EVENT_STATUS_SHORT[event.status]}</span></h1>
      <nav className="tabs" aria-label="Event">
        {TABS.map(([path, label]) => (
          <Link key={path} href={`/race-office/events/${event.id}${path}`} className={current === path ? "active" : undefined}>{label}</Link>
        ))}
      </nav>
    </>
  );
}
