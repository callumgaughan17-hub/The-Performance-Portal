export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import {
  saveLessonPrice,
  savePackage,
  togglePackage,
  deletePackage,
  saveAvailability,
  blockSlot,
  unblockSlot,
} from "@/app/actions-stage3";
import { effectivePackages } from "@/lib/pricing";
import {
  savePublicProfile,
  savePublicPage,
  saveNotificationPrefs,
  saveLaunchMonitor,
  removePupil,
} from "@/app/actions-settings";
import { saveRewardSettings } from "@/app/actions-rewards-settings";
import { getCoachBillingView } from "@/app/actions-coach-billing";
import { CancelButton, SubscribeButton } from "@/app/coach/billing-actions";
import { coachPriceLabel } from "@/lib/coach-billing";
import { startStripeOnboarding } from "@/app/actions-stripe-connect";
import { getStripe } from "@/lib/stripe";
import { getCoachStripeStatus } from "@/lib/stripe-connect";
import {
  getCoachRewardSettings,
  rewardDisplayText,
  DEFAULT_REWARD_SETTINGS,
  type CoachRewardSetting,
  type RewardKind,
} from "@/lib/rewards";
import { ActionForm } from "@/app/action-form";
import { SubmitButton } from "@/app/submit-button";
import SettingsSection from "@/app/settings-section";
import DeleteAccountForm from "@/app/delete-account-form";
import PhotoUploadForm from "@/app/coach/settings/photo-upload-form";
import LogoUploadForm from "@/app/coach/settings/logo-upload-form";
import PushSubscribeToggle from "@/app/push-subscribe-toggle";
import EmptyState from "@/app/empty-state";
import InviteCodeForm from "@/app/coach/invite-code-form";
import { publicAppUrl, inviteLink } from "@/lib/appUrl";
import { PRICING } from "@/lib/pricing";
import { LAUNCH_MONITORS, launchMonitorLabel } from "@/lib/launch-monitor";
import {
  SLOT_TIMES,
  bookingDays,
  fmtDay,
  fmtDayYear,
  fmtLessonDuration,
  fmtPence,
  fmtTime,
  isoDay,
  poolCreditsLeft,
  slotOnByDefault,
} from "@/lib/booking";

const WEEKDAYS: { n: number; label: string }[] = [
  { n: 1, label: "Monday" },
  { n: 2, label: "Tuesday" },
  { n: 3, label: "Wednesday" },
  { n: 4, label: "Thursday" },
  { n: 5, label: "Friday" },
  { n: 6, label: "Saturday" },
  { n: 0, label: "Sunday" },
];

/**
 * A Supabase query that never rejects — see the same helper in
 * src/app/coach/diary/page.tsx. One failed fetch would
 * otherwise reject the page's Promise.all and crash the whole
 * page; every section here already renders an empty state when
 * its data is null, so a failed request degrades instead.
 *
 * The profile columns Settings writes (club, location, bio,
 * photo_url, logo_url, email_notify_*, public_page, public_slug)
 * only exist once supabase/schema-settings.sql,
 * supabase/schema-public-coach-pages.sql,
 * supabase/schema-coach-photo.sql,
 * supabase/schema-coach-logo.sql and
 * supabase/schema-coach-location.sql have been run, so
 * the page reads profiles with select("*") and treats a missing
 * column as its default — it renders before the SQL is run.
 */
function safeQuery<T>(
  p: PromiseLike<{ data: T | null }>,
): Promise<{ data: T | null }> {
  return Promise.resolve(p).catch(() => ({ data: null }));
}

type CoachProfileExtras = {
  club?: string | null;
  /** Where the coach is based (schema-coach-location.sql).
   * Undefined until that SQL has been run; read as empty then. */
  location?: string | null;
  bio?: string | null;
  /** Profile photo URL (schema-coach-photo.sql). Undefined until
   * that SQL has been run; read as "no photo" then. */
  photo_url?: string | null;
  /** Brand logo URL (schema-coach-logo.sql). Undefined until
   * that SQL has been run; read as "no logo" then. */
  logo_url?: string | null;
  email_notify_bookings?: boolean | null;
  email_notify_payments?: boolean | null;
  email_notify_reminders?: boolean | null;
  email_notify_activity?: boolean | null;
  /** Public coach page (schema-public-coach-pages.sql). Undefined
   * until that SQL has been run; read as "off" then. */
  public_page?: boolean | null;
  public_slug?: string | null;
};

/** The four reward triggers, in the order they appear in Settings
 * and on the pupil Rewards page. The label placeholder is the
 * example wording shown in each trigger's label input. */
const REWARD_TRIGGERS: { key: RewardKind; title: string; labelPlaceholder: string }[] = [
  { key: "goal", title: "Goal reached", labelPlaceholder: "e.g. 20% off your next package" },
  { key: "coffee", title: "Weekly drills", labelPlaceholder: "e.g. Free coffee" },
  { key: "referral", title: "Refer a player", labelPlaceholder: "e.g. 10% off your next package" },
  { key: "leaderboard", title: "Most Improved winner", labelPlaceholder: "e.g. 10% off your next package" },
];

