export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions";
import { SubmitButton } from "@/app/submit-button";
import InviteCodeForm from "@/app/coach/invite-code-form";
import { getUnreadCounts } from "@/lib/messages";
import { GiftButtons } from "@/app/coach/gift-buttons";
import { fmtDay, isoDay as bookingIsoDay, mondayOfIso } from "@/lib/booking";
import { fmtHcp } from "@/lib/combine";
import { publicAppUrl, inviteLink } from "@/lib/appUrl";
import SectionHeading from "@/app/section-heading";
import EmptyState from "@/app/empty-state";
import SettingsSection from "@/app/settings-section";
import { computeAtRisk } from "@/lib/at-risk";

/** Slim row shapes for the dashboard's batched status reads. */
type AwaitingLite = { pupil_id: string };
type BookingLite = { pupil_id: string; lesson_date: string; start_time: string; note: string };
type GoalsLite = { pupil_id: string; current_handicap: number | null; goal_handicap: number | null; focus: string };
type CreditLite = { pupil_id: string; package_name: string; lessons_total: number; lessons_used: number; expires_at: string | null };
type PracticeLite = { pupil_id: string; log_date: string };
type RoundLite = { pupil_id: string; round_date: string };
type SwingLite = { pupil_id: string; created_at: string };
type CompletedLite = { pupil_id: string; lesson_date: string };
type DrillLite = { pupil_id: string; completed: boolean; created_at: string };

