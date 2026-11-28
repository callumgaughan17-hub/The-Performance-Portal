"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import {
  SLOT_TIMES,
  bookingDays,
  creditUsable,
  fmtDay,
  fmtPence,
  fmtTime,
  isoDay,
  parseIsoDay,
} from "@/lib/booking";
import { getStripe, stripeNotConfiguredError, appUrl } from "@/lib/stripe";
import { createNotification, maybeNotifyLowCredits } from "@/lib/notify";
import { issuePaymentWithCredits } from "@/lib/payments";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function num(fd: FormData, key: string, fallback = 0): number {
  const v = Number(fd.get(key));
  return Number.isFinite(v) ? v : fallback;
}

async function requireCoach() {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    throw new Error("Only coaches can do that. Sign in as a coach first.");
  }
  return session;
}

type PackageRow = {
  id: number;
  coach_id: string | null;
  name: string;
  price_pence: number;
  lessons_count: number;
  duration_days: number;
  blurb: string;
  includes: string;
  active: boolean;
};

type CreditRow = {
  id: number;
  pupil_id: string;
  coach_id: string;
  package_name: string;
  lessons_total: number;
  lessons_used: number;
  expires_at: string | null;
  created_at: string;
};

/** Packages a pupil can buy: shared templates + their coach's own. */
export async function visiblePackages(
  coachId: string | null,
): Promise<PackageRow[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("lesson_packages")
    .select("*")
    .eq("active", true)
    .order("price_pence", { ascending: true });
  const all = (data ?? []) as PackageRow[];
  // A coach's own package with the same name overrides the shared one.
  const byName = new Map<string, PackageRow>();
  for (const p of all) {
    if (p.coach_id === null) byName.set(p.name, p);
  }
  for (const p of all) {
    if (coachId && p.coach_id === coachId) byName.set(p.name, p);
  }
  return [...byName.values()].sort((a, b) => a.price_pence - b.price_pence);
}

function pupilDisplay(p: { full_name: string | null; email: string }): string {
  return p.full_name ?? p.email;
}

/* ------------------------------------------------------------------ */
/* Pricing + packages (coach)                                          */
/* ------------------------------------------------------------------ */