/** Coach settings — diary hours, blocks, prices, rewards, pupils, invite code, notifications, public profile. */
export default async function CoachSettingsPage({
  searchParams,
}: {
  searchParams?: { subscribe?: string; delete_error?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil");
  const coachId = session.userId;
  const profile = session.profile as typeof session.profile & CoachProfileExtras;

  const days = bookingDays();
  const todayIso = isoDay(new Date());

  const supabase = createClient();
  const [pupilsRes, availRes, blockedRes, pricingRes, packagesRes, creditsRes] =
    await Promise.all([
      safeQuery(supabase.from("profiles").select("*").eq("coach_id", coachId).eq("role", "pupil").order("created_at", { ascending: true })),
      safeQuery(supabase.from("coach_availability").select("weekday, slot_time, is_on").eq("coach_id", coachId)),
      safeQuery(supabase.from("blocked_slots").select("*").eq("coach_id", coachId).gte("lesson_date", todayIso).order("lesson_date", { ascending: true })),
      safeQuery(supabase.from("coach_pricing").select("single_lesson_price_pence").eq("coach_id", coachId).single()),
      safeQuery(supabase.from("lesson_packages").select("*").or(`coach_id.is.null,coach_id.eq.${coachId}`).order("price_pence", { ascending: true })),
      safeQuery(supabase.from("package_credits").select("*").eq("coach_id", coachId)),
    ]);
  const pupils = (pupilsRes.data ?? []) as {
    id: string;
    full_name: string | null;
    email: string;
    pupil_tier: "free" | "paid";
  }[];
  const availRows = (availRes.data ?? []) as { weekday: number; slot_time: string; is_on: boolean }[];
  const blockedSlots = (blockedRes.data ?? []) as {
    id: number;
    lesson_date: string;
    start_time: string;
    reason: string;
  }[];
  const singlePrice =
    (pricingRes.data as { single_lesson_price_pence: number } | null)
      ?.single_lesson_price_pence ?? 4500;
  const allPackages = (packagesRes.data ?? []) as {
    id: number;
    coach_id: string | null;
    name: string;
    price_pence: number;
    lessons_count: number;
    duration_days: number;
    duration_mins: number | null;
    blurb: string;
    includes: string;
    active: boolean;
  }[];
  // One row per name — the coach's own row wins over a shared default
  // of the same name (see effectivePackages). Shared names are kept
  // so the list can say when an own row replaces a shared default.
  const sharedNames = new Set(
    allPackages.filter((p) => p.coach_id === null).map((p) => p.name),
  );
  const packages = effectivePackages(allPackages);
  const credits = (creditsRes.data ?? []) as {
    id: number;
    pupil_id: string;
    lessons_total: number;
    lessons_used: number;
    duration_mins: number | null;
    expires_at: string | null;
  }[];

  // Per-coach rewards — getCoachRewardSettings falls back to the
  // hardcoded defaults when the coach_reward_settings table does
  // not exist yet (SQL not run) or a trigger has no saved row, so
  // this is safe before the SQL is run. Belt-and-braces catch:
  // a reader failure must never crash the whole Settings page.
  let rewardSettings: Record<RewardKind, CoachRewardSetting>;
  try {
    rewardSettings = await getCoachRewardSettings(supabase, coachId);
  } catch {
    rewardSettings = {
      goal: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.goal },
      coffee: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.coffee },
      referral: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.referral },
      leaderboard: { coach_id: coachId, ...DEFAULT_REWARD_SETTINGS.leaderboard },
    };
  }

  const availByKey = new Map(
    availRows.map((a) => [`${a.weekday}:${a.slot_time}`, a.is_on]),
  );

  // Stripe Connect — read live from Stripe at render so the status
  // is the truth, not a stale flag. A failed lookup degrades to
  // "couldn't check" instead of crashing the page; no account id
  // at all (SQL not run yet, or never connected) reads as
  // "not connected".
  const stripe = getStripe();
  const stripeStatus = stripe
    ? await getCoachStripeStatus(stripe, profile.stripe_account_id ?? null)
    : {
        state: "uncheckable" as const,
        accountId: profile.stripe_account_id ?? null,
        chargesEnabled: false,
        payoutsEnabled: false,
      };
  /** Usable credits per pool for one pupil — 30- and 60-minute
   *  credits are separate pools. */
  const usableCreditsFor = (pupilId: string) => {
    const rows = credits.filter((c) => c.pupil_id === pupilId);
    return {
      left30: poolCreditsLeft(rows, 30),
      left60: poolCreditsLeft(rows, 60),
    };
  };

  // Coach billing — trial / grace / paying / frozen, read fresh.
  // Error-tolerant like the rewards read above: a missing
  // coach_subscriptions table (SQL not run yet) reads as "no
  // billing yet" instead of crashing the page.
  let billing: Awaited<ReturnType<typeof getCoachBillingView>> = null;
  try {
    billing = await getCoachBillingView();
  } catch {
    billing = null;
  }
  const billingState = billing?.access.state ?? "none";
  const billingAccess = billing?.access ?? null;
  const billingSub = billing?.subscription ?? null;
  const billingCancelsOn =
    billingSub?.cancel_at_period_end ? (billingSub.current_period_end ?? null) : null;
  const coachPrice = coachPriceLabel();
  const paidPrice = `£${(PRICING.pupil.paid.priceMonthlyPence / 100).toFixed(2)}`;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Settings</h1>
          <p className="text-sm text-slate-500">
            Diary hours, prices, rewards, pupils, invite code,
            notifications, billing and your public profile — all in
            one place.
          </p>
        </div>
        <Link href="/coach" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {searchParams?.subscribe === "success" ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Payment confirmed — welcome to the coach plan. If this page
          still shows your trial, give it a moment and refresh:
          Stripe confirms the subscription in the background.
        </p>
      ) : null}
      {searchParams?.subscribe === "cancelled" ? (
        <p className="rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-700">
          Checkout cancelled — nothing was charged, and your plan is
          unchanged.
        </p>
      ) : null}
      {searchParams?.delete_error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {searchParams.delete_error}
        </p>
      ) : null}

      {/* Tracking system — scopes the Test Area and leaderboards
        to one monitor, so scores from different systems never mix.
        Pupils keep their own system; changing yours does not
        rewrite theirs. */}
      <SettingsSection title="Tracking system" contentClassName="space-y-3 pt-3">
        <p className="text-sm text-slate-600">
          Which launch monitor do you coach with? Your Test Area and
          leaderboards show the tests for this system. Currently:{" "}
          <span className="font-semibold text-slate-900">
            {launchMonitorLabel(profile.launch_monitor)}
          </span>
        </p>
        <ActionForm action={saveLaunchMonitor} className="space-y-2" savedMessage="Tracking system saved.">
          <label className="label" htmlFor="settings-launch-monitor">Tracking system</label>
          <select
            id="settings-launch-monitor"
            name="launch_monitor"
            className="input"
            defaultValue={profile.launch_monitor ?? "trackman"}
          >
            {LAUNCH_MONITORS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} — {m.blurb}
              </option>
            ))}
          </select>
          <SubmitButton className="btn-primary w-auto px-5" pendingLabel="Saving…">
            Save tracking system
          </SubmitButton>
        </ActionForm>
      </SettingsSection>

      {/* (a) Diary hours — 24 half-hour slots, 08:00–19:30 starts. */}
      <SettingsSection id="diary-hours" title="Diary hours" contentClassName="space-y-4 pt-4">
        <p className="text-sm text-slate-600">
          Tick the slots you offer each day. Lessons start every half
          hour from 8:00am — the last lesson starts at 7:30pm and
          finishes at 8:00pm. A lesson can be 30 or 60 minutes: a
          60-minute lesson uses one 60-minute credit, a 30-minute
          lesson one 30-minute credit, each from its own package.
          Only 9:00am, 12:00pm, 3:00pm and 6:00pm are on by default;
          every other slot, including all half-hour starts, starts
          off until you switch it on here.
        </p>
        {WEEKDAYS.map((wd) => (
          <ActionForm key={wd.n} action={saveAvailability} className="rounded-xl border border-slate-200 p-3" savedMessage="Availability saved.">
            <input type="hidden" name="weekday" value={wd.n} />
            <p className="mb-2 text-sm font-semibold text-slate-900">{wd.label}</p>
            <div className="flex flex-wrap gap-2">
              {SLOT_TIMES.map((t) => {
                const availRow = availByKey.get(`${wd.n}:${t}`);
                const on = availRow === undefined ? slotOnByDefault(t) : availRow;
                return (
                  <label
                    key={t}
                    className="flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    <input type="checkbox" name={`slot_${t}`} defaultChecked={on} />
                    {fmtTime(t)}
                  </label>
                );
              })}
            </div>
            <SubmitButton
              className="mt-3 rounded-full bg-masters-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-masters-700"
              pendingLabel={`Saving ${wd.label}…`}
            >
              Save {wd.label}
            </SubmitButton>
          </ActionForm>
        ))}
      </SettingsSection>

      {/* (b) Block custom slots. */}
      <SettingsSection title="Block custom slots" contentClassName="space-y-4 pt-4">
        <p className="text-sm text-slate-600">
          Away at a tournament, on holiday, or just need a day off?
          Block a one-off slot — it can&apos;t be booked even if the
          hour above is on.
        </p>
        <ActionForm action={blockSlot} className="space-y-2 rounded-xl border border-slate-200 p-3" savedMessage="Slot blocked.">
          <div className="grid grid-cols-2 gap-2">
            <select name="lesson_date" className="input" required>
              {days.map((d) => (
                <option key={d.iso} value={d.iso}>{d.label}</option>
              ))}
            </select>
            <select name="start_time" className="input" required>
              {SLOT_TIMES.map((t) => (
                <option key={t} value={t}>{fmtTime(t)}</option>
              ))}
            </select>
          </div>
          <input name="reason" className="input" placeholder="Reason (optional) — e.g. Away at a tournament" />
          <SubmitButton className="btn-secondary" pendingLabel="Blocking…">
            Block this slot
          </SubmitButton>
        </ActionForm>
        {blockedSlots.length > 0 ? (
          <ul className="space-y-1">
            {blockedSlots.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {fmtDay(b.lesson_date)} at {fmtTime(b.start_time)}
                  {b.reason ? ` — ${b.reason}` : ""}
                </span>
                <ActionForm action={unblockSlot}>
                  <input type="hidden" name="lesson_date" value={b.lesson_date} />
                  <input type="hidden" name="start_time" value={b.start_time} />
                  <SubmitButton
                    className="text-xs font-semibold text-masters-700 underline"
                    pendingLabel="Unblocking…"
                  >
                    Unblock
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No slots blocked at the moment.</p>
        )}
      </SettingsSection>

      {/* (c) Prices & packages. */}
      <SettingsSection id="prices-packages" title="Prices & packages" contentClassName="space-y-4 pt-4">
        <ActionForm action={saveLessonPrice} className="space-y-2" savedMessage="Price saved.">
          <label className="label" htmlFor="settings-single-price">Single lesson price — in pence (4500 = £45)</label>
          <div className="flex gap-2">
            <input
              id="settings-single-price"
              name="price_pence"
              type="number"
              min={0}
              step={100}
              defaultValue={singlePrice}
              className="input"
              required
            />
            <SubmitButton className="btn-primary w-auto shrink-0 px-5" pendingLabel="Saving…">
              Save
            </SubmitButton>
          </div>
          <p className="text-xs text-slate-500">
            Stored in pence (e.g. 4500 = £45). This is the price shown for
            the Single Lesson package.
          </p>
        </ActionForm>

        <div>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Packages pupils can buy</h3>
          {!packages.length ? (
            <p className="text-sm text-slate-500">
              No packages — run supabase/schema-stage3.sql, which seeds the
              4 defaults (Single Lesson £45, 30-min Single Lesson £30,
              5-Lesson Block £199, Monthly Coaching £99).
            </p>
          ) : (
            <ul className="space-y-2">
              {packages.map((p) => (
                <li key={p.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {p.name} — {fmtPence(p.price_pence)}
                        {p.coach_id === null ? (
                          <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Shared default</span>
                        ) : sharedNames.has(p.name) ? (
                          <span className="ml-2 rounded-full bg-masters-50 px-2 py-0.5 text-xs text-masters-700">Yours — replaces shared default</span>
                        ) : (
                          <span className="ml-2 rounded-full bg-masters-50 px-2 py-0.5 text-xs text-masters-700">Yours</span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        {`${p.lessons_count} × ${fmtLessonDuration(p.duration_mins ?? 60)} lesson credit${p.lessons_count > 1 ? "s" : ""} · credits last ${p.duration_days} days`}
                        {!p.active ? " · Hidden from pupils" : ""}
                      </p>
                      {p.blurb ? <p className="mt-1 text-sm text-slate-600">{p.blurb}</p> : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <ActionForm action={togglePackage}>
                        <input type="hidden" name="package_id" value={p.id} />
                        <input type="hidden" name="active" value={p.active ? "" : "on"} />
                        <SubmitButton
                          className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700"
                          pendingLabel={p.active ? "Hiding…" : "Showing…"}
                        >
                          {p.active ? "Hide" : "Show"}
                        </SubmitButton>
                      </ActionForm>
                      {p.coach_id !== null ? (
                        <ActionForm action={deletePackage} savedMessage="Package removed.">
                          <input type="hidden" name="package_id" value={p.id} />
                          <SubmitButton
                            className="rounded-full border border-red-200 px-3 py-1 text-xs font-semibold text-red-700"
                            pendingLabel="Removing…"
                          >
                            Remove
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                    </div>
                  </div>
                  <ActionForm action={savePackage} className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3" savedMessage="Package saved.">
                    <input type="hidden" name="package_id" value={p.id} />
                    <p className="text-xs font-semibold text-slate-700">Edit this package</p>
                    {p.coach_id === null ? (
                      <p className="text-xs text-slate-500">
                        Saving creates your own version of this package — the
                        shared default stays as it is for other coaches.
                      </p>
                    ) : sharedNames.has(p.name) ? (
                      <p className="text-xs text-slate-500">
                        This is your version of the shared {p.name} package.
                        Removing it brings the shared default back.
                      </p>
                    ) : null}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="label" htmlFor={`pkg-name-${p.id}`}>Name</label>
                          <input id={`pkg-name-${p.id}`} name="name" className="input" required defaultValue={p.name} />
                        </div>
                        <div>
                          <label className="label" htmlFor={`pkg-price-${p.id}`}>Price (pence)</label>
                          <input id={`pkg-price-${p.id}`} name="price_pence" type="number" min={0} step={100} className="input" required defaultValue={p.price_pence} />
                        </div>
                        <div>
                          <label className="label" htmlFor={`pkg-lessons-${p.id}`}>Lessons</label>
                          <input id={`pkg-lessons-${p.id}`} name="lessons_count" type="number" min={1} max={52} className="input" required defaultValue={p.lessons_count} />
                        </div>
                        <div>
                          <label className="label" htmlFor={`pkg-days-${p.id}`}>Lasts (days)</label>
                          <input id={`pkg-days-${p.id}`} name="duration_days" type="number" min={1} max={365} className="input" required defaultValue={p.duration_days} />
                        </div>
                        <div>
                          <label className="label" htmlFor={`pkg-duration-${p.id}`}>Lesson length</label>
                          <select id={`pkg-duration-${p.id}`} name="duration_mins" className="input" defaultValue={p.duration_mins ?? 60}>
                            <option value={60}>60 minutes</option>
                            <option value={30}>30 minutes</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="label" htmlFor={`pkg-blurb-${p.id}`}>Short description</label>
                        <input id={`pkg-blurb-${p.id}`} name="blurb" className="input" defaultValue={p.blurb} />
                      </div>
                      <div>
                        <label className="label" htmlFor={`pkg-includes-${p.id}`}>What&apos;s included</label>
                        <input id={`pkg-includes-${p.id}`} name="includes" className="input" defaultValue={p.includes} />
                      </div>
                      <SubmitButton className="btn-primary" pendingLabel="Saving package…">
                        Save package
                      </SubmitButton>
                    </ActionForm>
                </li>
              ))}
            </ul>
          )}
        </div>

        <ActionForm action={savePackage} className="space-y-3 rounded-xl border border-slate-200 p-3" savedMessage="Package added.">
          <h3 className="text-sm font-semibold text-slate-900">Add your own package</h3>
          <div>
            <label className="label" htmlFor="settings-pkg-name">Name</label>
            <input id="settings-pkg-name" name="name" className="input" required placeholder="e.g. Summer Block" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="label" htmlFor="settings-pkg-price">Price (pence)</label>
              <input id="settings-pkg-price" name="price_pence" type="number" min={0} step={100} className="input" required placeholder="e.g. 19900" />
            </div>
            <div>
              <label className="label" htmlFor="settings-pkg-lessons">Lessons</label>
              <input id="settings-pkg-lessons" name="lessons_count" type="number" min={1} max={52} className="input" required placeholder="e.g. 5" />
            </div>
            <div>
              <label className="label" htmlFor="settings-pkg-days">Lasts (days)</label>
              {/* No defaultValue: a new package must start blank, not
                pre-filled with the last package's 90 days. */}
              <input id="settings-pkg-days" name="duration_days" type="number" min={1} max={365} className="input" required placeholder="e.g. 90" />
            </div>
            <div>
              <label className="label" htmlFor="settings-pkg-duration">Lesson length</label>
              <select id="settings-pkg-duration" name="duration_mins" className="input" defaultValue={60}>
                <option value={60}>60 minutes</option>
                <option value={30}>30 minutes</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="settings-pkg-blurb">Short description</label>
            <input id="settings-pkg-blurb" name="blurb" className="input" placeholder="e.g. Five lessons to sharpen up for summer" />
          </div>
          <SubmitButton className="btn-primary" pendingLabel="Adding package…">
            Add package
          </SubmitButton>
        </ActionForm>
      </SettingsSection>

      {/* (c1) Card payments — Stripe Connect. Lesson/package money
        goes to the coach's own Stripe account, never the platform. */}
      <SettingsSection title="Card payments" contentClassName="space-y-3 pt-3">
        <p className="text-sm text-slate-600">
          When a pupil buys a lesson package by card, the money goes
          straight to your own Stripe account and pays out to your
          bank. The Performance Portal takes nothing from lessons —
          Stripe takes its normal card fee out of each payment. The
          £14.99/month pupil Paid plan is separate and goes to the
          platform.
        </p>
        {stripeStatus.state === "ready" ? (
          <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
            ✓ Connected and ready — pupils can pay you by card.
          </p>
        ) : stripeStatus.state === "incomplete" ? (
          <>
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
              Setup started but not finished — pupils can&apos;t pay by
              card until Stripe setup is complete.
            </p>
            <ActionForm action={startStripeOnboarding} savedMessage="Opening Stripe setup…">
              <SubmitButton className="btn-primary w-auto px-5" pendingLabel="Opening Stripe…">
                Finish Stripe setup
              </SubmitButton>
            </ActionForm>
          </>
        ) : stripeStatus.state === "uncheckable" ? (
          <>
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
              Your Stripe status couldn&apos;t be checked right now —
              try reloading the page. Pupils can still pay by cash or
              bank transfer (recorded as a manual payment).
            </p>
            {stripeStatus.accountId ? (
              <ActionForm action={startStripeOnboarding} savedMessage="Opening Stripe setup…">
                <SubmitButton className="btn-primary w-auto px-5" pendingLabel="Opening Stripe…">
                  Check Stripe setup
                </SubmitButton>
              </ActionForm>
            ) : null}
          </>
        ) : (
          <>
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
              Not connected — pupils can&apos;t pay by card yet. Connect
              your Stripe account (a few minutes — Stripe asks for
              your bank details and an ID check, and handles all of
              that itself).
            </p>
            <ActionForm action={startStripeOnboarding} savedMessage="Opening Stripe setup…">
              <SubmitButton className="btn-primary w-auto px-5" pendingLabel="Opening Stripe…">
                Connect Stripe
              </SubmitButton>
            </ActionForm>
          </>
        )}
        <p className="text-xs text-slate-500">
          Stripe setup runs on Stripe&apos;s own pages — your bank
          details are never seen or stored by The Performance Portal.
          Until you connect, pupils can only pay by cash or bank
          transfer (you record those as manual payments in Bookings).
        </p>
      </SettingsSection>

      {/* (c1b) Billing — your own coach subscription (£39.99/month
        flat, no tiers). Lesson/package money goes to you via
        Stripe Connect (Card payments above); this subscription
        goes to The Performance Portal, like the pupil Paid plan. */}
      <SettingsSection
        title="Billing"
        summary={
          <span className="badge">
            {billingState === "founder"
              ? "Founder · free forever"
              : billingState === "trial"
                ? "Free trial"
                : billingState === "grace"
                  ? "Grace"
                  : billingState === "frozen"
                    ? "Read-only"
                    : billingState === "active"
                      ? "Active"
                      : "Not started"}
          </span>
        }
        contentClassName="space-y-3 pt-3"
      >
        {billingState === "founder" ? (
          <p className="text-sm text-slate-600">
            You&apos;re a founder — free forever. There is no
            subscription, no trial and nothing to pay.
          </p>
        ) : billingState === "none" ? (
          <>
            <p className="text-sm text-slate-600">
              Your 2-week free trial of the coach plan starts the
              first time you open your dashboard — no card taken. Or
              subscribe now and skip the trial.
            </p>
            <SubscribeButton label={`Subscribe — ${coachPrice}`} />
          </>
        ) : billingState === "trial" ? (
          <>
            <p className="text-sm text-slate-600">
              <strong>Free trial</strong> — your first 14 days of the
              coach plan, free. It ends{" "}
              <strong>
                {billingAccess?.endsAt ? fmtDayYear(billingAccess.endsAt) : ""}
              </strong>{" "}
              {billingAccess?.daysLeft === 1
                ? "(tomorrow)"
                : (billingAccess?.daysLeft ?? 0) > 0
                  ? `(${billingAccess?.daysLeft} days left)`
                  : ""}
              . No card was taken. Subscribe now to keep coaching
              after your trial, or you get 7 days of grace and then
              your account turns read-only.
            </p>
            <SubscribeButton label={`Keep coaching after your trial — ${coachPrice}`} />
          </>
        ) : billingState === "grace" ? (
          <>
            <p className="text-sm text-slate-600">
              <strong>Grace period</strong> — your trial ended, so you
              have 7 days of grace with full access. It ends{" "}
              <strong>
                {billingAccess?.endsAt ? fmtDayYear(billingAccess.endsAt) : ""}
              </strong>{" "}
              {billingAccess?.daysLeft === 1
                ? "(tomorrow)"
                : (billingAccess?.daysLeft ?? 0) > 0
                  ? `(${billingAccess?.daysLeft} days left)`
                  : ""}
              . Subscribe before then, or your account turns
              read-only — you&apos;ll still see everything, but
              you won&apos;t be able to book lessons, set drills or
              message pupils until you subscribe.
            </p>
            <SubscribeButton label={`Subscribe — ${coachPrice}`} />
          </>
        ) : billingState === "frozen" ? (
          <>
            <p className="text-sm text-slate-600">
              <strong>Read-only</strong> — your trial and grace period
              have ended. You can still see your pupils, lessons and
              history, but you can&apos;t book lessons, set drills,
              send feedback or messages, or take on new pupils.
              Nothing has been deleted — subscribe and everything
              comes straight back.
            </p>
            <SubscribeButton label={`Subscribe — ${coachPrice}`} />
          </>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              <strong>
                {billingSub?.status === "active" ? "Active" : (billingSub?.status ?? "Active")}
              </strong>{" "}
              — {coachPrice}, paid by you through Stripe (test mode
              — no real money moves).
              {billingCancelsOn ? (
                <>
                  {" "}
                  Cancels on{" "}
                  <strong>{fmtDayYear(billingCancelsOn)}</strong> — you
                  keep full access until then, then 7 days of grace.
                </>
              ) : billingSub?.current_period_end ? (
                <>
                  {" "}
                  Next payment{" "}
                  <strong>{fmtDayYear(billingSub.current_period_end)}</strong>.
                </>
              ) : null}
            </p>
            {billingSub?.stripe_subscription_id ? (
              <CancelButton cancelsOn={billingCancelsOn} />
            ) : null}
            <p className="text-xs text-slate-500">
              Cancelling stops the next payment. You stay full access
              until the end of the month already paid for, then 7
              days of grace before your account turns read-only.
            </p>
          </>
        )}
        <p className="text-xs text-slate-500">
          Stripe Checkout in test mode — pay with test card 4242 4242
          4242 4242 (any future date, any CVC). No real money moves.
          One price for every coach: {coachPrice}, no tiers.
        </p>
      </SettingsSection>

      {/* (c2) Rewards — what pupils earn, per trigger. One form for
        all four triggers; the preview line under each block is
        server-rendered from the saved settings, so it updates
        after saving. The percent / fixed-£ fields sit side by
        side with a note saying which type each applies to — there
        is no client-side show/hide, so every field is always
        editable in a single save. */}
      <SettingsSection title="Rewards" contentClassName="space-y-4 pt-4">
        <p className="text-sm text-slate-600">
          Choose what your pupils earn for reaching their goal,
          finishing the week&apos;s drills, referring a player and
          topping the Most Improved board — or switch a reward off.
          Pupils see this wording on their Rewards page.
        </p>
        <ActionForm action={saveRewardSettings} className="space-y-4" savedMessage="Reward settings saved.">
          {REWARD_TRIGGERS.map((t) => {
            const s = rewardSettings[t.key];
            return (
              <div key={t.key} className="space-y-2 rounded-xl border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{t.title}</p>
                  <label className="flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      name={`${t.key}_enabled`}
                      defaultChecked={s.enabled}
                    />
                    On
                  </label>
                </div>
                <div>
                  <label className="label" htmlFor={`reward-${t.key}-type`}>Reward type</label>
                  <select
                    id={`reward-${t.key}-type`}
                    name={`${t.key}_type`}
                    className="input"
                    defaultValue={s.reward_type}
                  >
                    <option value="percent_off">Percentage off next package</option>
                    <option value="fixed_off">Fixed £ off next package</option>
                    <option value="coffee">Free coffee</option>
                    <option value="custom">Custom reward</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="label" htmlFor={`reward-${t.key}-percent`}>
                      Percentage off — when type is Percentage off
                    </label>
                    <input
                      id={`reward-${t.key}-percent`}
                      name={`${t.key}_percent`}
                      type="number"
                      min={1}
                      max={100}
                      className="input"
                      defaultValue={s.percent_off ?? DEFAULT_REWARD_SETTINGS[t.key].percent_off ?? 10}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor={`reward-${t.key}-amount`}>
                      Fixed amount (£) — when type is Fixed £ off
                    </label>
                    <input
                      id={`reward-${t.key}-amount`}
                      name={`${t.key}_amount`}
                      type="number"
                      min={0.01}
                      step={0.01}
                      className="input"
                      placeholder="e.g. 10"
                      defaultValue={s.amount_off_pence != null ? s.amount_off_pence / 100 : undefined}
                    />
                  </div>
                </div>
                <div>
                  <label className="label" htmlFor={`reward-${t.key}-label`}>
                    Label — wording pupils see
                  </label>
                  <input
                    id={`reward-${t.key}-label`}
                    name={`${t.key}_label`}
                    className="input"
                    maxLength={120}
                    defaultValue={s.label ?? ""}
                    placeholder={t.labelPlaceholder}
                  />
                  <p className="text-xs text-slate-500">
                    For a custom reward the label is required — e.g.
                    &ldquo;Free sleeve of Pro V1s&rdquo; — and is the exact
                    wording pupils see. For other types a label overrides
                    the default wording; leave it blank to use the default.
                  </p>
                </div>
                <div>
                  <label className="label" htmlFor={`reward-${t.key}-expiry`}>
                    Valid for (days)
                  </label>
                  <input
                    id={`reward-${t.key}-expiry`}
                    name={`${t.key}_expiry`}
                    type="number"
                    min={1}
                    max={365}
                    className="input"
                    required
                    defaultValue={s.expiry_days}
                  />
                </div>
                <p className="text-sm text-slate-600">
                  Pupils will earn: {rewardDisplayText(s)} · valid{" "}
                  {s.expiry_days} days · {s.enabled ? "On" : "Off"}
                </p>
              </div>
            );
          })}
          <SubmitButton className="btn-primary" pendingLabel="Saving rewards…">
            Save rewards
          </SubmitButton>
        </ActionForm>
      </SettingsSection>

      {/* (d) Pupils. */}
      <SettingsSection title={`Your pupils (${pupils.length})`} contentClassName="space-y-3 pt-3">
        {!pupils.length ? (
          <EmptyState
            title="No pupils yet"
            ctaHref="/coach#invite"
            ctaLabel="Share your invite code"
          >
            Share your invite code below — they&apos;ll appear here once they join.
          </EmptyState>
        ) : (
          <ul className="space-y-2">
            {pupils.map((p) => {
              const { left30, left60 } = usableCreditsFor(p.id);
              return (
                <li key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">{p.full_name ?? p.email}</p>
                    <p className="text-xs text-slate-500">
                      {p.pupil_tier === "paid" ? "Paid" : "Free"} ·{" "}
                      {left30 === 0 && left60 === 0
                        ? "no usable lesson credits"
                        : `${left60} × 60-min, ${left30} × 30-min usable credits`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <Link href={`/coach/pupil/${p.id}`} className="text-sm font-semibold text-masters-700 underline">
                      View profile
                    </Link>
                    <ActionForm action={removePupil}>
                      <input type="hidden" name="pupil_id" value={p.id} />
                      <SubmitButton
                        className="text-sm font-semibold text-red-700 underline"
                        pendingLabel="Removing…"
                      >
                        Remove
                      </SubmitButton>
                    </ActionForm>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-slate-500">
          Removing a pupil unlinks them from you — they keep their
          account and all of their history (swings, bookings,
          payments, practice, Combine), and can join another coach
          with a new invite code.
        </p>
      </SettingsSection>

      {/* (e) Invite code. */}
      <SettingsSection title="Invite code" contentClassName="space-y-3 pt-3">
        <p className="text-sm text-slate-600">
          Share this code with a pupil. They sign up, enter the code,
          and join your group — they only ever see you as their coach.
        </p>
        {profile.invite_code ? (
          <p className="rounded-xl bg-masters-50 px-4 py-3 text-center text-lg font-bold tracking-widest text-masters-700">
            {profile.invite_code}
          </p>
        ) : (
          <InviteCodeForm appUrl={publicAppUrl()} />
        )}
        <p className="break-all text-xs text-slate-500">
          Invite link:{" "}
          {profile.invite_code
            ? inviteLink(profile.invite_code)
            : "Create your invite code to see the link."}
        </p>
      </SettingsSection>

      {/* (f) Notifications. */}
      <SettingsSection title="Notifications" contentClassName="space-y-3 pt-3">
        <p className="text-sm text-slate-600">
          In-app notifications always arrive in your Inbox. The
          switches below control whether you also get the email copy —
          push notifications are separate, and you can turn them on
          below.
        </p>
        <ActionForm action={saveNotificationPrefs} className="space-y-2" savedMessage="Notification settings saved.">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              name="email_notify_bookings"
              defaultChecked={profile.email_notify_bookings ?? true}
            />
            Email me about bookings (new bookings and cancellations)
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              name="email_notify_payments"
              defaultChecked={profile.email_notify_payments ?? true}
            />
            Email me about payments (receipts and low-credit warnings)
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              name="email_notify_reminders"
              defaultChecked={profile.email_notify_reminders ?? true}
            />
            Email me lesson reminders (lessons tomorrow)
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              name="email_notify_activity"
              defaultChecked={profile.email_notify_activity ?? true}
            />
            Email me about pupil activity (rounds, practice sessions, swings and Combine tests)
          </label>
          <SubmitButton className="btn-primary" pendingLabel="Saving…">
            Save notification settings
          </SubmitButton>
        </ActionForm>
        <div className="border-t border-slate-200 pt-3">
          <p className="mb-2 text-sm font-semibold text-slate-700">
            Push notifications
          </p>
          <PushSubscribeToggle />
          <p className="mt-1 text-xs text-slate-500">
            Push takes effect as soon as you tick the box — you do not
            need to press Save notification settings.
          </p>
        </div>
      </SettingsSection>

      {/* (g) Public profile. */}
      <SettingsSection title="Public profile" contentClassName="space-y-3 pt-3">
        <p className="text-sm text-slate-600">
          This is what your pupils see about you.
        </p>
        <PhotoUploadForm
          photoUrl={profile.photo_url ?? null}
          name={profile.full_name ?? ""}
        />
        <LogoUploadForm
          logoUrl={profile.logo_url ?? null}
          name={profile.full_name ?? ""}
        />
        <ActionForm action={savePublicProfile} className="space-y-3" savedMessage="Profile saved.">
          <div>
            <label className="label" htmlFor="settings-full-name">Display name</label>
            <input
              id="settings-full-name"
              name="full_name"
              className="input"
              required
              defaultValue={profile.full_name ?? ""}
            />
          </div>
          <div>
            <label className="label" htmlFor="settings-club">Club</label>
            <input
              id="settings-club"
              name="club"
              className="input"
              placeholder="e.g. Normanton Golf Club"
              defaultValue={profile.club ?? ""}
            />
          </div>
          <div>
            <label className="label" htmlFor="settings-location">Location</label>
            <input
              id="settings-location"
              name="location"
              className="input"
              maxLength={100}
              placeholder="e.g. Rotherham, South Yorkshire"
              defaultValue={profile.location ?? ""}
            />
          </div>
          <div>
            <label className="label" htmlFor="settings-bio">Short bio (max 500 characters)</label>
            <textarea
              id="settings-bio"
              name="bio"
              className="input"
              rows={3}
              maxLength={500}
              placeholder="e.g. PGA coach, 10 years coaching juniors and club golfers."
              defaultValue={profile.bio ?? ""}
            />
          </div>
          <SubmitButton className="btn-gold" pendingLabel="Saving…">
            Save profile
          </SubmitButton>
        </ActionForm>
      </SettingsSection>

      {/* (g2) Public coach page — anyone on the internet can see it. */}
      <SettingsSection title="Public coach page" contentClassName="space-y-3 pt-3">
        <p className="text-sm text-slate-600">
          Your public page at /coaches — anyone can see it without
          signing in. It shows your name, club, location, bio and lesson
          packages, with a button to join you as a pupil. It never
          shows your email, your pupils, or your diary. Off by
          default: nobody gets a public page unless they switch it on.
        </p>
        {profile.public_page && profile.public_slug ? (
          <p className="rounded-xl bg-gold-soft px-3 py-2 text-sm text-slate-700">
            Your public page is live:{" "}
            <Link
              href={`/coaches/${profile.public_slug}`}
              className="font-semibold text-masters-700 underline"
            >
              {publicAppUrl()}/coaches/{profile.public_slug}
            </Link>
          </p>
        ) : null}
        <ActionForm action={savePublicPage} className="space-y-3" savedMessage="Public page setting saved.">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              name="public_page"
              defaultChecked={profile.public_page ?? false}
            />
            Show my public coach page
          </label>
          <SubmitButton className="btn-primary" pendingLabel="Saving…">
            Save public page setting
          </SubmitButton>
        </ActionForm>
      </SettingsSection>

      {/* (h) Platform-wide info — not editable. */}
      <SettingsSection title="About this platform" contentClassName="space-y-2 pt-2">
        <p className="text-sm text-slate-600">
          The pupil Paid tier is {paidPrice}/month, set platform-wide —
          it is the same for every coach and can&apos;t be changed here.
        </p>
        <p className="text-sm text-slate-600">
          Lesson and package payments go to your own Stripe account
          (see Card payments above) — The Performance Portal takes
          nothing from lessons. The £14.99/month pupil Paid plan is
          separate and goes to the platform. Lessons are 30 or 60
          minutes, starting every half hour.
        </p>
      </SettingsSection>

      {/* (i) Delete account — required by the app stores. Founders
        see the refusal message instead of the form. */}
      <SettingsSection title="Delete my account" contentClassName="space-y-3 pt-3">
        <DeleteAccountForm role="coach" isFounder={profile.is_founder === true} />
      </SettingsSection>
    </div>
  );
}
