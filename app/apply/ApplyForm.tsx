"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { uploadFiles, type FileKind, MAX_FILE_MB } from "@/lib/upload";
import type { AppType, OwnBoat, Owner } from "@/lib/types";

type Prefill = Partial<Pick<Owner, "full_name" | "phone" | "club" | "us_sailing_number">>;

const FILE_SLOTS: { kind: FileKind; label: string; hint: string; accept: string }[] = [
  { kind: "photo", label: "Photos", hint: "Profile, stern, rig and propeller", accept: "image/*" },
  { kind: "sail_measurements", label: "Sail measurement sheet", hint: "PDF or photo", accept: "image/*,application/pdf" },
  { kind: "certificate", label: "Prior certificates", hint: "From other PHRF fleets, if any", accept: "image/*,application/pdf" },
  { kind: "payment", label: "Payment confirmation", hint: "Receipt or screenshot", accept: "image/*,application/pdf" },
];

/** Turns form fields named like "boat.name" into { boat: { name } }. */
function toPayload(form: HTMLFormElement) {
  const out: Record<string, unknown> = {};
  new FormData(form).forEach((value, name) => {
    if (typeof value !== "string" || name.startsWith("file:")) return;
    const v = value.trim();
    if (!v) return;
    const parts = name.split(".");
    let node = out as Record<string, unknown>;
    parts.slice(0, -1).forEach((p) => { node = (node[p] ??= {}) as Record<string, unknown>; });
    node[parts[parts.length - 1]] = v;
  });
  return out;
}

