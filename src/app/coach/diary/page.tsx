export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import {
  saveLessonPrice,
  savePackage,
  togglePackage,
  saveAvailability,
  blockSlot,
  unblockSlot,
  recordManualPayment,
  refundPayment,
} from "@/app/actions-stage3";
import { effectivePackages } from "@/lib/pricing";
import { DayPicker, BookingLists, type BookingRow } from "@/app/booking-ui";
import SettingsSection from "@/app/settings-section";
import { BookLessonForm } from "@/app/book-lesson-form";
import EmptyState from "@/app/empty-state";
import { ActionForm } from "@/app/action-form";
import { SubmitButton } from "@/app/submit-button";
import DiaryView, {
  type DiaryBooking,
  type DiaryBookableDay,
  type DiaryDay,
  type DiaryPupil,
} from "@/app/diary-ui";
import type { LessonNoteRow } from "@/app/booking-ui";
import {
  SLOT_TIMES,
  bookingDays,
  computeSlotOptions,
  fmtDay,
  fmtLessonDuration,
  fmtPence,
  fmtTime,
  isoDay,
  mondayOfIso,
  parseIsoDay,
  poolCreditsLeft,
  slotOnByDefault,
  weekDaysFrom,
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
 * A Supabase query that never rejects. Without this, one failed fetch
 * (network error between Vercel and Supabase) rejects the page's
 * Promise.all below and crashes the whole page with "Application
 * error" — seen 2026-11-28 on /coach/bookings for a coach with no
 * pupils. Every query here already renders an empty section when its
 * data is null, so a failed request degrades to an empty list instead
 * of a crash. (Supabase query *errors* already resolve with
 * { data: null, error }; only fetch-level failures reject, and the
 * client retries GETs 3 times before giving up — so a crash here
 * means the fetch failed repeatedly, not just once.)
 */
function safeQuery<T>(
  p: PromiseLike<{ data: T | null }>,
): Promise<{ data: T | null }> {
  return Promise.resolve(p).catch(() => ({ data: null }));
}

function addDaysIso(iso: string, n: number): string {
  const d = parseIsoDay(iso) ?? new Date();
  return isoDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

/** "Nov – Dec 2026" / "December 2026", Setmore-style. */
function weekLabel(days: string[]): string {
  const first = parseIsoDay(days[0]);
  const last = parseIsoDay(days[days.length - 1]);
  if (!first || !last) return "";
  const year = last.getFullYear();
  const firstMonth = first.toLocaleDateString("en-GB", { month: "short" });
  const lastMonth = last.toLocaleDateString("en-GB", { month: "short" });
  if (first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear()) {
    return `${first.toLocaleDateString("en-GB", { month: "long" })} ${year}`;
  }
  return `${firstMonth} – ${lastMonth} ${year}`;
}

/**
 * Coach Lessons — the merged Diary + Bookings page (canonical route
 * /coach/diary; /coach/bookings redirects here). The diary itself
 * stays always visible on top (Agenda/Day/Week views, week strip,
 * day groups, free-slot chips, lesson detail sheet). Below it, the
 * old Bookings sections live as collapsible SettingsSection boxes:
 * Book a lesson + Upcoming lessons start open; History, Weekly
 * availability, Pricing & packages, Record a manual payment and
 * Receipts start collapsed with header summaries. Boxes reset on
 * every visit (no persistence) and keep their children mounted
 * while closed, so unsaved edits survive collapsing.
 * No new tables: bookings, package_credits (package name + credits
 * left, via package_credit_id), payments, coach_availability,
 * blocked_slots, coach_pricing, lesson_packages and lesson_notes.
 */
export default async function CoachDiaryPage(props: {
  searchParams?: { week?: string; date?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/bookings");
  const coachId = session.userId;

  const today = new Date();
  const todayIso = isoDay(today);
  const nowMinutes = today.getHours() * 60 + today.getMinutes();
  const monday = mondayOfIso(
    props.searchParams?.week && parseIsoDay(props.searchParams.week)
      ? props.searchParams.week
      : todayIso,
  );
  const days = weekDaysFrom(monday);
  const weekStart = days[0];
  const weekEnd = days[days.length - 1];
  const bookable = bookingDays();
  const bookableSet = new Set(bookable.map((d) => d.iso));
  const bookableDays: DiaryBookableDay[] = bookable.map((d) => ({
    iso: d.iso,
    label: d.label,
  }));

  // The day selected in the "Book a lesson" box (?date=, from the
  // DayPicker — preserved through the /coach/bookings redirect).
  const selected =
    props.searchParams?.date && bookable.some((d) => d.iso === props.searchParams?.date)
      ? props.searchParams.date
      : bookable[0].iso;
  const selectedDay = parseIsoDay(selected) ?? new Date();
  const weekday = selectedDay.getDay();

  const supabase = createClient();
  // Blocked slots serve two sections: the diary needs the shown
  // week, the availability box lists everything from today on, so
  // fetch from the earlier of the two lower bounds, no upper bound.
  const blockedFrom = weekStart <= todayIso ? weekStart : todayIso;
  const [pupilsRes, bookingsRes, paymentsRes, availRes, blockedRes, pricingRes, packagesRes, creditsRes, notesRes] =
    await Promise.all([
      safeQuery(supabase.from("profiles").select("id, full_name, email").eq("coach_id", coachId).eq("role", "pupil").order("created_at", { ascending: true })),
      safeQuery(
        supabase
          .from("bookings")
          .select("*")
          .eq("coach_id", coachId)
          .order("lesson_date", { ascending: true })
          .order("start_time", { ascending: true }),
      ),
      safeQuery(supabase.from("payments").select("*").eq("coach_id", coachId).order("paid_at", { ascending: false }).limit(20)),
      safeQuery(supabase.from("coach_availability").select("weekday, slot_time, is_on").eq("coach_id", coachId)),
      safeQuery(
        supabase
          .from("blocked_slots")
          .select("*")
          .eq("coach_id", coachId)
          .gte("lesson_date", blockedFrom)
          .order("lesson_date", { ascending: true }),
      ),
      safeQuery(supabase.from("coach_pricing").select("single_lesson_price_pence").eq("coach_id", coachId).single()),
      safeQuery(supabase.from("lesson_packages").select("*").or(`coach_id.is.null,coach_id.eq.${coachId}`).order("price_pence", { ascending: true })),
      safeQuery(
        supabase
          .from("package_credits")
          .select("*")
          .eq("coach_id", coachId)
          .order("created_at", { ascending: false }),
      ),
      safeQuery(supabase.from("lesson_notes").select("booking_id, covered, practise").eq("coach_id", coachId)),
    ]);

  const pupils = (pupilsRes.data ?? []) as { id: string; full_name: string | null; email: string }[];
  const bookings = (bookingsRes.data ?? []) as (BookingRow & { package_credit_id: number | null })[];
  const payments = (paymentsRes.data ?? []) as {
    id: number;
    pupil_id: string;
    package_name: string;
    amount_pence: number;
    method: string;
    status: string;
    receipt_code: string;
    paid_at: string;
  }[];
  const availRows = (availRes.data ?? []) as { weekday: number; slot_time: string; is_on: boolean }[];
  const blockedSlots = (blockedRes.data ?? []) as {
    id: number;
    lesson_date: string;
    start_time: string;
    /** Length of the block in minutes (30 or 60; legacy rows are 60). */
    duration_mins?: number | null;
    reason: string;
  }[];
  const singlePrice =
    (pricingRes.data as { single_lesson_price_pence: number } | null)
      ?.single_lesson_price_pence ?? 4500;
  // One row per name — the coach's own row wins over a shared default
  // of the same name (see effectivePackages); hidden packages stay
  // visible here, since the coach may still record an offline
  // payment against one.
  const packages = effectivePackages((packagesRes.data ?? []) as {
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
  }[]);
  const credits = (creditsRes.data ?? []) as {
    id: number;
    pupil_id: string;
    package_name: string;
    lessons_total: number;
    lessons_used: number;
    duration_mins: number | null;
    expires_at: string | null;
  }[];
  const notesByBooking: Record<number, LessonNoteRow> = {};
  for (const n of ((notesRes.data ?? []) as LessonNoteRow[])) {
    notesByBooking[n.booking_id] = n;
  }

  const names: Record<string, string> = {};
  for (const p of pupils) names[p.id] = p.full_name ?? p.email;

  // Package name per booking (via the credit row the booking used),
  // and credits left + current package per pupil.
  const packageByCreditId = new Map(credits.map((c) => [c.id, c.package_name]));
  const diaryPupils: DiaryPupil[] = pupils.map((p) => {
    const rows = credits.filter((c) => c.pupil_id === p.id);
    return {
      id: p.id,
      full_name: p.full_name,
      email: p.email,
      creditsLeft30: poolCreditsLeft(rows, 30),
      creditsLeft60: poolCreditsLeft(rows, 60),
      packageName: rows[0]?.package_name ?? null,
    };
  });

  const availByKey = new Map(
    availRows.map((a) => [`${a.weekday}:${a.slot_time}`, a.is_on]),
  );

  const diaryDays: DiaryDay[] = days.map((iso) => {
    const dayBookings: DiaryBooking[] = bookings
      .filter((b) => b.lesson_date === iso)
      .map((b) => ({
        ...b,
        packageName: b.package_credit_id
          ? (packageByCreditId.get(b.package_credit_id) ?? null)
          : null,
      }));
    const dayBlocked = blockedSlots
      .filter((b) => b.lesson_date === iso)
      .map((b) => ({
        start_time: b.start_time,
        duration_mins: b.duration_mins ?? 60,
        reason: b.reason,
      }));
    const weekdayOfDay = (parseIsoDay(iso) ?? new Date()).getDay();
    // Free slots only inside the 14-day booking window — beyond it
    // the shared bookLesson action would refuse the booking anyway.
    // `free` is where a 30-minute lesson can start, `free60` where
    // a 60-minute one can (the following half hour is free too) —
    // overlap is by interval, so a 10:00 60-minute lesson leaves
    // 10:30 out of both lists, while a 10:00 30-minute lesson
    // leaves 10:30 in `free`.
    const dayAvail = new Map(
      availRows
        .filter((a) => a.weekday === weekdayOfDay)
        .map((a) => [a.slot_time, a.is_on]),
    );
    const dayOptions = bookableSet.has(iso)
      ? computeSlotOptions({
          selectedIso: iso,
          avail: dayAvail,
          booked: dayBookings
            .filter((b) => b.status === "booked")
            .map((b) => ({
              start_time: b.start_time,
              duration_mins: b.duration_mins ?? 60,
            })),
          blocked: dayBlocked,
        })
      : [];
    return {
      iso,
      bookings: dayBookings,
      blocked: dayBlocked,
      free: dayOptions.filter((o) => !o.disabled).map((o) => o.time),
      free60: dayOptions.filter((o) => !o.disabled60).map((o) => o.time),
    };
  });

  const blockedFromToday = blockedSlots.filter((b) => b.lesson_date >= todayIso);
  // Slot states for the booking form, precomputed here so the client
  // form needs no booking helpers of its own. A slot with no
  // availability row is offered only if it is on by default
  // (09:00, 12:00, 15:00, 18:00) — the newer hours and all
  // half-hour starts begin off.
  const selectedAvail = new Map(
    availRows
      .filter((a) => a.weekday === weekday)
      .map((a) => [a.slot_time, a.is_on]),
  );
  const slotOptions = computeSlotOptions({
    selectedIso: selected,
    avail: selectedAvail,
    booked: bookings
      .filter((b) => b.status === "booked" && b.lesson_date === selected)
      .map((b) => ({
        start_time: b.start_time,
        duration_mins: b.duration_mins ?? 60,
      })),
    blocked: blockedSlots
      .filter((b) => b.lesson_date === selected)
      .map((b) => ({
        start_time: b.start_time,
        duration_mins: b.duration_mins ?? 60,
      })),
  });
  // Low credits: a pupil is low when a pool they have actually
  // bought into is down to 1 or 0 — a pupil who never bought
  // 30-minute credits is not "low" on them. Both pools are shown
  // so the coach can see at a glance which package to suggest.
  const lowCreditPupils = pupils
    .map((p) => {
      const rows = credits.filter((c) => c.pupil_id === p.id);
      const left30 = poolCreditsLeft(rows, 30);
      const left60 = poolCreditsLeft(rows, 60);
      const has30 = rows.some((c) => (c.duration_mins ?? 60) === 30);
      const has60 = rows.some((c) => (c.duration_mins ?? 60) === 60);
      const low = (has30 && left30 <= 1) || (has60 && left60 <= 1);
      return { pupil: p, left30, left60, low };
    })
    .filter((x) => x.low);
  const upcoming = bookings.filter(
    (b) => b.status === "booked" && b.lesson_date >= todayIso,
  );
  const history = bookings.filter(
    (b) => !(b.status === "booked" && b.lesson_date >= todayIso),
  );

  return (
    <div className="space-y-5">
      <DiaryView
        weekLabel={weekLabel(days)}
        prevWeekHref={`/coach/diary?week=${addDaysIso(monday, -7)}`}
        nextWeekHref={`/coach/diary?week=${addDaysIso(monday, 7)}`}
        todayHref={`/coach/diary?week=${mondayOfIso(todayIso)}`}
        todayIso={todayIso}
        nowMinutes={nowMinutes}
        days={diaryDays}
        pupils={diaryPupils}
        bookableDays={bookableDays}
        notes={notesByBooking}
      />

      {lowCreditPupils.length > 0 ? (
        <section className="card space-y-1 border-amber-200 bg-amber-50">
          <h2 className="font-semibold text-amber-800">Low on lesson credits</h2>
          {lowCreditPupils.map(({ pupil, left30, left60 }) => (
            <p key={pupil.id} className="text-sm text-amber-800">
              {pupil.full_name ?? pupil.email} —{" "}
              {left60} × 60-min, {left30} × 30-min left.
            </p>
          ))}
        </section>
      ) : null}

      {pupils.length > 0 ? (
        <SettingsSection title="Book a lesson" id="book-a-lesson" defaultOpen>
          <BookLessonForm
            pupils={pupils}
            selected={selected}
            selectedLabel={fmtDay(selected)}
            slots={slotOptions}
            bare
          >
            <DayPicker hrefBase="/coach/diary" days={bookable} selected={selected} />
          </BookLessonForm>
        </SettingsSection>
      ) : (
        <EmptyState
          title="No pupils yet"
          ctaHref="/coach#invite"
          ctaLabel="Share your invite code"
        >
          Share your invite code from the dashboard and they&apos;ll appear here.
        </EmptyState>
      )}

      <SettingsSection
        title="Upcoming lessons"
        id="upcoming-lessons"
        summary={upcoming.length === 1 ? "1 lesson" : `${upcoming.length} lessons`}
        defaultOpen
        contentClassName="space-y-2 pt-3"
      >
        <BookingLists
          bookings={bookings}
          names={names}
          showNames
          canComplete
          todayIso={todayIso}
          notes={notesByBooking}
          noteMode="coach"
          bare
          only="upcoming"
        />
      </SettingsSection>

      {history.length ? (
        <SettingsSection
          title="History"
          id="history"
          summary={history.length === 1 ? "1 lesson" : `${history.length} lessons`}
          contentClassName="space-y-2 pt-3"
        >
          <BookingLists
            bookings={bookings}
            names={names}
            showNames
            canComplete
            todayIso={todayIso}
            notes={notesByBooking}
            noteMode="coach"
            bare
            only="history"
          />
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Weekly availability"
        id="weekly-availability"
        summary={blockedFromToday.length > 0 ? `${blockedFromToday.length} blocked` : undefined}
      >
        <p className="text-sm text-slate-600">
          Tick the slots you offer each day. Unticked slots can&apos;t be
          booked. Lessons start every half hour, 8:00am–7:30pm, and can
          be 30 or 60 minutes — a 30-minute lesson uses one 30-minute
          credit, a 60-minute lesson one 60-minute credit, each from
          its own package. Only 9:00am, 12:00pm, 3:00pm and 6:00pm are on by
          default — every other slot, including all half-hour starts,
          starts off until you switch it on here.{" "}
          <Link href="/coach/settings#diary-hours" className="font-semibold text-masters-700 underline">
            Diary hours also live on the Settings page.
          </Link>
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

        <div className="rounded-xl border border-slate-200 p-3">
          <p className="mb-2 text-sm font-semibold text-slate-900">Block a one-off slot</p>
          <p className="mb-2 text-xs text-slate-500">
            Blocks one 30-minute slot — block both halves to cover a full hour.
          </p>
          <ActionForm action={blockSlot} className="space-y-2" savedMessage="Slot blocked.">
            <div className="grid grid-cols-2 gap-2">
              <select name="lesson_date" className="input" required>
                {bookable.map((d) => (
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
          {blockedFromToday.length > 0 ? (
            <ul className="mt-3 space-y-1">
              {blockedFromToday.map((b) => (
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
          ) : null}
        </div>
      </SettingsSection>

      <SettingsSection title="Pricing &amp; packages" id="pricing-packages">
        <ActionForm action={saveLessonPrice} className="space-y-2" savedMessage="Price saved.">
          <label className="label" htmlFor="single-price">Single lesson price — in pence (4500 = £45)</label>
          <div className="flex gap-2">
            <input
              id="single-price"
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
                <li key={p.id} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {p.name} — {fmtPence(p.price_pence)}
                      {p.coach_id === null ? (
                        <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Shared default</span>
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
                  {p.coach_id !== null ? (
                    <ActionForm action={togglePackage} className="shrink-0">
                      <input type="hidden" name="package_id" value={p.id} />
                      <input type="hidden" name="active" value={p.active ? "" : "on"} />
                      <SubmitButton
                        className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700"
                        pendingLabel={p.active ? "Hiding…" : "Showing…"}
                      >
                        {p.active ? "Hide" : "Show"}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>

        <ActionForm action={savePackage} className="space-y-3 rounded-xl border border-slate-200 p-3" savedMessage="Package added.">
          <h3 className="text-sm font-semibold text-slate-900">Add your own package</h3>
          <div>
            <label className="label" htmlFor="pkg-name">Name</label>
            <input id="pkg-name" name="name" className="input" required placeholder="e.g. Summer Block" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="label" htmlFor="pkg-price">Price (pence)</label>
              <input id="pkg-price" name="price_pence" type="number" min={0} step={100} className="input" required placeholder="e.g. 19900" />
            </div>
            <div>
              <label className="label" htmlFor="pkg-lessons">Lessons</label>
              <input id="pkg-lessons" name="lessons_count" type="number" min={1} max={52} className="input" required placeholder="e.g. 5" />
            </div>
            <div>
              <label className="label" htmlFor="pkg-days">Lasts (days)</label>
              {/* No defaultValue: a new package must start blank, not
                pre-filled with the last package's 90 days. */}
              <input id="pkg-days" name="duration_days" type="number" min={1} max={365} className="input" required placeholder="e.g. 90" />
            </div>
            <div>
              <label className="label" htmlFor="pkg-duration">Lesson length</label>
              <select id="pkg-duration" name="duration_mins" className="input" defaultValue={60}>
                <option value={60}>60 minutes</option>
                <option value={30}>30 minutes</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="pkg-blurb">Short description</label>
            <input id="pkg-blurb" name="blurb" className="input" placeholder="e.g. Five lessons to sharpen up for summer" />
          </div>
          <SubmitButton className="btn-primary" pendingLabel="Adding package…">
            Add package
          </SubmitButton>
        </ActionForm>
      </SettingsSection>

      {pupils.length > 0 && packages.length > 0 ? (
        <SettingsSection title="Record a manual payment" id="record-payment" contentClassName="space-y-3 pt-3">
          <ActionForm action={recordManualPayment} className="space-y-3" savedMessage="Payment recorded — credits added.">
          <p className="text-sm text-slate-600">
            Cash or bank transfer — recorded by you, clearly labelled
            &ldquo;Manual (cash/bank)&rdquo; on the receipt. Credits are
            added straight away.
          </p>
          <div>
            <label className="label" htmlFor="manual-pupil">Pupil</label>
            <select id="manual-pupil" name="pupil_id" className="input" required>
              {pupils.map((p) => (
                <option key={p.id} value={p.id}>{p.full_name ?? p.email}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="manual-package">Package</label>
            <select id="manual-package" name="package_id" className="input" required>
              {packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {fmtPence(p.price_pence)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="manual-amount">Amount in pence (leave blank for the package price)</label>
            <input id="manual-amount" name="amount_pence" type="number" min={0} className="input" placeholder="e.g. 19900" />
          </div>
          <SubmitButton className="btn-primary" pendingLabel="Recording…">
            Record payment &amp; add credits
          </SubmitButton>
          </ActionForm>
        </SettingsSection>
      ) : null}

      <SettingsSection
        title="Receipts (latest 20)"
        id="receipts"
        summary={payments.length === 1 ? "1 receipt" : `${payments.length} receipts`}
        contentClassName="space-y-2 pt-3"
      >
        {!payments.length ? (
          <p className="text-sm text-slate-500">
            No payments yet — receipts appear here once a pupil buys a
            package (Stripe test mode) or you record a manual payment.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {payments.map((pay) => (
              <li key={pay.id} className="py-2">
                <p className="text-sm font-semibold text-slate-900">
                  {names[pay.pupil_id] ?? "Pupil"} — {pay.package_name} — {fmtPence(pay.amount_pence)}
                </p>
                <p className="text-xs text-slate-500">
                  Receipt {pay.receipt_code} · {pay.method} · {pay.status} · {fmtDay(pay.paid_at.slice(0, 10))}
                </p>
                {pay.method === "Stripe (test)" && pay.status === "paid" ? (
                  <ActionForm action={refundPayment} savedMessage="Payment refunded — credits removed.">
                    <input type="hidden" name="payment_id" value={pay.id} />
                    <SubmitButton
                      className="mt-1 text-xs font-semibold text-red-700 underline"
                      pendingLabel="Refunding…"
                    >
                      Refund this payment
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>
    </div>
  );
}
