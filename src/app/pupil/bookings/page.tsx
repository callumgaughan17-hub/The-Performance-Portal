export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { getPlanView } from "@/app/actions-stage9";
import { visiblePackages, buyPackage } from "@/app/actions-stage3";
import { DayPicker, BookingLists, type BookingRow } from "@/app/booking-ui";
import { BookLessonForm } from "@/app/book-lesson-form";
import { ActionForm } from "@/app/action-form";
import { SubmitButton } from "@/app/submit-button";
import SettingsSection from "@/app/settings-section";
import {
  bookingDays,
  computeSlotOptions,
  creditsLeft,
  fmtCredits,
  fmtDay,
  fmtDayYear,
  fmtLessonDuration,
  fmtPence,
  fmtTime,
  isoDay,
  parseIsoDay,
  poolCreditsLeft,
} from "@/lib/booking";

/**
 * A Supabase query that never rejects — see the same helper in
 * src/app/coach/diary/page.tsx. One failed fetch (network error
 * between Vercel and Supabase) would otherwise reject the page's
 * Promise.all and crash the whole page with "Application error";
 * every query here already renders an empty section when its data
 * is null, so a failed request degrades to an empty list instead.
 */
function safeQuery<T>(
  p: PromiseLike<{ data: T | null }>,
): Promise<{ data: T | null }> {
  return Promise.resolve(p).catch(() => ({ data: null }));
}

