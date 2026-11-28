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
  bookLesson,
  recordManualPayment,
} from "@/app/actions-stage3";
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

/** Coach bookings — book for pupils, availability, pricing, packages, receipts. */
export default async function CoachBookingsPage(props: {
  searchParams?: { date?: string };
}) {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  if (session.profile.role !== "coach") redirect("/pupil/bookings");
  const coachId = session.userId;

  const days = bookingDays();
  const selected =
    props.searchParams?.date && days.some((d) => d.iso === props.searchParams?.date)
      ? props.searchParams.date
      : days[0].iso;
  const selectedDay = parseIsoDay(selected) ?? new Date();
  const weekday = selectedDay.getDay();
  const todayIso = isoDay(new Date());

  const supabase = createClient();
  const [pupilsRes, bookingsRes, paymentsRes, availRes, blockedRes, pricingRes, packagesRes, creditsRes] =
    await Promise.all([
      safeQuery(supabase.from("profiles").select("id, full_name, email").eq("coach_id", coachId).eq("role", "pupil").order("created_at", { ascending: true })),
      safeQuery(supabase.from("bookings").select("*").eq("coach_id", coachId).order("lesson_date", { ascending: true }).order("start_time", { ascending: true })),
      safeQuery(supabase.from("payments").select("*").eq("coach_id", coachId).order("paid_at", { ascending: false }).limit(20)),
      safeQuery(supabase.from("coach_availability").select("weekday, slot_time, is_on").eq("coach_id", coachId)),
      safeQuery(supabase.from("blocked_slots").select("*").eq("coach_id", coachId).gte("lesson_date", todayIso).order("lesson_date", { ascending: true })),
      safeQuery(supabase.from("coach_pricing").select("single_lesson_price_pence").eq("coach_id", coachId).single()),
      safeQuery(supabase.from("lesson_packages").select("*").or(`coach_id.is.null,coach_id.eq.${coachId}`).order("price_pence", { ascending: true })),
      safeQuery(supabase.from("package_credits").select("*").eq("coach_id", coachId)),
    ]);
  const pupils = (pupilsRes.data ?? []) as { id: string; full_name: string | null; email: string }[];
  const bookings = (bookingsRes.data ?? []) as BookingRow[];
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
    reason: string;
  }[];
  const singlePrice =
    (pricingRes.data as { single_lesson_price_pence: number } | null)
      ?.single_lesson_price_pence ?? 4500;
  const packages = (packagesRes.data ?? []) as {
    id: number;
    coach_id: string | null;
    name: string;
    price_pence: number;
    lessons_count: number;
    duration_days: number;
    blurb: string;
    includes: string;
    active: boolean;
  }[];
  const credits = (creditsRes.data ?? []) as {
    id: number;
    pupil_id: string;
    package_name: string;
    lessons_total: number;
    lessons_used: number;
    expires_at: string | null;
  }[];

  const names: Record<string, string> = {};
  for (const p of pupils) names[p.id] = p.full_name ?? p.email;

  const availOff = new Set(
    availRows.filter((a) => !a.is_on).map((a) => `${a.weekday}:${a.slot_time}`),
  );
  const blockedToday = new Set(
    blockedSlots.filter((b) => b.lesson_date === selected).map((b) => b.start_time),
  );
  const bookedToday = new Set(
    bookings
      .filter((b) => b.status === "booked" && b.lesson_date === selected)
      .map((b) => b.start_time),
  );
  // Low credits: pupils with 1 or fewer usable credits left in total.
  const lowCreditPupils = pupils
    .map((p) => {
      const left = credits
        .filter((c) => c.pupil_id === p.id && creditUsable(c))
        .reduce((sum, c) => sum + creditsLeft(c), 0);
      return { pupil: p, left };
    })
    .filter((x) => x.left <= 1);

  return (
    <div className="space-y-5">
      <section className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-masters-800">Bookings</h1>
          <p className="text-sm text-slate-500">
            Book lessons, set your availability and prices, and see
            payments and receipts.
          </p>
        </div>
        <Link href="/coach" className="text-sm font-semibold text-masters-700 underline">
          ← Dashboard
        </Link>
      </section>

      {lowCreditPupils.length > 0 ? (
        <section className="card space-y-1 border-amber-200 bg-amber-50">
          <h2 className="font-semibold text-amber-800">Low on lesson credits</h2>
          {lowCreditPupils.map(({ pupil, left }) => (
            <p key={pupil.id} className="text-sm text-amber-800">
              {pupil.full_name ?? pupil.email} —{" "}
              {left === 0 ? "out of credits" : "1 credit left"}.
            </p>
          ))}
        </section>
      ) : null}

      {pupils.length > 0 ? (
        <form action={bookLesson} className="card space-y-4">
          <h2 className="font-display text-xl text-masters-800">Book a lesson</h2>
          <div>
            <label className="label" htmlFor="book-pupil">Pupil</label>
            <select id="book-pupil" name="pupil_id" className="input" required>
              {pupils.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name ?? p.email}
                </option>
              ))}
            </select>
          </div>
          <DayPicker hrefBase="/coach/bookings" days={days} selected={selected} />
          <input type="hidden" name="lesson_date" value={selected} />
          <fieldset>
            <legend className="label">
              Slots on {fmtDay(selected)} · 60 minutes
            </legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {SLOT_TIMES.map((t) => {
                const isBooked = bookedToday.has(t);
                const isOff = availOff.has(`${weekday}:${t}`);
                const isBlocked = blockedToday.has(t);
                const disabled = isBooked || isOff || isBlocked;
                const label = isBooked
                  ? "Booked"
                  : isBlocked
                    ? "Blocked"
                    : isOff
                      ? "Not offered"
                      : fmtTime(t);
                return (
                  <label key={t} className="cursor-pointer">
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
          </fieldset>
          <div>
            <label className="label" htmlFor="book-note">Lesson focus (optional)</label>
            <input id="book-note" name="note" className="input" placeholder="e.g. Work on wedge distance control" />
          </div>
          <p className="text-xs text-slate-500">
            Booking uses 1 of the pupil&apos;s package credits. Cancelling
            returns the credit.
          </p>
          <SubmitButton className="btn-primary" pendingLabel="Booking…">
            Book lesson — uses 1 credit
          </SubmitButton>
        </form>
      ) : (
        <p className="card text-sm text-slate-500">
          No pupils yet — share your invite code from the dashboard and
          they&apos;ll appear here.
        </p>
      )}

      <BookingLists
        bookings={bookings}
        names={names}
        showNames
        canComplete
        todayIso={todayIso}
      />

      <section className="card space-y-4">
        <h2 className="font-display text-xl text-masters-800">Weekly availability</h2>
        <p className="text-sm text-slate-600">
          Tick the slots you offer each day. Unticked slots can&apos;t be
          booked. If you never change anything, all 7 slots are on every
          day.
        </p>
        {WEEKDAYS.map((wd) => (
          <form key={wd.n} action={saveAvailability} className="rounded-xl border border-slate-200 p-3">
            <input type="hidden" name="weekday" value={wd.n} />
            <p className="mb-2 text-sm font-semibold text-slate-900">{wd.label}</p>
            <div className="flex flex-wrap gap-2">
              {SLOT_TIMES.map((t) => {
                const off = availOff.has(`${wd.n}:${t}`);
                return (
                  <label
                    key={t}
                    className="flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    <input type="checkbox" name={`slot_${t}`} defaultChecked={!off} />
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
          </form>
        ))}

        <div className="rounded-xl border border-slate-200 p-3">
          <p className="mb-2 text-sm font-semibold text-slate-900">Block a one-off slot</p>
          <form action={blockSlot} className="space-y-2">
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
          </form>
          {blockedSlots.length > 0 ? (
            <ul className="mt-3 space-y-1">
              {blockedSlots.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>
                    {fmtDay(b.lesson_date)} at {fmtTime(b.start_time)}
                    {b.reason ? ` — ${b.reason}` : ""}
                  </span>
                  <form action={unblockSlot}>
                    <input type="hidden" name="lesson_date" value={b.lesson_date} />
                    <input type="hidden" name="start_time" value={b.start_time} />
                    <SubmitButton
                      className="text-xs font-semibold text-masters-700 underline"
                      pendingLabel="Unblocking…"
                    >
                      Unblock
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </section>

      <section className="card space-y-4">
        <h2 className="font-display text-xl text-masters-800">Pricing &amp; packages</h2>
        <form action={saveLessonPrice} className="space-y-2">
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
        </form>

        <div>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Packages pupils can buy</h3>
          {!packages.length ? (
            <p className="text-sm text-slate-500">
              No packages — run supabase/schema-stage3.sql, which seeds the
              3 defaults (Single Lesson £45, 5-Lesson Block £199, Monthly
              Coaching £99).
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
                      {p.lessons_count} × 60-min lesson{p.lessons_count > 1 ? "s" : ""} · credits last {p.duration_days} days
                      {!p.active ? " · Hidden from pupils" : ""}
                    </p>
                    {p.blurb ? <p className="mt-1 text-sm text-slate-600">{p.blurb}</p> : null}
                  </div>
                  {p.coach_id !== null ? (
                    <form action={togglePackage} className="shrink-0">
                      <input type="hidden" name="package_id" value={p.id} />
                      <input type="hidden" name="active" value={p.active ? "" : "on"} />
                      <SubmitButton
                        className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700"
                        pendingLabel={p.active ? "Hiding…" : "Showing…"}
                      >
                        {p.active ? "Hide" : "Show"}
                      </SubmitButton>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>

        <form action={savePackage} className="space-y-3 rounded-xl border border-slate-200 p-3">
          <h3 className="text-sm font-semibold text-slate-900">Add your own package</h3>
          <div>
            <label className="label" htmlFor="pkg-name">Name</label>
            <input id="pkg-name" name="name" className="input" required placeholder="e.g. Summer Block" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="label" htmlFor="pkg-price">Price (pence)</label>
              <input id="pkg-price" name="price_pence" type="number" min={0} step={100} className="input" required placeholder="19900" />
            </div>
            <div>
              <label className="label" htmlFor="pkg-lessons">Lessons</label>
              <input id="pkg-lessons" name="lessons_count" type="number" min={1} max={52} className="input" required placeholder="5" />
            </div>
            <div>
              <label className="label" htmlFor="pkg-days">Lasts (days)</label>
              <input id="pkg-days" name="duration_days" type="number" min={1} max={365} defaultValue={90} className="input" required />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="pkg-blurb">Short description</label>
            <input id="pkg-blurb" name="blurb" className="input" placeholder="e.g. Five lessons to sharpen up for summer" />
          </div>
          <SubmitButton className="btn-primary" pendingLabel="Adding package…">
            Add package
          </SubmitButton>
        </form>
      </section>

      {pupils.length > 0 && packages.length > 0 ? (
        <form action={recordManualPayment} className="card space-y-3">
          <h2 className="font-display text-xl text-masters-800">Record a manual payment</h2>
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
        </form>
      ) : null}

      <section className="card space-y-2">
        <h2 className="font-semibold text-masters-800">Receipts (latest 20)</h2>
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
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
