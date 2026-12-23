import { requireRole } from "@/lib/auth";
import type { Owner, OwnBoat } from "@/lib/types";
import { ApplyForm } from "./ApplyForm";

export const metadata = { title: "Apply for a rating" };

export default async function ApplyPage() {
  const { supabase, profile } = await requireRole("owner", "/apply");
  // These two hand over only the owner's own details, without committee notes.
  const [{ data: owners }, { data: boats }] = await Promise.all([supabase.rpc("my_owner_details"), supabase.rpc("my_boats")]);
  const owner = (owners as Partial<Owner>[] | null)?.[0];
  return (
    <>
      <h1>Apply for a PHRF rating</h1>
      <p className="muted">
        For new boats, renewals, rating changes (for example new sails or a different prop) and appeals. Fields marked *
        are required. You can add more files later from <em>My applications</em>.
      </p>
      <ApplyForm
        email={profile.email}
        owner={owner ?? { full_name: profile.full_name, phone: profile.phone }}
        boats={(boats ?? []) as OwnBoat[]}
      />
    </>
  );
}