/** Coach sets their single-lesson price (pence, e.g. 4500 = £45). */
export async function saveLessonPrice(fd: FormData) {
  const session = await requireCoach();
  const pence = Math.round(num(fd, "price_pence"));
  if (pence < 0 || pence > 100000) {
    throw new Error("Enter a single-lesson price between £0 and £1,000.");
  }
  const admin = createAdminClient();
  const { error } = await admin.from("coach_pricing").upsert({
    coach_id: session.userId,
    single_lesson_price_pence: pence,
    currency: "GBP",
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/coach/bookings");
  revalidatePath("/pupil/bookings");
}

/** Coach adds a package of their own, or edits one (package_id set). */
export async function savePackage(fd: FormData) {
  const session = await requireCoach();
  const name = str(fd, "name");
  const pricePence = Math.round(num(fd, "price_pence"));
  const lessonsCount = Math.round(num(fd, "lessons_count"));
  const durationDays = Math.round(num(fd, "duration_days", 30));
  if (!name) throw new Error("Give the package a name first.");
  if (pricePence < 0 || pricePence > 100000) {
    throw new Error("Enter a package price between £0 and £1,000.");
  }
  if (lessonsCount < 1 || lessonsCount > 52) {
    throw new Error("A package holds between 1 and 52 lessons.");
  }
  if (durationDays < 1 || durationDays > 365) {
    throw new Error("Credits should last between 1 and 365 days.");
  }
  const packageId = num(fd, "package_id");
  const admin = createAdminClient();
  const row = {
    coach_id: session.userId,
    name,
    price_pence: pricePence,
    lessons_count: lessonsCount,
    duration_days: durationDays,
    blurb: str(fd, "blurb"),
    includes: str(fd, "includes"),
    active: true,
  };
  if (packageId) {
    const { data: existing } = await admin
      .from("lesson_packages")
      .select("id, coach_id")
      .eq("id", packageId)
      .single();
    if (!existing || (existing as { coach_id: string }).coach_id !== session.userId) {
      throw new Error("That package is not yours to edit.");
    }
    const { error } = await admin
      .from("lesson_packages")
      .update(row)
      .eq("id", packageId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await admin.from("lesson_packages").insert(row);
    if (error) throw new Error(error.message);
  }
  revalidatePath("/coach/bookings");
  revalidatePath("/pupil/bookings");
}

/** Coach turns one of their own packages on/off. Shared templates
 * (coach_id null) cannot be switched off by one coach. */
export async function togglePackage(fd: FormData) {
  const session = await requireCoach();
  const packageId = num(fd, "package_id");
  const active = fd.get("active") === "on";
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("lesson_packages")
    .select("id, coach_id")
    .eq("id", packageId)
    .single();
  if (!existing || (existing as { coach_id: string }).coach_id !== session.userId) {
    throw new Error("That package is not yours to change.");
  }
  const { error } = await admin
    .from("lesson_packages")
    .update({ active })
    .eq("id", packageId);
  if (error) throw new Error(error.message);
  revalidatePath("/coach/bookings");
  revalidatePath("/pupil/bookings");
}

/* ------------------------------------------------------------------ */
/* Availability (coach)                                                */
/* ------------------------------------------------------------------ */

/** Coach saves one weekday's 7 slots (checkboxes slot_09:00 etc.). */
export async function saveAvailability(fd: FormData) {
  const session = await requireCoach();
  const weekday = num(fd, "weekday");
  if (weekday < 0 || weekday > 6) throw new Error("Pick a day of the week first.");
  const admin = createAdminClient();
  for (const slot of SLOT_TIMES) {
    const on = fd.get(`slot_${slot}`) === "on";
    const { error } = await admin.from("coach_availability").upsert(
      {
        coach_id: session.userId,
        weekday,
        slot_time: slot,
        is_on: on,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "coach_id,weekday,slot_time" },
    );
    if (error) throw new Error(error.message);
  }
  revalidatePath("/coach/bookings");
  revalidatePath("/pupil/bookings");
}

/** Coach blocks a one-off slot (away, holiday, etc.). */
export async function blockSlot(fd: FormData) {
  const session = await requireCoach();
  const date = str(fd, "lesson_date");
  const time = str(fd, "start_time");
  if (!parseIsoDay(date)) throw new Error("Pick a date to block.");
  if (!(SLOT_TIMES as readonly string[]).includes(time)) {
    throw new Error("Pick a valid slot time to block.");
  }
  const admin = createAdminClient();
  const { data: clash } = await admin
    .from("bookings")
    .select("id")
    .eq("coach_id", session.userId)
    .eq("lesson_date", date)
    .eq("start_time", time)
    .eq("status", "booked")
    .limit(1);
  if (clash?.length) {
    throw new Error(
      `That slot (${fmtDay(date)} at ${fmtTime(time)}) already has a lesson booked — cancel or move the lesson first.`,
    );
  }
  const { error } = await admin.from("blocked_slots").upsert(
    {
      coach_id: session.userId,
      lesson_date: date,
      start_time: time,
      reason: str(fd, "reason"),
    },
    { onConflict: "coach_id,lesson_date,start_time" },
  );
  if (error) throw new Error(error.message);
  revalidatePath("/coach/bookings");
  revalidatePath("/pupil/bookings");
}

/** Coach unblocks a one-off blocked slot. */
export async function unblockSlot(fd: FormData) {
  const session = await requireCoach();
  const date = str(fd, "lesson_date");
  const time = str(fd, "start_time");
  const admin = createAdminClient();
  const { error } = await admin
    .from("blocked_slots")
    .delete()
    .eq("coach_id", session.userId)
    .eq("lesson_date", date)
    .eq("start_time", time);
  if (error) throw new Error(error.message);
  revalidatePath("/coach/bookings");
  revalidatePath("/pupil/bookings");
}

/* ------------------------------------------------------------------ */
/* Booking                                                             */
/* ------------------------------------------------------------------ */

/** Earliest-expiring usable credit row for a pupil with this coach. */
async function usableCredit(
  admin: ReturnType<typeof createAdminClient>,
  pupilId: string,
  coachId: string,
): Promise<CreditRow | null> {
  const { data } = await admin
    .from("package_credits")
    .select("*")
    .eq("pupil_id", pupilId)
    .eq("coach_id", coachId)
    .order("expires_at", { ascending: true, nullsFirst: false });
  const rows = (data ?? []) as CreditRow[];
  return rows.find((c) => creditUsable(c)) ?? null;
}

/**
 * Book a lesson — pupil booking their own, or a coach booking for
 * one of their pupils. Uses 1 package credit. The partial unique
 * index on bookings (coach, date, time, status='booked') is the
 * final double-booking guard; the checks below give a friendly
 * error before the database has to.
 */
export async function bookLesson(fd: FormData) {
  const session = await getSessionProfile();
  if (!session) throw new Error("Sign in first.");
  const pupilId =
    session.profile.role === "coach" ? str(fd, "pupil_id") : session.userId;
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) throw new Error("That pupil is not one of yours.");
  const coachId = pupil.coach_id;
  if (!coachId) {
    throw new Error("Join your coach first (you need an invite code) before booking a lesson.");
  }
  if (session.profile.role === "coach" && coachId !== session.userId) {
    throw new Error("That pupil is not one of yours.");
  }
  const date = str(fd, "lesson_date");
  const time = str(fd, "start_time");
  const note = str(fd, "note");
  const day = parseIsoDay(date);
  if (!day) throw new Error("Pick a date for the lesson.");
  if (!(SLOT_TIMES as readonly string[]).includes(time)) {
    throw new Error("Pick one of the lesson slots (09:00–18:00).");
  }
  const allowed = bookingDays().map((d) => d.iso);
  if (!allowed.includes(date)) {
    throw new Error("Lessons can only be booked up to 14 days ahead. Pick a day in the next two weeks.");
  }
  const admin = createAdminClient();
  // Weekly availability: a row saying off means the slot is not offered.
  const { data: avail } = await admin
    .from("coach_availability")
    .select("is_on")
    .eq("coach_id", coachId)
    .eq("weekday", day.getDay())
    .eq("slot_time", time)
    .single();
  if (avail && (avail as { is_on: boolean }).is_on === false) {
    throw new Error(
      `Your coach does not offer the ${fmtTime(time)} slot on ${fmtDay(date)}s. Pick another slot.`,
    );
  }
  // One-off block?
  const { data: blocked } = await admin
    .from("blocked_slots")
    .select("id")
    .eq("coach_id", coachId)
    .eq("lesson_date", date)
    .eq("start_time", time)
    .limit(1);
  if (blocked?.length) {
    throw new Error(`That slot (${fmtDay(date)} at ${fmtTime(time)}) is blocked — your coach is away. Pick another slot.`);
  }
  // Already booked?
  const { data: clash } = await admin
    .from("bookings")
    .select("id")
    .eq("coach_id", coachId)
    .eq("lesson_date", date)
    .eq("start_time", time)
    .eq("status", "booked")
    .limit(1);
  if (clash?.length) {
    throw new Error(`That slot (${fmtDay(date)} at ${fmtTime(time)}) is already booked. Pick another slot.`);
  }
  // Credits: need at least 1 left on a usable (unexpired) row.
  const credit = await usableCredit(admin, pupil.id, coachId);
  if (!credit) {
    throw new Error(
      "No lesson credits left — buy a package first (Single Lesson £45, 5-Lesson Block £199, or Monthly Coaching £99), then book.",
    );
  }
  // Spend the credit: one update, guarded so it cannot go below 0
  // or past the row's total.
  const { data: spent } = await admin
    .from("package_credits")
    .update({ lessons_used: credit.lessons_used + 1 })
    .eq("id", credit.id)
    .lt("lessons_used", credit.lessons_total)
    .select("id");
  if (!spent?.length) {
    throw new Error("That credit was just used by another booking. Try again.");
  }
  const { data: booking, error } = await admin
    .from("bookings")
    .insert({
      pupil_id: pupil.id,
      coach_id: coachId,
      lesson_date: date,
      start_time: time,
      duration_mins: 60,
      status: "booked",
      note,
      package_credit_id: credit.id,
    })
    .select("id")
    .single();
  if (error || !booking) {
    // Give the credit back — the booking did not happen.
    await admin
      .from("package_credits")
      .update({ lessons_used: credit.lessons_used })
      .eq("id", credit.id);
    if (error?.message?.includes("bookings_no_double_booking_idx")) {
      throw new Error(`That slot (${fmtDay(date)} at ${fmtTime(time)}) was just booked by someone else. Pick another slot.`);
    }
    throw new Error(error?.message ?? "Could not book that lesson. Try again.");
  }
  const bookingId = (booking as { id: number }).id;
  const who = pupilDisplay(pupil);
  const when = `${fmtDay(date)} at ${fmtTime(time)}`;
  await createNotification({
    coachId,
    pupilId: pupil.id,
    recipientRole: "pupil",
    kind: "booking_made",
    title: `Lesson booked — ${when}`,
    body: `Your 60-minute lesson with your coach is booked for ${when}.${note ? ` Lesson focus: ${note}` : ""} It used 1 package credit.`,
    bookingId,
  });
  await createNotification({
    coachId,
    pupilId: pupil.id,
    recipientRole: "coach",
    kind: "booking_made",
    title: `New booking — ${who}, ${when}`,
    body: `${who} booked a 60-minute lesson for ${when}.${note ? ` Lesson focus: ${note}` : ""}`,
    bookingId,
  });
  await maybeNotifyLowCredits({ coachId, pupilId: pupil.id, pupilName: who });
  revalidatePath("/coach/bookings");
  revalidatePath("/pupil/bookings");
}

/**
 * Cancel a booked lesson — pupil cancelling their own, or the coach.
 * Returns the credit (lessons_used - 1, never below 0).
 */
export async function cancelBooking(fd: FormData) {
  const session = await getSessionProfile();
  if (!session) throw new Error("Sign in first.");
  const bookingId = num(fd, "booking_id");
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("*")
    .eq("id", bookingId)
    .single();
  if (!booking) throw new Error("That booking was not found.");
  const b = booking as {
    id: number;
    pupil_id: string;
    coach_id: string;
    lesson_date: string;
    start_time: string;
    status: string;
    package_credit_id: number | null;
  };
  const pupil = await getScopedPupil(b.pupil_id, session);
  if (!pupil) throw new Error("That booking is not yours to cancel.");
  if (b.status !== "booked") {
    throw new Error(`That lesson is already ${b.status} — it cannot be cancelled.`);
  }
  const { error } = await admin
    .from("bookings")
    .update({ status: "cancelled" })
    .eq("id", bookingId);
  if (error) throw new Error(error.message);
  // Refund the credit to the exact row the booking used.
  if (b.package_credit_id) {
    const { data: credit } = await admin
      .from("package_credits")
      .select("lessons_used")
      .eq("id", b.package_credit_id)
      .single();
    if (credit) {
      const used = (credit as { lessons_used: number }).lessons_used;
      await admin
        .from("package_credits")
        .update({ lessons_used: Math.max(0, used - 1) })
        .eq("id", b.package_credit_id);
    }
  }
  const who = pupilDisplay(pupil);
  const when = `${fmtDay(b.lesson_date)} at ${fmtTime(b.start_time)}`;
  await createNotification({
    coachId: b.coach_id,
    pupilId: b.pupil_id,
    recipientRole: "pupil",
    kind: "booking_cancelled",
    title: `Lesson cancelled — ${when}`,
    body: `Your lesson on ${when} was cancelled. Your package credit has been returned.`,
    bookingId,
  });
  await createNotification({
    coachId: b.coach_id,
    pupilId: b.pupil_id,
    recipientRole: "coach",
    kind: "booking_cancelled",
    title: `Booking cancelled — ${who}, ${when}`,
    body: `${who}'s lesson on ${when} was cancelled. Their package credit has been returned.`,
    bookingId,
  });
  revalidatePath("/coach/bookings");
  revalidatePath("/pupil/bookings");
}

/** Coach marks a booked lesson as done (completed). */
export async function completeBooking(fd: FormData) {
  const session = await requireCoach();
  const bookingId = num(fd, "booking_id");
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("id, coach_id, status")
    .eq("id", bookingId)
    .single();
  if (!booking || (booking as { coach_id: string }).coach_id !== session.userId) {
    throw new Error("That booking is not one of yours.");
  }
  if ((booking as { status: string }).status !== "booked") {
    throw new Error("Only a booked lesson can be marked done.");
  }
  const { error } = await admin
    .from("bookings")
    .update({ status: "completed" })
    .eq("id", bookingId);
  if (error) throw new Error(error.message);
  revalidatePath("/coach/bookings");
  revalidatePath("/pupil/bookings");
}

/* ------------------------------------------------------------------ */
/* Payments — Stripe Checkout (test mode) + manual/offline             */
/* ------------------------------------------------------------------ */

/**
 * Pupil buys a package via Stripe Checkout (TEST MODE ONLY).
 * Creates the Checkout Session and redirects the pupil to Stripe.
 * The credits are only granted by the webhook after Stripe confirms
 * payment — buying never grants credits directly. Refuses with a
 * plain-English error when no Stripe test key is configured.
 */
export async function buyPackage(fd: FormData) {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") {
    throw new Error("Only pupils buy packages. Sign in as a pupil first.");
  }
  const pupil = session.profile;
  if (!pupil.coach_id) {
    throw new Error("Join your coach first (you need an invite code) before buying a package.");
  }
  const packageId = num(fd, "package_id");
  const packages = await visiblePackages(pupil.coach_id);
  const pkg = packages.find((p) => p.id === packageId);
  if (!pkg) throw new Error("That package was not found.");
  const stripe = getStripe();
  if (!stripe) throw stripeNotConfiguredError();
  const base = appUrl();
  const checkout = await stripe.checkout.sessions.create({
    mode: "payment",
    currency: "gbp",
    line_items: [
      {
        price_data: {
          currency: "gbp",
          unit_amount: pkg.price_pence,
          product_data: {
            name: `The Performance Portal — ${pkg.name}`,
            description: pkg.blurb || `${pkg.lessons_count} × 60-minute lesson(s)`,
          },
        },
        quantity: 1,
      },
    ],
    metadata: {
      pupil_id: pupil.id,
      coach_id: pupil.coach_id,
      package_id: String(pkg.id),
    },
    success_url: `${base}/pupil/bookings?purchase=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/pupil/bookings?purchase=cancelled`,
  });
  if (!checkout.url) {
    throw new Error("Stripe did not return a checkout page. Try again — no payment was taken.");
  }
  redirect(checkout.url);
}

/**
 * Coach records a manual/offline payment (cash or bank transfer) for
 * one of their pupils. Clearly labelled 'Manual (cash/bank)' on the
 * receipt — this is the real equivalent of the prototype's demo
 * payments. Grants the package credits straight away (no Stripe).
 */
export async function recordManualPayment(fd: FormData) {
  const session = await requireCoach();
  const pupilId = str(fd, "pupil_id");
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) throw new Error("That pupil is not one of yours.");
  const packageId = num(fd, "package_id");
  const packages = await visiblePackages(session.userId);
  const pkg = packages.find((p) => p.id === packageId);
  if (!pkg) throw new Error("Pick a package for this payment.");
  // Optional override (e.g. a discount) — otherwise the package price.
  const overrideRaw = str(fd, "amount_pence");
  const amountPence =
    overrideRaw === "" ? pkg.price_pence : Math.round(Number(overrideRaw));
  if (!Number.isFinite(amountPence) || amountPence < 0 || amountPence > 100000) {
    throw new Error("Enter an amount between £0 and £1,000.");
  }
  const admin = createAdminClient();
  const issued = await issuePaymentWithCredits(admin, {
    pupilId: pupil.id,
    coachId: session.userId,
    packageName: pkg.name,
    lessonsCount: pkg.lessons_count,
    durationDays: pkg.duration_days,
    amountPence,
    method: "Manual (cash/bank)",
  });
  const who = pupilDisplay(pupil);
  await createNotification({
    coachId: session.userId,
    pupilId: pupil.id,
    recipientRole: "pupil",
    kind: "payment_receipt",
    title: `Payment received — ${pkg.name} (${fmtPence(amountPence)})`,
    body:
      `Your coach recorded a manual payment of ${fmtPence(amountPence)} for ${pkg.name}. ` +
      `Receipt ${issued.receiptCode}. ${pkg.lessons_count} lesson credit(s) added, valid until ${fmtDay(isoDay(new Date(issued.expiresAt)))}.`,
    paymentId: issued.paymentId,
  });
  await createNotification({
    coachId: session.userId,
    pupilId: pupil.id,
    recipientRole: "coach",
    kind: "payment_receipt",
    title: `Manual payment recorded — ${who}, ${pkg.name} (${fmtPence(amountPence)})`,
    body: `You recorded a manual (cash/bank) payment of ${fmtPence(amountPence)} for ${who} — ${pkg.name}. Receipt ${issued.receiptCode}.`,
    paymentId: issued.paymentId,
  });
  revalidatePath("/coach/bookings");
  revalidatePath("/pupil/bookings");
}