function initialsOf(p: { full_name: string | null; email: string }): string {
  const name = (p.full_name ?? "").trim();
  const parts = name ? name.split(/\s+/) : [p.email.split("@")[0]];
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

export default async function CoachDashboard() {
  let supabase;
  try {
    supabase = createClient();
  } catch {
    // Supabase not configured yet — send to sign-in, which explains setup.
    redirect("/sign-in");
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();
  if (!profile) redirect("/sign-in");
  if (profile.role !== "coach") redirect("/pupil");

  // select("*") so paid_gifted (Stage 9) is read when the column
  // exists, without breaking the page before schema-stage9.sql
  // has been run (a named column list would fail then).
  const { data: pupils } = await supabase
    .from("profiles")
    .select("*")
    .eq("coach_id", user.id)
    .eq("role", "pupil")
    .order("created_at", { ascending: true });

  const counts = await getUnreadCounts(supabase, user.id, "coach");

  // Batched display-only reads for the pupil cards, the inbox callout
  // and "Needs your attention" — one round trip, no writes. Every
  // query is error-tolerant: a failed read just leaves that pill out.
  const pupilIds = (pupils ?? []).map((p) => p.id as string);
  const pupilNames = new Map(
    (pupils ?? []).map((p) => [p.id as string, (p.full_name ?? p.email) as string]),
  );
  const todayStr = bookingIsoDay(new Date());
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowStr = bookingIsoDay(tomorrowDate);
  const [awaitingData, bookingsData, goalsData, creditsData, pendingRewardsCount, practiceData, swingsData, completedData, drillsData, roundsData]: [
    AwaitingLite[],
    BookingLite[],
    GoalsLite[],
    CreditLite[],
    number,
    PracticeLite[],
    SwingLite[],
    CompletedLite[],
    DrillLite[],
    RoundLite[],
  ] = pupilIds.length
    ? await Promise.all([
        supabase.from("swings").select("pupil_id").eq("coach_id", user.id).eq("status", "awaiting"),
        supabase
          .from("bookings")
          .select("pupil_id, lesson_date, start_time, note")
          .eq("coach_id", user.id)
          .eq("status", "booked")
          .gte("lesson_date", todayStr)
          .order("lesson_date", { ascending: true })
          .order("start_time", { ascending: true }),
        supabase
          .from("targets_goals")
          .select("pupil_id, current_handicap, goal_handicap, focus")
          .in("pupil_id", pupilIds),
        supabase
          .from("package_credits")
          .select("pupil_id, package_name, lessons_total, lessons_used, expires_at")
          .in("pupil_id", pupilIds)
          .order("created_at", { ascending: false }),
        supabase
          .from("rewards")
          .select("id", { count: "exact", head: true })
          .eq("coach_id", user.id)
          .eq("status", "pending"),
        // At-risk reads — latest row per pupil wins (ordered newest
        // first); a pupil with no rows simply has no latest date.
        supabase
          .from("practice_logs")
          .select("pupil_id, log_date")
          .in("pupil_id", pupilIds)
          .order("log_date", { ascending: false })
          .limit(500),
        supabase
          .from("swings")
          .select("pupil_id, created_at")
          .in("pupil_id", pupilIds)
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("bookings")
          .select("pupil_id, lesson_date")
          .eq("coach_id", user.id)
          .eq("status", "completed")
          .order("lesson_date", { ascending: false })
          .limit(500),
        // Drill counts — every assignment for these pupils; the
        // "this week" filter is applied below from created_at,
        // because week_label holds the literal "This week" for
        // every row ever written and can never tell weeks apart.
        supabase
          .from("drill_assignments")
          .select("pupil_id, completed, created_at")
          .in("pupil_id", pupilIds),
        // Rounds count as practice too (a pupil who played 9 holes
        // today has practised today) — latest round per pupil feeds
        // the same "last practice" date as the practice logs.
        supabase
          .from("rounds")
          .select("pupil_id, round_date")
          .in("pupil_id", pupilIds)
          .order("round_date", { ascending: false })
          .limit(500),
      ]).then(([a, b, c, d, e, f, g, h, i, j]) => [
        (a.data ?? []) as AwaitingLite[],
        (b.data ?? []) as BookingLite[],
        (c.data ?? []) as GoalsLite[],
        (d.data ?? []) as CreditLite[],
        (e.count ?? 0) as number,
        (f.data ?? []) as PracticeLite[],
        (g.data ?? []) as SwingLite[],
        (h.data ?? []) as CompletedLite[],
        (i.data ?? []) as DrillLite[],
        (j.data ?? []) as RoundLite[],
      ])
    : [[], [], [], [], 0, [], [], [], [], []];

  const waitingByPupil = new Map<string, number>();
  for (const s of awaitingData) waitingByPupil.set(s.pupil_id, (waitingByPupil.get(s.pupil_id) ?? 0) + 1);
  const totalWaiting = awaitingData.length;
  const nextLesson = new Map<string, BookingLite>();
  for (const b of bookingsData) if (!nextLesson.has(b.pupil_id)) nextLesson.set(b.pupil_id, b);
  const tomorrowLessons = bookingsData.filter((b) => b.lesson_date === tomorrowStr);
  const goalsByPupil = new Map(goalsData.map((g) => [g.pupil_id, g]));
  // Package name only — Combine, practice and credit detail moved to
  // the pupil detail page (/coach/pupil/[id]).
  const packageByPupil = new Map<string, string>();
  for (const cr of creditsData) {
    if (!packageByPupil.has(cr.pupil_id)) packageByPupil.set(cr.pupil_id, cr.package_name);
  }
  // At-risk pupils — latest date per pupil wins (the reads above
  // are ordered newest first); no rows means "never". A round
  // counts as practice, so the latest round date can win too.
  const lastPractice = new Map<string, string>();
  for (const r of practiceData) if (!lastPractice.has(r.pupil_id)) lastPractice.set(r.pupil_id, r.log_date);
  for (const r of roundsData) {
    const cur = lastPractice.get(r.pupil_id);
    if (!cur || r.round_date > cur) lastPractice.set(r.pupil_id, r.round_date);
  }
  const lastSwing = new Map<string, string>();
  for (const s of swingsData) if (!lastSwing.has(s.pupil_id)) lastSwing.set(s.pupil_id, s.created_at);
  const lastCompletedLesson = new Map<string, string>();
  for (const b of completedData) if (!lastCompletedLesson.has(b.pupil_id)) lastCompletedLesson.set(b.pupil_id, b.lesson_date);
  const atRisk = computeAtRisk(
    (pupils ?? []).map((p) => ({
      pupilId: p.id as string,
      joinedAt: (p.created_at ?? null) as string | null,
      lastPracticeDate: lastPractice.get(p.id as string) ?? null,
      lastSwingAt: lastSwing.get(p.id as string) ?? null,
      lastCompletedLessonDate: lastCompletedLesson.get(p.id as string) ?? null,
      hasUpcomingLesson: nextLesson.has(p.id as string),
    })),
  );
  const atRiskByPupil = new Map(atRisk.map((a) => [a.pupilId, a]));
  // Drills this week, per pupil — counted from the same
  // drill_assignments rows the drills page and pupil page read,
  // filtered to assignments created in the real current week
  // (Mon–Sun). The dashboard used to show no drill counts at all,
  // so a stale or misread card could never be reconciled with the
  // database; now the three surfaces share one source of truth.
  const mondayStr = mondayOfIso(todayStr);
  const drillsByPupil = new Map<string, { assigned: number; done: number }>();
  for (const a of drillsData) {
    if ((a.created_at ?? "").slice(0, 10) < mondayStr) continue;
    const cur = drillsByPupil.get(a.pupil_id) ?? { assigned: 0, done: 0 };
    cur.assigned += 1;
    if (a.completed) cur.done += 1;
    drillsByPupil.set(a.pupil_id, cur);
  }
  const needsAttention =
    tomorrowLessons.length > 0 || pendingRewardsCount > 0 || counts.unreadNotifications > 0 || atRisk.length > 0;

  // "This week at a glance" — all from the reads above, no new queries.
  const weekEndDate = new Date();
  weekEndDate.setDate(weekEndDate.getDate() + 7);
  const weekEndStr = bookingIsoDay(weekEndDate);
  const lessonsThisWeek = bookingsData.filter((b) => b.lesson_date <= weekEndStr).length;
  // "Swings waiting" lives in the inbox hero above — no need to repeat it.
  const glanceStats = [
    { label: "Pupils", value: pupils?.length ?? 0 },
    { label: "Lessons", value: lessonsThisWeek },
    { label: "Tomorrow", value: tomorrowLessons.length },
  ];

  return (
    <div className="space-y-5">
      <section className="card">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-masters-800">
              Coach — {profile.full_name ?? profile.email}
            </h1>
            <p className="mt-1 text-sm text-slate-500">{profile.email}</p>
          </div>
          {profile.is_founder ? (
            <span className="badge badge-founder shrink-0 whitespace-nowrap">Founder · free forever</span>
          ) : (
            <span className="badge badge-free shrink-0 whitespace-nowrap">Beta · free</span>
          )}
        </div>
        <form action={signOut} className="mt-3">
          <SubmitButton
            className="text-sm font-semibold text-slate-500 underline underline-offset-2 hover:text-masters-700"
            pendingLabel="Signing out…"
          >
            Sign out
          </SubmitButton>
        </form>
      </section>

      <section aria-label="Swings waiting for feedback" className="hero-panel relative overflow-hidden rounded-2xl p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-bold tracking-wide text-gold-bright">COACH INBOX</p>
            {totalWaiting === 0 ? (
              <p className="mt-2 text-sm font-semibold leading-6 text-white">
                You&apos;re all caught up — no swings waiting.
              </p>
            ) : (
              <>
                <p className="font-display mt-1 text-6xl leading-none text-white drop-shadow">{totalWaiting}</p>
                <p className="mt-2 text-sm leading-6 text-white/85">
                  {totalWaiting === 1
                    ? "swing is waiting for your feedback."
                    : "swings are waiting for your feedback."}
                </p>
              </>
            )}
          </div>
          <Image
            src="/tpp-logo-badge-sheen.png"
            alt="The Performance Portal logo"
            width={56}
            height={56}
            className="h-14 w-14 shrink-0"
          />
        </div>
        {totalWaiting > 0 ? (
          <Link href="/coach/swings" className="btn-gold mt-4">
            Review swings →
          </Link>
        ) : null}
      </section>

      <section aria-label="This week at a glance" className="grid grid-cols-3 gap-2">
        {glanceStats.map((s) => (
          <div key={s.label} className="card p-3 text-center">
            <p className="font-display text-2xl font-bold leading-8 text-masters-800">{s.value}</p>
            <p className="text-[11px] font-semibold leading-4 text-slate-500">{s.label}</p>
          </div>
        ))}
      </section>

      {bookingsData.length > 0 ? (
        <Link href="/coach/diary" className="card block border-gold">
          <p className="text-xs font-bold uppercase tracking-wide text-masters-700">Up next</p>
          <p className="mt-1 text-sm font-semibold leading-6 text-slate-900">
            {pupilNames.get(bookingsData[0].pupil_id) ?? "Pupil"} —{" "}
            {fmtDay(bookingsData[0].lesson_date)} at {bookingsData[0].start_time}
            {bookingsData[0].note ? ` — ${bookingsData[0].note}` : ""}
          </p>
          <p className="text-xs text-slate-500">Tap to open the diary →</p>
        </Link>
      ) : null}

      {needsAttention ? (
        <div className="space-y-3">
          <SectionHeading>Needs your attention</SectionHeading>
          <div className="space-y-2">
            {atRisk.length > 0 ? (
              <Link href="/coach#at-risk" className="block rounded-2xl border border-gold bg-white p-3.5 text-sm leading-6 text-slate-800">
                ⚠ <span className="font-semibold">{atRisk.length} pupil{atRisk.length === 1 ? "" : "s"} at risk</span> — no practice, lesson or swing for a while →
              </Link>
            ) : null}
            {pendingRewardsCount > 0 ? (
              <Link href="/coach/rewards" className="block rounded-2xl border border-gold bg-white p-3.5 text-sm leading-6 text-slate-800">
                ★ <span className="font-semibold">{pendingRewardsCount} reward{pendingRewardsCount === 1 ? "" : "s"} waiting for approval</span> — a pupil has earned a goal, practice or referral reward →
              </Link>
            ) : null}
            {tomorrowLessons.map((b, i) => (
              <p key={`${b.pupil_id}-${b.lesson_date}-${b.start_time}-${i}`} className="rounded-2xl border border-gold bg-white p-3.5 text-sm leading-6 text-slate-800">
                ▦ <span className="font-semibold">Lesson tomorrow:</span>{" "}
                {pupilNames.get(b.pupil_id) ?? "Pupil"} at {b.start_time}
                {b.note ? ` — ${b.note}` : ""}
              </p>
            ))}
            {counts.unreadNotifications > 0 ? (
              <Link href="/coach/inbox" className="block rounded-2xl border border-gold bg-white p-3.5 text-sm leading-6 text-slate-800">
                ✉ <span className="font-semibold">{counts.unreadNotifications} unread notifications</span> →
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      <nav className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4" aria-label="Coach sections">
        <Link href="/coach/swings" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Swings
        </Link>
        <Link href="/coach/drills" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Drills
        </Link>
        <Link href="/coach/test-area" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Test Area
        </Link>
        <Link href="/coach/performance" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Performance
        </Link>
        <Link href="/coach/practice" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Practice
        </Link>
        <Link href="/coach/bookings" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Bookings
        </Link>
        <Link href="/coach/diary" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Diary
        </Link>
        <Link href="/coach/messages" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Messages
          {counts.unreadMessages > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
              {counts.unreadMessages}
            </span>
          ) : null}
        </Link>
        <Link href="/coach/inbox" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Inbox
          {counts.unreadNotifications > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-azalea-500 px-1.5 text-xs font-bold text-white">
              {counts.unreadNotifications}
            </span>
          ) : null}
        </Link>
        <Link href="/coach/rewards" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Rewards
        </Link>
        <Link href="/coach/leaderboard" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Leaderboard
        </Link>
        <Link href="/coach/settings" className="card btn-green border-transparent p-3 text-center text-sm font-semibold text-gold-bright">
          Settings
        </Link>
      </nav>

      <SettingsSection title="Invite pupils" id="invite" contentClassName="space-y-3 pt-3">
        <p className="text-sm text-slate-600">
          Share your invite code with a pupil. They sign up, enter the code,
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

      <div className="space-y-3">
        <SectionHeading>Your pupils ({pupils?.length ?? 0})</SectionHeading>
        {!pupils?.length ? (
          <EmptyState
            title="No pupils yet"
            ctaHref="/coach#invite"
            ctaLabel="Share your invite code"
          >
            Share your invite code above — they&apos;ll appear here once they join.
          </EmptyState>
        ) : (
          <div className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
            {pupils.map((p) => {
              const gifted = (p as { paid_gifted?: boolean | null }).paid_gifted === true;
              const paid = p.pupil_tier === "paid";
              const waiting = waitingByPupil.get(p.id) ?? 0;
              const next = nextLesson.get(p.id);
              const goals = goalsByPupil.get(p.id);
              const packageName = packageByPupil.get(p.id);
              const drillCount = drillsByPupil.get(p.id);
              // Sub-line: handicap range when set, then the package —
              // no stray "—" separator when there is no handicap.
              const subLine = [
                goals && goals.current_handicap != null && goals.goal_handicap != null
                  ? `${fmtHcp(goals.current_handicap)} → ${fmtHcp(goals.goal_handicap)}`
                  : null,
                packageName ?? "No package",
              ]
                .filter((s): s is string => s !== null)
                .join(" · ");
              return (
                <div key={p.id} className="card">
                  <div className="flex items-center gap-3">
                    <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0d9488] text-sm font-bold text-white ring-2 ring-white shadow">
                      {initialsOf(p)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{p.full_name ?? p.email}</p>
                      <p className="text-xs text-slate-500">{subLine}</p>
                      {drillCount && drillCount.assigned > 0 ? (
                        <p className="text-xs text-slate-500">
                          {drillCount.assigned} drill{drillCount.assigned === 1 ? "" : "s"} assigned ·{" "}
                          {drillCount.done} done · {drillCount.assigned - drillCount.done} to do
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {goals?.focus ? (
                    <p className="mt-3 text-sm leading-6 text-slate-600">{goals.focus}</p>
                  ) : null}
                  {/* At most three pills — tier, at-risk, swings
                      waiting, next lesson. When all four would show,
                      the next-lesson pill drops (the at-risk flag and
                      the swings waiting are the urgent ones). Combine,
                      practice and credits live on the pupil detail
                      page (/coach/pupil/[id]). */}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <span className={`pill ${paid ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                      ★ {paid ? (gifted ? "Paid · gifted" : "Paid") : "Free"}
                    </span>
                    {atRiskByPupil.has(p.id) ? (
                      <span className="pill bg-amber-100 text-amber-800">⚠ At risk</span>
                    ) : null}
                    {waiting > 0 ? (
                      <span className="pill bg-amber-100 text-amber-800">
                        {waiting} swing{waiting > 1 ? "s" : ""} waiting
                      </span>
                    ) : null}
                    {next && !(atRiskByPupil.has(p.id) && waiting > 0) ? (
                      <span className="pill bg-sky-100 text-sky-800">
                        Next: {fmtDay(next.lesson_date)}, {next.start_time}
                      </span>
                    ) : null}
                  </div>
                  <Link href={`/coach/pupil/${p.id}`} className="mt-3 inline-block text-sm font-semibold text-masters-700 underline">
                    View profile →
                  </Link>
                  <div className="mt-3">
                    <GiftButtons
                      pupilId={p.id}
                      pupilName={p.full_name ?? p.email}
                      gifted={gifted}
                      isPaid={paid}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {atRisk.length > 0 ? (
        <SettingsSection
          title={`At risk (${atRisk.length})`}
          id="at-risk"
          contentClassName="space-y-3 pt-3"
        >
          <p className="text-sm text-slate-600">
            These pupils haven&apos;t practised, had a lesson or uploaded a swing for a while — a quick check-in can bring them back.
          </p>
          <div className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
            {atRisk.map((a) => {
              const pupil = (pupils ?? []).find((pp) => pp.id === a.pupilId);
              const name = pupil ? (pupil.full_name ?? pupil.email) : "Pupil";
              return (
                <div key={a.pupilId} className="card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{name}</p>
                      <ul className="mt-1 space-y-0.5">
                        {a.reasons.map((r) => (
                          <li key={r.key} className="text-sm leading-6 text-slate-600">
                            ⚠ {r.text}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <Link href={`/coach/messages?pupil=${a.pupilId}`} className="btn-gold shrink-0">
                      Message
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </SettingsSection>
      ) : null}

    </div>
  );
}