/** Pupil bookings — book a lesson, credits + expiry, buy packages, receipts. */
export default async function PupilBookingsPage(props: {
  searchParams?: { date?: string; purchase?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "pupil") redirect("/coach/diary");
  const pupil = session.profile;

  const days = bookingDays();
  const selected =
    props.searchParams?.date && days.some((d) => d.iso === props.searchParams?.date)
      ? props.searchParams.date
      : days[0].iso;
  const selectedDay = parseIsoDay(selected) ?? new Date();
  const weekday = selectedDay.getDay();
  const todayIso = isoDay(new Date());

  const supabase = createClient();
  const coachId = pupil.coach_id;
  const [creditsRes, bookingsRes, paymentsRes, availRes, blockedRes, notesRes] =
    await Promise.all([
      coachId
        ? safeQuery(supabase.from("package_credits").select("*").eq("pupil_id", pupil.id).order("expires_at", { ascending: true }))
        : Promise.resolve({ data: [] as never[] }),
      coachId
        ? safeQuery(supabase.from("bookings").select("*").eq("pupil_id", pupil.id).order("lesson_date", { ascending: true }).order("start_time", { ascending: true }))
        : Promise.resolve({ data: [] as never[] }),
      coachId
        ? safeQuery(supabase.from("payments").select("*").eq("pupil_id", pupil.id).order("paid_at", { ascending: false }))
        : Promise.resolve({ data: [] as never[] }),
      coachId
        ? safeQuery(supabase.from("coach_availability").select("weekday, slot_time, is_on").eq("coach_id", coachId).eq("weekday", weekday))
        : Promise.resolve({ data: [] as never[] }),
      coachId
        ? safeQuery(supabase.from("blocked_slots").select("lesson_date, start_time, duration_mins").eq("coach_id", coachId).eq("lesson_date", selected))
        : Promise.resolve({ data: [] as never[] }),
      coachId
        ? safeQuery(supabase.from("lesson_notes").select("booking_id, covered, practise").eq("pupil_id", pupil.id))
        : Promise.resolve({ data: [] as never[] }),
    ]);
  const credits = (creditsRes.data ?? []) as {
    id: number;
    package_name: string;
    lessons_total: number;
    lessons_used: number;
    duration_mins: number | null;
    expires_at: string | null;
    created_at: string | null;
  }[];
  const bookings = (bookingsRes.data ?? []) as BookingRow[];
  const payments = (paymentsRes.data ?? []) as {
    id: number;
    package_name: string;
    amount_pence: number;
    method: string;
    status: string;
    receipt_code: string;
    paid_at: string;
  }[];
  const availBySlot = new Map(
    ((availRes.data ?? []) as { slot_time: string; is_on: boolean }[]).map(
      (a) => [a.slot_time, a.is_on],
    ),
  );
  const blocked = (
    (blockedRes.data ?? []) as {
      start_time: string;
      duration_mins?: number | null;
    }[]
  ).map((b) => ({
    start_time: b.start_time,
    duration_mins: b.duration_mins ?? 60,
  }));
  // Slot states for the booking form, precomputed here so the client
  // form needs no booking helpers of its own. A slot with no
  // availability row is offered only if it is on by default
  // (09:00, 12:00, 15:00, 18:00) — the newer hours and all
  // half-hour starts begin off until the coach switches them on.
  // Overlap is by interval: a 10:00 60-minute lesson blocks 10:30,
  // a 10:00 30-minute lesson leaves it free.
  const slotOptions = computeSlotOptions({
    selectedIso: selected,
    avail: availBySlot,
    booked: bookings
      .filter((b) => b.status === "booked" && b.lesson_date === selected)
      .map((b) => ({
        start_time: b.start_time,
        duration_mins: b.duration_mins ?? 60,
      })),
    blocked,
  });
  // Same hardening as the queries above: a failed fetch must show
  // "No packages yet", not crash the page.
  const packages = coachId ? await visiblePackages(coachId).catch(() => []) : [];
  const notesByBooking: Record<number, { booking_id: number; covered: string; practise: string }> = {};
  for (const n of ((notesRes.data ?? []) as { booking_id: number; covered: string; practise: string }[])) {
    notesByBooking[n.booking_id] = n;
  }
  // Usable credits per pool — 30- and 60-minute credits are
  // separate pools. A pool the pupil never bought into is not
  // "low" — only pools they hold count towards the banner below.
  const left30 = poolCreditsLeft(credits, 30);
  const left60 = poolCreditsLeft(credits, 60);
  const has30 = credits.some((c) => (c.duration_mins ?? 60) === 30);
  const has60 = credits.some((c) => (c.duration_mins ?? 60) === 60);
  const low30 = has30 && left30 <= 1;
  const low60 = has60 && left60 <= 1;
  const upcoming = bookings.filter(
    (b) => b.status === "booked" && b.lesson_date >= todayIso,
  );
  const history = bookings.filter(
    (b) => !(b.status === "booked" && b.lesson_date >= todayIso),
  );
  // A lesson in the next 7 days opens the Upcoming box — otherwise
  // it starts collapsed like the other reference boxes.
  const hasLessonSoon = upcoming.some(
    (b) => b.lesson_date <= isoDay(new Date(Date.now() + 7 * 86400000)),
  );
  const poolSummaryParts: string[] = [];
  if (has60) poolSummaryParts.push(`${fmtCredits(left60)} 60-min`);
  if (has30) poolSummaryParts.push(`${fmtCredits(left30)} 30-min`);
  const creditsSummary =
    credits.length === 0
      ? "No credits yet"
      : `${poolSummaryParts.join(", ")} left`;
  const packagesSummary =
    packages.length === 0
      ? "No packages yet"
      : `from ${fmtPence(packages[0].price_pence)} — ${packages.length} package${packages.length === 1 ? "" : "s"}`;
  // Paid plan cancelled at period end — surfaced here as well as
  // on the dashboard, profile and plan page, not just in the inbox.
  const plan = await getPlanView().catch(() => null);
  const cancelsOn =
    plan?.subscription?.cancel_at_period_end
      ? (plan.subscription.current_period_end ?? null)
      : null;

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Bookings</h1>
          <p className="text-sm text-slate-500">
            Book a lesson with your coach — 30 or 60 minutes. A
            60-minute lesson uses one 60-minute credit; a 30-minute
            lesson uses one 30-minute credit, each from its own package.
          </p>
        </div>
        <Link href="/pupil" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {props.searchParams?.purchase === "success" ? (
        <p className="card border-masters-300 bg-masters-50 text-sm font-semibold text-masters-800">
          Payment complete — your lesson credits should now show below.
          If they don&apos;t appear within a minute, tell your coach
          (the receipt is on its way).
        </p>
      ) : null}
      {props.searchParams?.purchase === "cancelled" ? (
        <p className="card box-dark text-sm text-slate-600">
          Checkout was cancelled — no payment was taken. Pick a package
          below when you&apos;re ready.
        </p>
      ) : null}

      {cancelsOn ? (
        <p className="card border-amber-300 bg-amber-50 text-sm font-semibold text-amber-800">
          Paid until {fmtDayYear(cancelsOn)} — cancelled, no further payments.
          Your lesson credits still work until they run out or expire.
        </p>
      ) : null}

      {(low30 || low60) && credits.length > 0 ? (
        <p className="card border-amber-300 bg-amber-50 text-sm font-semibold text-amber-800">
          {low30 && left30 === 0 && low60 && left60 === 0
            ? "You are out of lesson credits — buy a package below to book again."
            : low30 && left30 === 0
              ? "You have no 30-minute credits left — buy a 30-minute package below to book 30-minute lessons."
              : low60 && left60 === 0
                ? "You have no 60-minute credits left — buy a package below to book 60-minute lessons."
                : low30 && low60
                  ? "You have 1 30-minute credit and 1 60-minute credit left — buy your next packages below so you can keep booking."
                  : low30
                    ? "You have 1 30-minute credit left — buy your next 30-minute package below so you can keep booking."
                    : "You have 1 60-minute credit left — buy your next package below so you can keep booking."}
        </p>
      ) : null}

      {!coachId ? (
        <section className="card box-dark space-y-3">
          <h2 className="font-semibold text-masters-800">Join your coach first</h2>
          <p className="text-sm text-slate-600">
            You need a coach before you can buy a package or book a
            lesson. Ask your coach for their invite code.
          </p>
          <Link href="/join" className="btn-primary">Join my coach</Link>
        </section>
      ) : (
        <>
          <SettingsSection
            title="My lesson credits"
            summary={creditsSummary}
            // The pupil cannot book without buying when a pool is
            // at 0–1, so the ledger starts open then.
            defaultOpen={low30 || low60}
          >
            {!credits.length ? (
              <p className="text-sm text-slate-500">
                No credits yet — buy a package below, then book.
              </p>
            ) : (
              <ul className="space-y-2">
                {credits.map((c) => {
                  const left = creditsLeft(c);
                  const expired =
                    c.expires_at && new Date(c.expires_at).getTime() <= Date.now();
                  return (
                    <li
                      key={c.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-masters-50 px-3 py-2"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {c.package_name} · {fmtLessonDuration(c.duration_mins ?? 60)} — {fmtCredits(left)} of {fmtCredits(c.lessons_total)} left
                        </p>
                        <p className="text-xs text-slate-500">
                          {c.created_at ? `Bought ${fmtDay(c.created_at.slice(0, 10))} · ` : ""}
                          {c.expires_at
                            ? expired
                              ? `Expired ${fmtDay(c.expires_at.slice(0, 10))}`
                              : `Runs out ${fmtDay(c.expires_at.slice(0, 10))}`
                            : "No expiry"}
                        </p>
                      </div>
                      {left <= 1 && !expired ? (
                        <span className="badge bg-amber-100 text-amber-800">
                          {left === 0 ? "Out of credits" : `Low — ${fmtCredits(left)} left`}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </SettingsSection>

          <SettingsSection title="Book a lesson" defaultOpen>
            <BookLessonForm
              selected={selected}
              selectedLabel={fmtDay(selected)}
              slots={slotOptions}
              left30={left30}
              left60={left60}
              bare
            >
              <DayPicker hrefBase="/pupil/bookings" days={days} selected={selected} />
            </BookLessonForm>
          </SettingsSection>

          <SettingsSection
            title="Buy a package"
            summary={packagesSummary}
            id="buy-package"
          >
            <p className="text-sm text-slate-600">
              Payments go through Stripe in test mode — no real card is
              charged. Use the test card 4242 4242 4242 4242.
            </p>
            {!packages.length ? (
              <p className="text-sm text-slate-500">
                No packages yet — your coach sets them up from Bookings.
              </p>
            ) : (
              <ul className="space-y-3">
                {packages.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {p.name} — {fmtPence(p.price_pence)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {`${p.lessons_count} × ${fmtLessonDuration(p.duration_mins ?? 60)} lesson credit${p.lessons_count > 1 ? "s" : ""} · credits last ${p.duration_days} days`}
                      </p>
                      {p.blurb ? (
                        <p className="mt-1 text-sm text-slate-600">{p.blurb}</p>
                      ) : null}
                    </div>
                    <ActionForm action={buyPackage} className="shrink-0">
                      <input type="hidden" name="package_id" value={p.id} />
                      <SubmitButton
                        className="rounded-full bg-masters-600 px-4 py-2 text-xs font-semibold text-white hover:bg-masters-700"
                        pendingLabel="Buying…"
                      >
                        Buy
                      </SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
          </SettingsSection>

          <SettingsSection
            title="Upcoming lessons"
            summary={`${upcoming.length} booked`}
            defaultOpen={hasLessonSoon}
          >
            <BookingLists
              bookings={bookings}
              names={{}}
              showNames={false}
              canComplete={false}
              todayIso={todayIso}
              notes={notesByBooking}
              noteMode="pupil"
              bare
              only="upcoming"
            />
          </SettingsSection>

          <SettingsSection
            title="History"
            summary={`${history.length} lesson${history.length === 1 ? "" : "s"}`}
          >
            {history.length ? (
              <BookingLists
                bookings={bookings}
                names={{}}
                showNames={false}
                canComplete={false}
                todayIso={todayIso}
                notes={notesByBooking}
                noteMode="pupil"
                bare
                only="history"
              />
            ) : (
              <p className="text-sm text-slate-500">No past lessons yet.</p>
            )}
          </SettingsSection>

          <SettingsSection
            title="My receipts"
            summary={`${payments.length} receipt${payments.length === 1 ? "" : "s"}`}
          >
            {!payments.length ? (
              <p className="text-sm text-slate-500">
                No payments yet. Your receipts will show here after you buy
                a package (Stripe test mode) or your coach records a manual
                payment.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {payments.map((pay) => (
                  <li key={pay.id} className="py-2">
                    <p className="text-sm font-semibold text-slate-900">
                      {pay.package_name} — {fmtPence(pay.amount_pence)}
                    </p>
                    <p className="text-xs text-slate-500">
                      Receipt {pay.receipt_code} · {pay.method} · {pay.status} ·{" "}
                      {fmtDay(pay.paid_at.slice(0, 10))}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </SettingsSection>
        </>
      )}
    </div>
  );
}
