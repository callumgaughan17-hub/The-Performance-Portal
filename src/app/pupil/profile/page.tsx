export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile, getPupilPhotoUrl } from "@/lib/stage2";
import { getPlanView } from "@/app/actions-stage9";
import { profileDetails } from "@/lib/profile";
import { fmtDay, fmtDayYear } from "@/lib/booking";
import { fmtHcp } from "@/lib/combine";
import { PupilProfileForm } from "@/app/pupil-profile-form";
import PupilPhotoUploadForm from "@/app/pupil/photo-upload-form";
import PushSubscribeToggle from "@/app/push-subscribe-toggle";
import { TargetsGoalsForm, type TargetsGoalsValues } from "@/app/targets-goals-form";
import SettingsSection from "@/app/settings-section";
import DeleteAccountForm from "@/app/delete-account-form";
import { WebOnly } from "@/app/web-only";

/**
 * A Supabase query that never rejects — the safeQuery pattern from
 * /coach/diary (the merged Diary + Bookings page): a failed fetch degrades to empty data instead of
 * crashing the whole page. It also covers the period before
 * supabase/schema-settings.sql has been run, when the profile
 * columns do not exist yet: the profile row simply comes back
 * without those keys and profileDetails() reads them as empty.
 */
function safeQuery<T>(
  p: PromiseLike<{ data: T | null }>,
): Promise<{ data: T | null }> {
  return Promise.resolve(p).catch(() => ({ data: null }));
}

/** Pupil profile — the pupil edits their own details. */
export default async function PupilProfilePage({
  searchParams,
}: {
  searchParams?: { delete_error?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach");
  const pupil = session.profile;
  const details = profileDetails(pupil);

  const supabase = createClient();
  const [coachRes, goalsRes, pushRes] = await Promise.all([
    pupil.coach_id
      ? safeQuery(
          supabase
            .from("profiles")
            .select("full_name, email, launch_monitor, photo_url, location")
            .eq("id", pupil.coach_id)
            .single(),
        )
      : Promise.resolve({ data: null }),
    safeQuery(
      supabase
        .from("targets_goals")
        .select("*")
        .eq("pupil_id", session.userId)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ),
    // Any registered push subscription for this account — the header
    // summary for the Notifications box. Push is per device, so the
    // toggle inside the box stays authoritative for this device.
    safeQuery(
      supabase
        .from("push_subscriptions")
        .select("id")
        .eq("user_id", session.userId)
        .limit(1),
    ),
  ]);
  const coach = coachRes.data as { full_name: string | null; email: string; launch_monitor?: string | null; photo_url?: string | null; location?: string | null } | null;
  const goals = goalsRes.data as TargetsGoalsValues | null;
  const hasPush = ((pushRes.data as { id: number }[] | null) ?? []).length > 0;
  const isPaid = pupil.pupil_tier === "paid";
  // Paid plan cancelled at period end — surfaced here as well as
  // on the dashboard and plan page, not just in the inbox.
  const plan = await getPlanView().catch(() => null);
  const cancelsOn =
    plan?.subscription?.cancel_at_period_end
      ? (plan.subscription.current_period_end ?? null)
      : null;
  // The pupil's own photo: profiles.photo_url holds a private
  // storage path for pupils, so mint a 1-hour signed URL here
  // (null when no photo — the form falls back to initials).
  const pupilPhotoUrl = await getPupilPhotoUrl(pupil.photo_url ?? null);

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Your profile</h1>
          <p className="text-sm text-slate-500">
            What your coach sees about you — keep it up to date.
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {searchParams?.delete_error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {searchParams.delete_error}
        </p>
      ) : null}

      <SettingsSection title="Your details" defaultOpen>
        <PupilProfileForm
          fullName={pupil.full_name ?? ""}
          homeClub={details.home_club ?? ""}
          handedness={details.handedness}
          about={details.about ?? ""}
          yearsPlaying={details.years_playing}
          launchMonitor={pupil.launch_monitor ?? null}
          coachLaunchMonitor={coach?.launch_monitor ?? null}
          bare
        />
      </SettingsSection>

      <SettingsSection
        title="Profile photo"
        summary={pupilPhotoUrl ? "Photo set" : "No photo yet"}
      >
        <PupilPhotoUploadForm
          photoUrl={pupilPhotoUrl}
          name={pupil.full_name ?? pupil.email}
        />
      </SettingsSection>

      <SettingsSection
        title="Handicap"
        summary={`Current handicap: ${goals ? fmtHcp(goals.current_handicap) : "Not set yet"}`}
      >
        <TargetsGoalsForm
          pupilId={session.userId}
          pupilLabel={pupil.full_name ?? "you"}
          goals={goals}
          showPotentialNote={false}
          bare
        />
        <Link href="/pupil/performance#targets-goals" className="text-sm font-semibold text-masters-700 underline">
          Change it in Targets &amp; Goals →
        </Link>
      </SettingsSection>

      <SettingsSection
        title="Your coach & plan"
        summary={`${coach ? (coach.full_name ?? coach.email) : "No coach yet"} · ${isPaid ? "Paid" : "Free"}`}
      >
        <div className="flex items-center gap-3">
          {coach?.photo_url ? (
            <img
              src={coach.photo_url}
              alt=""
              className="h-12 w-12 shrink-0 rounded-full object-cover"
            />
          ) : null}
          <p className="text-sm text-slate-600">
            Coach:{" "}
            <span className="font-semibold text-slate-900">
              {coach ? (coach.full_name ?? coach.email) : "Not joined a coach yet"}
            </span>
            {coach ? (
              <>
                <br />
                <span className="text-slate-500">{coach.email}</span>
                {coach.location?.trim() ? (
                  <>
                    <br />
                    <span className="text-slate-500">{coach.location.trim()}</span>
                  </>
                ) : null}
              </>
            ) : null}
          </p>
        </div>
        <p className="text-sm text-slate-600">
          Plan:{" "}
          <span
            className={`badge shrink-0 whitespace-nowrap ${isPaid ? "badge-paid" : "badge-free"}`}
          >
            {isPaid ? "Paid — £14.99/month" : "Free"}
          </span>
        </p>
        {cancelsOn ? (
          <p className="text-sm font-semibold text-amber-700">
            Paid until {fmtDayYear(cancelsOn)} — cancelled, no further payments.{" "}
            <Link href="/pupil/plan" className="font-semibold text-masters-700 underline">
              See your plan →
            </Link>
          </p>
        ) : null}
        {!coach ? (
          <Link href="/join" className="btn-primary">
            Join my coach
          </Link>
        ) : null}
        {isPaid ? null : (
          <WebOnly>
            <Link href="/pupil/plan" className="text-sm font-semibold text-masters-700 underline">
              See your plan — upgrade to Paid →
            </Link>
          </WebOnly>
        )}
      </SettingsSection>

      <SettingsSection
        title="Notifications"
        summary={`Push notifications ${hasPush ? "on" : "off"}`}
      >
        <p className="text-sm text-slate-600">
          In-app notifications always arrive in your Inbox.
        </p>
        <PushSubscribeToggle />
      </SettingsSection>

      <SettingsSection title="Delete my account" contentClassName="space-y-3 pt-3">
        <DeleteAccountForm role="pupil" isFounder={pupil.is_founder === true} />
      </SettingsSection>
    </div>
  );
}
