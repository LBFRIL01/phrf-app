import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { STATUS_HELP, TYPE_LABEL, boatTitle, formatDate, formatDateTime } from "@/lib/labels";
import type { OwnApplication } from "@/lib/types";
import { StatusBadge } from "@/components/StatusBadge";
import { Notice } from "@/components/Notice";
import { AttachmentList } from "@/components/AttachmentList";
import { AttachmentUploader } from "@/components/AttachmentUploader";
import { DetailsView } from "@/components/DetailsView";

export const metadata = { title: "Application" };

export default async function MyApplication({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase } = await requireRole("owner", `/my/${id}`);
  const [{ data }, { data: history }] = await Promise.all([
    supabase.rpc("my_applications").eq("id", id).maybeSingle(),
    supabase.rpc("my_application_history", { p_app: id }),
  ]);
  if (!data) notFound();
  const app = data as OwnApplication;
  const events = (history ?? []) as HistoryStep[];
  const lastNote = events.find((e) => e.note)?.note;
  const open = !["rated", "withdrawn"].includes(app.status);

  return (
    <>
      <Notice ok={sp.ok} error={sp.error} />
      <p className="small"><Link href="/my">← My applications</Link></p>
      <h1>{app.number}: {boatTitle({ name: app.boat_name, sail_number: app.sail_number })}</h1>
      <div className="card">
        <p style={{ marginTop: 0 }}><StatusBadge status={app.status} /> <span className="muted">{TYPE_LABEL[app.type]} · received {formatDate(app.received_at)}</span></p>
        <p>{STATUS_HELP[app.status]}</p>
        {(app.status === "in_review" || app.status === "appealed") && app.review_deadline && (
          <p className="notice ok">The committee&apos;s review closes on <strong>{formatDate(app.review_deadline)}</strong>. You are welcome to take part and to send
            the committee anything that helps before then, but you don&apos;t have to.</p>
        )}
        {lastNote && app.status === "needs_info" && <p className="notice warn"><strong>From the committee:</strong> {lastNote}</p>}
        {app.status === "rated" && (
          <p>Rating: <span className="big-number">{app.final_rating}{app.provisional ? "P" : ""}</span> seconds per mile{app.decided_at ? `, issued ${formatDate(app.decided_at)}` : ""}{app.expires_on ? `, valid through ${formatDate(app.expires_on)}` : ""}.
            {app.provisional && <><br /><span className="small">P means provisional: the committee watches the boat&apos;s results for at least four regattas before the rating becomes final, and may change it by more than 6 seconds a mile in that time.</span></>}
            {app.decision_notes && <><br /><span className="muted">{app.decision_notes}</span></>}</p>
        )}
      </div>

      <h2>Files</h2>
      <div className="card">
        <AttachmentList supabase={supabase} applicationId={app.id} />
        {open && <AttachmentUploader applicationId={app.id} />}
      </div>

      <h2>What you submitted</h2>
      <div className="card">
        {Object.keys(app.details).length === 0 && !app.owner_notes
          ? <p className="muted">This application was sent in before this site, so its answers aren&apos;t shown here.</p>
          : <><DetailsView details={app.details} />{app.owner_notes && <p><strong>Notes:</strong> {app.owner_notes}</p>}</>}
      </div>

      {events.length > 0 && <h2>History</h2>}
      <ul className="small">
        {events.map((e, i) => (
          <li key={i}>{formatDateTime(e.at)}: {describe(e)}</li>
        ))}
      </ul>
    </>
  );
}

interface HistoryStep { at: string; action: string; status: string | null; rating: string | null; provisional: boolean | null; note: string | null }

function describe(e: HistoryStep) {
  if (e.action === "submitted") return "Submitted";
  if (e.action === "rated") return `Rated ${e.rating}${e.provisional ? "P" : ""}`;
  if (e.action === "rating_undone") return "Rating reopened for review";
  if (e.action === "status_changed") return `Status changed to ${String(e.status).replace("_", " ")}`;
  return e.action;
}