export function ApplyForm({ email, owner, boats }: { email: string; owner: Prefill; boats: OwnBoat[] }) {
  const router = useRouter();
  const [type, setType] = useState<AppType>(boats.length ? "renewal" : "new");
  const [boatId, setBoatId] = useState<string>(boats[0]?.id ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [multihull, setMultihull] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boat = useMemo(() => boats.find((b) => b.id === boatId) ?? null, [boats, boatId]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setError(null);
    const payload = toPayload(form);
    payload.attestation = { ...(payload.attestation as object), at: new Date().toISOString() };

    const files: { file: File; kind: FileKind }[] = [];
    for (const slot of FILE_SLOTS) {
      const input = form.elements.namedItem(`file:${slot.kind}`) as HTMLInputElement | null;
      Array.from(input?.files ?? []).forEach((file) => files.push({ file, kind: slot.kind }));
    }
    const tooBig = files.find((f) => f.file.size > MAX_FILE_MB * 1024 * 1024);
    if (tooBig) { setError(`${tooBig.file.name} is over ${MAX_FILE_MB} MB. Please pick a smaller file.`); return; }
    if (type === "new" && !files.some((f) => f.kind === "photo")) {
      if (!window.confirm("You haven't added any photos. The committee usually needs them for a new boat. Submit anyway?")) return;
    }

    const supabase = createClient();
    setBusy("Submitting your application…");
    const { data, error } = await supabase.rpc("submit_application", { p: payload });
    if (error || !data?.[0]) { setBusy(null); setError(error?.message ?? "Something went wrong. Please try again."); return; }
    const { id, number } = data[0] as { id: string; number: string };

    let problems: string[] = [];
    if (files.length) {
      setBusy(`Uploading files (0 of ${files.length})…`);
      problems = await uploadFiles(supabase, id, files, (d, t) => setBusy(`Uploading files (${d} of ${t})…`));
    }
    const msg = problems.length
      ? `Application ${number} was submitted, but some files did not upload: ${problems.join(" ")} You can add them below.`
      : `Thank you! Application ${number} was submitted.`;
    router.push(`/my/${id}?${problems.length ? "error" : "ok"}=${encodeURIComponent(msg)}`);
    router.refresh();
  }

  // Changing the boat in the picker re-fills the form, so the key forces fresh defaults.
  const b = boat;
  return (
    <form onSubmit={onSubmit} key={boatId || "new"}>
      <fieldset>
        <legend>What are you applying for?</legend>
        <div className="grid">
          <label>
            Application type *
            <select name="type" value={type} onChange={(e) => setType(e.target.value as AppType)}>
              <option value="new">New boat (first rating here)</option>
              <option value="renewal">Renewal (no changes)</option>
              <option value="change">Rating change (sails, rig, prop…)</option>
              <option value="appeal">Appeal of a rating</option>
            </select>
          </label>
          {boats.length > 0 && (
            <label>
              Boat
              <select value={boatId} onChange={(e) => setBoatId(e.target.value)}>
                {boats.map((x) => <option key={x.id} value={x.id}>{x.name ? `${x.name} (${x.sail_number})` : x.sail_number}</option>)}
                <option value="">A different boat</option>
              </select>
            </label>
          )}
        </div>
        {type === "appeal" && (
          <label style={{ marginTop: 12 }}>
            Grounds for appeal * <span className="hint">What should change, and why? Race results or comparisons help.</span>
            <textarea name="appeal_grounds" required />
          </label>
        )}
      </fieldset>

      <fieldset>
        <legend>Owner</legend>
        <div className="grid">
          <label>Full name *<input name="owner.full_name" defaultValue={owner.full_name ?? ""} required autoComplete="name" /></label>
          <label>Email<input value={email} disabled /></label>
          <label>Phone (cell)<input name="owner.phone" defaultValue={owner.phone ?? ""} autoComplete="tel" /></label>
          <label>Address<input name="owner.address" autoComplete="street-address" /></label>
          <label>City<input name="owner.city" autoComplete="address-level2" /></label>
          <label>State<input name="owner.state" autoComplete="address-level1" defaultValue="TX" /></label>
          <label>Zip<input name="owner.zip" autoComplete="postal-code" inputMode="numeric" /></label>
          <label>Yacht club<input name="owner.club" defaultValue={owner.club ?? ""} /></label>
          <label>US Sailing member #<input name="owner.us_sailing_number" defaultValue={owner.us_sailing_number ?? ""} /></label>
          <label>
            You are the…
            <select name="owner.relation" defaultValue="owner">
              <option value="owner">Owner</option><option value="co-owner">Co-owner</option><option value="charterer">Charterer</option>
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Boat</legend>
        <label style={{ marginBottom: 12 }}>
          Hull *
          <select name="boat.hull_type" required defaultValue="Monohull" onChange={(e) => setMultihull(e.target.value.startsWith("Multihull"))}>
            <option>Monohull</option><option>Multihull (catamaran or trimaran)</option>
          </select>
        </label>
        {multihull && (
          <p className="notice warn" role="alert">
            South Texas PHRF rates monohulls only. Multihulls in Texas are rated by the Texas Offshore Multihull Association
            (TOMA), so please apply to TOMA instead (handbook Article V 7a).
          </p>
        )}
        <div className="grid">
          <label>Sail number *<input name="boat.sail_number" defaultValue={b?.sail_number ?? ""} required /></label>
          <label>Boat name<input name="boat.name" defaultValue={b?.name ?? ""} /></label>
          <label>Builder<input name="boat.make" defaultValue={b?.make ?? ""} placeholder="e.g. J/Boats" /></label>
          <label>Model<input name="boat.model" defaultValue={b?.model ?? ""} placeholder="e.g. J/105" /></label>
          <label>Year<input name="boat.year" inputMode="numeric" pattern="\d{4}" defaultValue={b?.year ?? ""} /></label>
          <label>Hull number<input name="boat.hull_number" defaultValue={b?.hull_number ?? ""} /></label>
          <label>LOA (ft)<input name="boat.loa_ft" inputMode="decimal" defaultValue={b?.loa_ft ?? ""} /></label>
          <label>LWL (ft)<input name="boat.lwl_ft" inputMode="decimal" defaultValue={b?.lwl_ft ?? ""} /></label>
          <label>Beam (ft)<input name="boat.beam_ft" inputMode="decimal" defaultValue={b?.beam_ft ?? ""} /></label>
          <label>Draft (ft)<input name="boat.draft_ft" inputMode="decimal" defaultValue={b?.draft_ft ?? ""} /></label>
          <label>Displacement (lb)<input name="boat.displacement_lb" inputMode="numeric" defaultValue={b?.displacement_lb ?? ""} /></label>
          <label>Location <span className="hint">marina or home port</span><input name="boat.home_port" defaultValue={b?.home_port ?? ""} /></label>
          <label>Hull / deck color<input name="boat.colors" placeholder="e.g. white / tan" /></label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Rig, keel and rudder</legend>
        <div className="grid">
          <label>
            Rig
            <select name="rig.rig" defaultValue={b?.rig ?? ""}>
              <option value="">Choose…</option><option>Masthead</option><option>Fractional</option>
            </select>
          </label>
          <label>
            Sail plan
            <select name="rig.plan" defaultValue=""><option value="">Choose…</option><option>Sloop</option><option>Cutter</option><option>Ketch</option><option>Yawl</option><option>Cat</option></select>
          </label>
          <label>
            Mast height
            <select name="rig.mast" defaultValue=""><option value="">Choose…</option><option>Standard</option><option>Tall</option><option>Modified</option></select>
          </label>
          <label>
            Boom length
            <select name="rig.boom" defaultValue=""><option value="">Choose…</option><option>Standard</option><option>Modified</option></select>
          </label>
          <label>
            Keel
            <select name="rig.keel" defaultValue={b?.keel ?? ""}>
              <option value="">Choose…</option><option>Fin</option><option>Bulb</option><option>Full</option>
              <option>Deep draft</option><option>Shoal draft</option>
            </select>
          </label>
          <label>
            Keel shape
            <select name="rig.keel_shape" defaultValue=""><option value="">Choose…</option><option>Standard</option><option>Modified</option><option>Swing</option><option>Shoal</option></select>
          </label>
          <label>
            Rudder
            <select name="rig.rudder" defaultValue=""><option value="">Choose…</option><option>Standard</option><option>Modified</option></select>
          </label>
          <label>Mast height above water (ft)<input name="rig.mast_height_ft" inputMode="decimal" /></label>
          <label>I (ft) <span className="hint">foretriangle height</span><input name="rig.I" inputMode="decimal" /></label>
          <label>J (ft) <span className="hint">foretriangle base</span><input name="rig.J" inputMode="decimal" /></label>
          <label>P (ft) <span className="hint">main luff</span><input name="rig.P" inputMode="decimal" /></label>
          <label>E (ft) <span className="hint">main foot</span><input name="rig.E" inputMode="decimal" /></label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Sails</legend>
        <p className="small muted" style={{ marginTop: 0 }}>
          Give the largest sails you carry or may carry. The handbook rates each boat once, at its largest rig: there is
          no separate non-spinnaker rating.
        </p>
        <div className="grid">
          <label>Largest headsail (% of J)<input name="sails.largest_headsail_lp" inputMode="numeric" placeholder="e.g. 155" /></label>
          <label>Headsail year<input name="sails.headsail_year" inputMode="numeric" /></label>
          <label>Headsail built by<input name="sails.headsail_maker" /></label>
          <label>
            Roller furling
            <select name="sails.roller_furling" defaultValue=""><option value="">Choose…</option><option>No</option><option>Yes, factory (OEM)</option><option>Yes, added later</option></select>
          </label>
          <label>
            Spinnaker
            <select name="sails.spinnaker" defaultValue="">
              <option value="">Choose…</option><option>None</option><option>Symmetric on a pole</option>
              <option>Asymmetric tacked on centerline</option><option>Asymmetric on a sprit / pole</option><option>Both</option>
            </select>
          </label>
          <label>Largest spinnaker (% of J)<input name="sails.spinnaker_size" inputMode="numeric" placeholder="e.g. 180" /></label>
          <label>Spinnaker year<input name="sails.spinnaker_year" inputMode="numeric" /></label>
          <label>Spinnaker built by<input name="sails.spinnaker_maker" /></label>
          <label>Pole / sprit length (ft)<input name="sails.pole_length_ft" inputMode="decimal" /></label>
          <label>
            Mainsail
            <select name="sails.mainsail" defaultValue=""><option value="">Choose…</option><option>OEM / ODR</option><option>Modified</option></select>
          </label>
          <label>Mainsail year<input name="sails.mainsail_year" inputMode="numeric" /></label>
          <label>Mainsail built by<input name="sails.mainsail_maker" /></label>
        </div>
        <label style={{ marginTop: 12 }}>Other headsails you carry <span className="hint">sizes</span><textarea name="sails.headsails" /></label>
      </fieldset>

      <fieldset>
        <legend>Interior, engine and propeller</legend>
        <div className="grid">
          <label>
            Interior
            <select name="engine.interior" defaultValue=""><option value="">Choose…</option><option>Standard</option><option>Modified</option></select>
          </label>
          <label>
            Propulsion
            <select name="engine.engine" defaultValue=""><option value="">Choose…</option><option>Inboard</option><option>Outboard</option></select>
          </label>
          <label>
            Propeller
            <select name="engine.propeller" defaultValue={b?.propeller ?? ""}>
              <option value="">Choose…</option><option>Fixed</option><option>Folding</option><option>Feathering</option><option>None (outboard)</option>
            </select>
          </label>
          <label>Number of blades<input name="engine.blades" inputMode="numeric" /></label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Modifications</legend>
        <p className="small muted" style={{ marginTop: 0 }}>Any change from the standard boat, above or below the waterline.</p>
        <div className="row" style={{ gap: 16 }}>
          <label className="checkbox"><input type="checkbox" name="rig.mods_above" value="Yes" /> Above the waterline</label>
          <label className="checkbox"><input type="checkbox" name="rig.mods_below" value="Yes" /> Below the waterline</label>
          <label className="checkbox"><input type="checkbox" name="rig.mods_none" value="Yes" /> No modifications</label>
        </div>
        <label style={{ marginTop: 12 }}>
          Explain all non-standard equipment and modifications in detail <span className="hint">keel, rudder, rig, bowsprit, sails, anything else</span>
          <textarea name="rig.modifications" />
        </label>
      </fieldset>

      <fieldset>
        <legend>Other ratings and notes</legend>
        <label>Prior ratings from other PHRF fleets <span className="hint">fleet, rating, year</span><textarea name="prior_ratings" /></label>
        <label>Anything else the committee should know<textarea name="owner_notes" /></label>
      </fieldset>

      <fieldset>
        <legend>Files</legend>
        <p className="small muted" style={{ marginTop: 0 }}>Up to {MAX_FILE_MB} MB each. Only the committee and you can see them.</p>
        <div className="grid">
          {FILE_SLOTS.map((s) => (
            <label key={s.kind}>
              {s.label} <span className="hint">{s.hint}</span>
              <input type="file" name={`file:${s.kind}`} accept={s.accept} multiple />
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Fee and agreement</legend>
        <p className="small muted" style={{ marginTop: 0 }}>The application or renewal fee is set by the committee and is no more than $20.</p>
        <div className="grid">
          <label>
            Fee paid by
            <select name="payment.method" defaultValue="">
              <option value="">Not paid yet</option><option>Check</option><option>Venmo</option><option>Zelle</option><option>Cash</option><option>Other</option>
            </select>
          </label>
          <label>Payment reference <span className="hint">check # or note</span><input name="payment.reference" /></label>
          <label>Type your full name to sign *<input name="attestation.name" required /></label>
        </div>
        <div className="agreement small">
          <p>
            The above information is correct to the best of my knowledge and I agree to abide by all local MORF and PHRF
            Rules/Rulings and those as stated in the U.S. Sailing Handbook. I will accept responsibility for notifying the
            South Texas PHRF Committee in writing of any and all modifications to the above listed boat&apos;s specifications
            including but not limited to: rig, sails, keel, rudder, propeller, or hull within 10 days of making those changes.
          </p>
          <p>
            Further, in consideration for using the services of the South Texas PHRF Committee, the undersigned represents to
            and covenants with the South Texas PHRF Committee (a) that the undersigned has the sole and exclusive control and
            management of the boat described herein, and (b) that the undersigned has sole responsibility for the care and
            safety of such boat and the crew and all other persons in any manner pertaining thereto, and (c) that the
            undersigned shall indemnify and hold harmless the South Texas PHRF Committee, its directors, officers, members, and
            representatives from any loss, damage, demand, liability, or obligation including, without limitation,
            attorney&apos;s fees and court costs, in any manner arising from or pertaining to the above described boat or crew
            of this boat, and (d) that the undersigned shall fully comply with all racing instructions, requirements for
            rating certificates, ratings and any safety requirements and with all applicable local, state, and federal laws,
            and (e) that the boat described or its owner/skipper has in force and effect a policy of liability insurance
            which covers the contemplated activity.
          </p>
        </div>
        <label className="checkbox" style={{ marginTop: 12 }}>
          <input type="checkbox" name="attestation.agreed" value="Yes" required /> I have read and agree to the statement above.
        </label>
      </fieldset>

      {error && <p className="notice error" role="alert">{error}</p>}
      {busy && <p className="notice ok" role="status">{busy}</p>}
      <button className="button" disabled={!!busy || multihull}>{busy ? "Please wait…" : multihull ? "Multihulls are rated by TOMA" : "Submit application"}</button>
    </form>
  );
}
