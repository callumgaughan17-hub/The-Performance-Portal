export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { visiblePackages, buyPackage, bookLesson } from "@/app/actions-stage3";
import { DayPicker, BookingLists, type BookingRow } from "@/app/booking-ui";
import { SubmitButton } from "@/app/submit-button";
import {
  SLOT_TIMES,
  bookingDays,
  creditsLeft,
  creditUsable,
  fmtDay,
  fmtPence,
  fmtTime,
  isoDay,
  parseIsoDay,
} from "@/lib/booking";

/**
 * A Supabase query that never rejects — see the same helper in
 * src/app/coach/bookings/page.tsx. One failed fetch (network error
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
  if (session.profile.role !== "pupil") redirect("/coach/bookings");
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
  const [creditsRes, bookingsRes, paymentsRes, availRes, blockedRes] =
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
        ? safeQuery(supabase.from("blocked_slots").select("lesson_date, start_time").eq("coach_id", coachId).eq("lesson_date", selected))
        : Promise.resolve({ data: [] as never[] }),
    ]);
  const credits = (creditsRes.data ?? []) as {
    id: number;
    package_name: string;
    lessons_total: number;
    lessons_used: number;
    expires_at: string | null;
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
  const availOff = new Set(
    ((availRes.data ?? []) as { slot_time: string; is_on: boolean }[])
      .filter((a) => !a.is_on)
      .map((a) => a.slot_time),
  );
  const blocked = new Set(
    ((blockedRes.data ?? []) as { start_time: string }[]).map((b) => b.start_time),
  );
  const booked = new Set(
    bookings
      .filter((b) => b.status === "booked" && b.lesson_date === selected)
      .map((b) => b.start_time),
  );
  // Same hardening as the queries above: a failed fetch must show
  // "No packages yet", not crash the page.
  const packages = coachId ? await visiblePackages(coachId).catch(() => []) : [];
  const totalLeft = credits
    .filter((c) => creditUsable(c))
    .reduce((sum, c) => sum + creditsLeft(c), 0);

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Bookings</h1>
          <p className="text-sm text-slate-500">
            Book a 60-minute lesson with your coach. One lesson uses one
            package credit.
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
        <p className="card text-sm text-slate-600">
          Checkout was cancelled — no payment was taken. Pick a package
          below when you&apos;re ready.
        </p>
      ) : null}

      {!coachId ? (
        <section className="card space-y-3">
          <h2 className="font-semibold text-masters-800">Join your coach first</h2>
          <p className="text-sm text-slate-600">
            You need a coach before you can buy a package or book a
            lesson. Ask your coach for their invite code.
          </p>
          <Link href="/join" className="btn-primary">Join my coach</Link>
        </section>
      ) : (
        <>
          <section className="card space-y-2">
            <h2 className="font-semibold text-masters-800">My lesson credits</h2>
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
                          {c.package_name} — {left} of {c.lessons_total} left
                        </p>
                        <p className="text-xs text-slate-500">
                          {c.expires_at
                            ? expired
                              ? `Expired ${fmtDay(c.expires_at.slice(0, 10))}`
                              : `Runs out ${fmtDay(c.expires_at.slice(0, 10))}`
                            : "No expiry"}
                        </p>
                      </div>
                      {left <= 1 && !expired ? (
                        <span className="badge bg-amber-100 text-amber-800">
                          {left === 0 ? "Out of credits" : "Low — 1 left"}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {totalLeft <= 1 && credits.length > 0 ? (
              <p className="text-sm font-semibold text-amber-800">
                {totalLeft === 0
                  ? "You are out of lesson credits — buy a package below to book again."
                  : "You have 1 lesson credit left — buy your next package below so you can keep booking."}
              </p>
            ) : null}
          </section>

          <form action={bookLesson} className="card space-y-4">
            <h2 className="font-display text-xl text-masters-800">Book a lesson</h2>
            <DayPicker hrefBase="/pupil/bookings" days={days} selected={selected} />
            <input type="hidden" name="lesson_date" value={selected} />
            <fieldset>
              <legend className="label">
                Slots on {fmtDay(selected)} · 60 minutes
              </legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {SLOT_TIMES.map((t) => {
                  const isBooked = booked.has(t);
                  const isOff = availOff.has(t);
                  const isBlocked = blocked.has(t);
                  const disabled = isBooked || isOff || isBlocked;
                  const label = isBooked
                    ? "Booked"
                    : isBlocked
                      ? "Blocked"
                      : isOff
                        ? "Not offered"
                        : fmtTime(t);
                  return (
                    <label
                      key={t}
                      className="cursor-pointer"
                    >
                      <input
                        type="radio"
                        name="start_time"
                        value={t}
                        disabled={disabled}
                        required
                        className="peer sr-only"
                      />
                      <span
                        className={`flex items-center justify-center rounded-xl border px-3 py-3 text-sm font-semibold ${
                          disabled
                            ? "border-slate-200 bg-slate-50 text-slate-400"
                            : "border-masters-200 bg-white text-masters-700 hover:bg-masters-50 peer-checked:border-masters-600 peer-checked:bg-masters-600 peer-checked:text-white"
                        }`}
                      >
                        {label}
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Tap a free slot to select it, then book below. Greyed-out
                slots are already booked, blocked, or not offered that day.
              </p>
            </fieldset>
            <div>
              <label className="label" htmlFor="book-note">
                Lesson focus (optional)
              </label>
              <input
                id="book-note"
                name="note"
                className="input"
                placeholder="e.g. Work on wedge distance control"
              />
            </div>
            {totalLeft <= 0 ? (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
                You have no lesson credits — buy a package below first.
              </p>
            ) : null}
            <SubmitButton className="btn-primary" disabled={totalLeft <= 0} pendingLabel="Booking…">
              Book lesson — uses 1 credit
            </SubmitButton>
          </form>

          <section className="card space-y-3">
            <h2 className="font-display text-xl text-masters-800">Buy a package</h2>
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
                        {p.lessons_count} × 60-min lesson{p.lessons_count > 1 ? "s" : ""} · credits last{" "}
                        {p.duration_days} days
                      </p>
                      {p.blurb ? (
                        <p className="mt-1 text-sm text-slate-600">{p.blurb}</p>
                      ) : null}
                    </div>
                    <form action={buyPackage} className="shrink-0">
                      <input type="hidden" name="package_id" value={p.id} />
                      <SubmitButton
                        className="rounded-full bg-masters-600 px-4 py-2 text-xs font-semibold text-white hover:bg-masters-700"
                        pendingLabel="Buying…"
                      >
                        Buy
                      </SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <BookingLists
            bookings={bookings}
            names={{}}
            showNames={false}
            canComplete={false}
            todayIso={todayIso}
          />

          <section className="card space-y-2">
            <h2 className="font-semibold text-masters-800">My receipts</h2>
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
          </section>
        </>
      )}
    </div>
  );
}
