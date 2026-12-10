"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile, getScopedPupil } from "@/lib/stage2";
import {
  SLOT_TIMES,
  bookingDays,
  creditsLeft,
  creditUsable,
  DAY_END_MINUTES,
  fmtDay,
  fmtLessonDuration,
  fmtPence,
  fmtTime,
  intervalsOverlap,
  isoDay,
  minutesOfTime,
  parseIsoDay,
  poolCreditsLeft,
  slotOnByDefault,
  slotHasPassed,
} from "@/lib/booking";
import { getStripe, stripeNotConfiguredError, appUrl } from "@/lib/stripe";
import {
  getCoachStripeStatus,
  coachPaymentsNotReadyMessage,
} from "@/lib/stripe-connect";
import { createNotification, maybeNotifyLowCredits } from "@/lib/notify";
import { issuePaymentWithCredits } from "@/lib/payments";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";

/**
 * Stage 11 — every user-facing action in this file returns a result
 * object instead of throwing, so a validation failure, a clash, or
 * no credits shows inline on the page (via useFormState) instead of
 * crashing it with Next.js "Application error". Only redirect()
 * (Stripe checkout) still throws, as Next.js requires.
 */
export type Stage3Result = {
  ok: boolean;
  error?: string;
};

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function num(fd: FormData, key: string, fallback = 0): number {
  const v = Number(fd.get(key));
  return Number.isFinite(v) ? v : fallback;
}

/** The signed-in coach, or null when not signed in as a coach. */
async function requireCoach() {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") return null;
  return session;
}

/** Shared "not a coach" result for the coach-only actions below. */
function notCoach(): Stage3Result {
  return {
    ok: false,
    error: "Only coaches can do that. Sign in as a coach first.",
  };
}

type PackageRow = {
  id: number;
  coach_id: string | null;
  name: string;
  price_pence: number;
  lessons_count: number;
  duration_days: number;
  /** Lesson length the package buys (30 or 60 minutes). Rows
   *  written before the separate 30-minute packages existed have
   *  no duration_mins and are 60-minute. */
  duration_mins: number | null;
  blurb: string;
  includes: string;
  active: boolean;
};

/** A package's lesson length — 30 or 60 minutes, defaulting to 60. */
function pkgDuration(p: { duration_mins?: number | null }): number {
  return p.duration_mins === 30 ? 30 : 60;
}

type CreditRow = {
  id: number;
  pupil_id: string;
  coach_id: string;
  package_name: string;
  lessons_total: number;
  lessons_used: number;
  /** Which pool this credit belongs to (30- or 60-minute). Rows
   *  written before the separate pools existed have no
   *  duration_mins and are 60-minute. */
  duration_mins: number | null;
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
export async function saveLessonPrice(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  // Coach billing — a frozen (read-only) coach cannot write.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) return { ok: false, error: COACH_FROZEN_MESSAGE };
  const pence = Math.round(num(fd, "price_pence"));
  if (pence < 0 || pence > 100000) {
    return {
      ok: false,
      error: "Enter a single-lesson price between £0 and £1,000.",
    };
  }
  const admin = createAdminClient();
  const { error } = await admin.from("coach_pricing").upsert({
    coach_id: session.userId,
    single_lesson_price_pence: pence,
    currency: "GBP",
    updated_at: new Date().toISOString(),
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/coach/diary");
  revalidatePath("/coach/settings");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/** Coach adds a package of their own, or edits one (package_id set). */
export async function savePackage(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  // Coach billing — a frozen (read-only) coach cannot write.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) return { ok: false, error: COACH_FROZEN_MESSAGE };
  const name = str(fd, "name");
  const pricePence = Math.round(num(fd, "price_pence"));
  const lessonsCount = Math.round(num(fd, "lessons_count"));
  const durationDays = Math.round(num(fd, "duration_days", 30));
  const durationMinsRaw = Math.round(num(fd, "duration_mins", 60));
  if (!name) return { ok: false, error: "Give the package a name first." };
  if (durationMinsRaw !== 30 && durationMinsRaw !== 60) {
    return { ok: false, error: "A package is for 30- or 60-minute lessons." };
  }
  if (pricePence < 0 || pricePence > 100000) {
    return {
      ok: false,
      error: "Enter a package price between £0 and £1,000.",
    };
  }
  if (lessonsCount < 1 || lessonsCount > 52) {
    return { ok: false, error: "A package holds between 1 and 52 lessons." };
  }
  if (durationDays < 1 || durationDays > 365) {
    return {
      ok: false,
      error: "Credits should last between 1 and 365 days.",
    };
  }
  const packageId = num(fd, "package_id");
  const admin = createAdminClient();
  const row = {
    coach_id: session.userId,
    name,
    price_pence: pricePence,
    lessons_count: lessonsCount,
    duration_days: durationDays,
    duration_mins: durationMinsRaw,
    blurb: str(fd, "blurb"),
    includes: str(fd, "includes"),
    active: true,
  };
  if (packageId) {
    const { data: existing } = await admin
      .from("lesson_packages")
      .select("id, coach_id, name")
      .eq("id", packageId)
      .single();
    if (!existing) {
      return { ok: false, error: "That package was not found." };
    }
    const existingCoach = (existing as { coach_id: string | null }).coach_id;
    if (existingCoach === null) {
      // Shared template: saving creates (or updates) the coach's own
      // copy — the shared one stays untouched for other coaches.
      const { data: own } = await admin
        .from("lesson_packages")
        .select("id")
        .eq("coach_id", session.userId)
        .eq("name", (existing as { name: string }).name)
        .limit(1);
      if (own?.length) {
        const { error } = await admin
          .from("lesson_packages")
          .update(row)
          .eq("id", (own[0] as { id: number }).id);
        if (error) return { ok: false, error: error.message };
      } else {
        const { error } = await admin.from("lesson_packages").insert(row);
        if (error) return { ok: false, error: error.message };
      }
    } else {
      if (existingCoach !== session.userId) {
        return { ok: false, error: "That package is not yours to edit." };
      }
      const { error } = await admin
        .from("lesson_packages")
        .update(row)
        .eq("id", packageId);
      if (error) return { ok: false, error: error.message };
    }
  } else {
    const { error } = await admin.from("lesson_packages").insert(row);
    if (error) return { ok: false, error: error.message };
  }
  revalidatePath("/coach/diary");
  revalidatePath("/coach/settings");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/** Coach turns a package on/off. Their own packages flip as before.
 * Hiding a shared template inserts a coach-owned shadow row (same
 * values, inactive) — that coach's pupils stop seeing it, other
 * coaches are unaffected. Showing a hidden package flips its own
 * row back on. */
export async function togglePackage(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  // Coach billing — a frozen (read-only) coach cannot write.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) return { ok: false, error: COACH_FROZEN_MESSAGE };
  const packageId = num(fd, "package_id");
  const active = fd.get("active") === "on";
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("lesson_packages")
    .select("*")
    .eq("id", packageId)
    .single();
  if (!existing) {
    return { ok: false, error: "That package was not found." };
  }
  const row = existing as PackageRow;
  if (row.coach_id === null) {
    if (active) {
      return { ok: false, error: "Shared packages are always on — hide them instead." };
    }
    const { data: own } = await admin
      .from("lesson_packages")
      .select("id")
      .eq("coach_id", session.userId)
      .eq("name", row.name)
      .limit(1);
    if (own?.length) {
      return { ok: false, error: "You already have your own version of this package." };
    }
    const { error } = await admin.from("lesson_packages").insert({
      coach_id: session.userId,
      name: row.name,
      price_pence: row.price_pence,
      lessons_count: row.lessons_count,
      duration_days: row.duration_days,
      duration_mins: row.duration_mins ?? 60,
      blurb: row.blurb,
      includes: row.includes,
      active: false,
    });
    if (error) return { ok: false, error: error.message };
  } else {
    if (row.coach_id !== session.userId) {
      return { ok: false, error: "That package is not yours to change." };
    }
    const { error } = await admin
      .from("lesson_packages")
      .update({ active })
      .eq("id", packageId);
    if (error) return { ok: false, error: error.message };
  }
  revalidatePath("/coach/diary");
  revalidatePath("/coach/settings");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/** Coach removes one of their own packages. Refused while any pupil
 * still holds live (unexpired, partly unused) credits from it — they
 * paid for those lessons. Removing a package that replaced a shared
 * template brings the shared one back for that coach's pupils;
 * removing a package of their own deletes it outright. Bookings and
 * past receipts are untouched (they point at credits, not packages). */
export async function deletePackage(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  // Coach billing — a frozen (read-only) coach cannot write.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) return { ok: false, error: COACH_FROZEN_MESSAGE };
  const packageId = num(fd, "package_id");
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("lesson_packages")
    .select("id, coach_id, name, duration_mins")
    .eq("id", packageId)
    .single();
  if (!existing || (existing as { coach_id: string | null }).coach_id !== session.userId) {
    return { ok: false, error: "That package is not yours to remove." };
  }
  const name = (existing as { name: string }).name;
  const pkgDur = pkgDuration(existing as { duration_mins: number | null });
  const { data: credits } = await admin
    .from("package_credits")
    .select("lessons_total, lessons_used, expires_at, duration_mins")
    .eq("coach_id", session.userId)
    .eq("package_name", name);
  const now = new Date();
  const live = (
    (credits ?? []) as {
      lessons_used: number;
      lessons_total: number;
      expires_at: string | null;
      duration_mins: number | null;
    }[]
  ).some(
    (c) =>
      (c.duration_mins ?? 60) === pkgDur &&
      c.lessons_used < c.lessons_total &&
      (!c.expires_at || new Date(c.expires_at) > now),
  );
  if (live) {
    return {
      ok: false,
      error:
        "A pupil still has unused lessons on this package — it can't be removed until those are used or expire.",
    };
  }
  const { error } = await admin
    .from("lesson_packages")
    .delete()
    .eq("id", packageId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/coach/diary");
  revalidatePath("/coach/settings");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Availability (coach)                                                */
/* ------------------------------------------------------------------ */

/** Coach saves one weekday's 12 slots (checkboxes slot_08:00 etc.). */
export async function saveAvailability(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  // Coach billing — a frozen (read-only) coach cannot write.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) return { ok: false, error: COACH_FROZEN_MESSAGE };
  const weekday = num(fd, "weekday");
  if (weekday < 0 || weekday > 6) {
    return { ok: false, error: "Pick a day of the week first." };
  }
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
    if (error) return { ok: false, error: error.message };
  }
  revalidatePath("/coach/diary");
  revalidatePath("/coach/settings");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/** Coach blocks a one-off slot (away, holiday, etc.). */
export async function blockSlot(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  // Coach billing — a frozen (read-only) coach cannot write.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) return { ok: false, error: COACH_FROZEN_MESSAGE };
  const date = str(fd, "lesson_date");
  const time = str(fd, "start_time");
  if (!parseIsoDay(date)) return { ok: false, error: "Pick a date to block." };
  if (!(SLOT_TIMES as readonly string[]).includes(time)) {
    return { ok: false, error: "Pick a valid slot time to block." };
  }
  const admin = createAdminClient();
  // Clash with a booked lesson? A block covers one 30-minute cell,
  // so it can only be placed where no booked lesson overlaps that
  // half hour — a 60-minute lesson at 10:00 blocks a 10:30 block.
  const { data: dayBookings } = await admin
    .from("bookings")
    .select("start_time, duration_mins")
    .eq("coach_id", session.userId)
    .eq("lesson_date", date)
    .eq("status", "booked");
  const clashHit = (dayBookings ?? []).some(
    (bk: { start_time: string; duration_mins: number | null }) =>
      intervalsOverlap(time, 30, bk.start_time, bk.duration_mins ?? 60),
  );
  if (clashHit) {
    return {
      ok: false,
      error: `That slot (${fmtDay(date)} at ${fmtTime(time)}) already has a lesson booked — cancel or move the lesson first.`,
    };
  }
  const { error } = await admin.from("blocked_slots").upsert(
    {
      coach_id: session.userId,
      lesson_date: date,
      start_time: time,
      duration_mins: 30,
      reason: str(fd, "reason"),
    },
    { onConflict: "coach_id,lesson_date,start_time" },
  );
  if (error) return { ok: false, error: error.message };
  revalidatePath("/coach/diary");
  revalidatePath("/coach/settings");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/** Coach unblocks a one-off blocked slot. */
export async function unblockSlot(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  // Coach billing — a frozen (read-only) coach cannot write.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) return { ok: false, error: COACH_FROZEN_MESSAGE };
  const date = str(fd, "lesson_date");
  const time = str(fd, "start_time");
  const admin = createAdminClient();
  const { error } = await admin
    .from("blocked_slots")
    .delete()
    .eq("coach_id", session.userId)
    .eq("lesson_date", date)
    .eq("start_time", time);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/coach/diary");
  revalidatePath("/coach/settings");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Booking                                                             */
/* ------------------------------------------------------------------ */

/** Earliest-expiring usable credit row in the lesson's own pool
 *  (30- or 60-minute) for a pupil with this coach, with at least
 *  1 credit left. A lesson only ever spends from its own pool. */
async function usableCredit(
  admin: ReturnType<typeof createAdminClient>,
  pupilId: string,
  coachId: string,
  durationMins: number,
): Promise<CreditRow | null> {
  const { data } = await admin
    .from("package_credits")
    .select("*")
    .eq("pupil_id", pupilId)
    .eq("coach_id", coachId)
    .order("expires_at", { ascending: true, nullsFirst: false });
  const rows = (data ?? []) as CreditRow[];
  return (
    rows.find(
      (c) =>
        (c.duration_mins ?? 60) === durationMins &&
        creditUsable(c) &&
        creditsLeft(c) >= 1,
    ) ?? null
  );
}

/**
 * Book a lesson — pupil booking their own, or a coach booking for
 * one of their pupils. A lesson costs 1 credit from its own pool:
 * a 60-minute lesson spends a 60-minute credit, a 30-minute lesson
 * a 30-minute credit — neither pool spends on the other. Returns a
 * result object (Stage 11): a clash, a validation failure or no
 * credits comes back as { ok: false, error } and shows inline on
 * the booking page instead of crashing it. The partial unique index
 * on bookings (coach, date, time, status='booked') is the final
 * double-booking guard; the interval-overlap checks below give a
 * friendly error before the database has to.
 */
export async function bookLesson(
  _prev: Stage3Result,
  fd: FormData,
): Promise<Stage3Result> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const pupilId =
    session.profile.role === "coach" ? str(fd, "pupil_id") : session.userId;
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) return { ok: false, error: "That pupil is not one of yours." };
  const coachId = pupil.coach_id;
  if (!coachId) {
    return {
      ok: false,
      error: "Join your coach first (you need an invite code) before booking a lesson.",
    };
  }
  if (session.profile.role === "coach" && coachId !== session.userId) {
    return { ok: false, error: "That pupil is not one of yours." };
  }
  const date = str(fd, "lesson_date");
  const time = str(fd, "start_time");
  const note = str(fd, "note");
  const duration = num(fd, "duration_mins", 60);
  if (duration !== 30 && duration !== 60) {
    return { ok: false, error: "Pick a 30- or 60-minute lesson." };
  }
  // One credit from the lesson's own pool — 30- and 60-minute
  // credits are separate pools, so every lesson costs exactly 1.
  const cost = 1;
  const day = parseIsoDay(date);
  if (!day) return { ok: false, error: "Pick a date for the lesson." };
  if (!(SLOT_TIMES as readonly string[]).includes(time)) {
    return { ok: false, error: "Pick one of the lesson slots (08:00–19:30)." };
  }
  // Lessons must end by 20:00 — a 60-minute lesson cannot start
  // at 19:30.
  if (minutesOfTime(time) + duration > DAY_END_MINUTES) {
    return {
      ok: false,
      error: `A ${duration}-minute lesson cannot start at ${fmtTime(time)} — it would run past 8:00pm. Pick an earlier slot.`,
    };
  }
  const allowed = bookingDays().map((d) => d.iso);
  if (!allowed.includes(date)) {
    return {
      ok: false,
      error: "Lessons can only be booked up to 14 days ahead. Pick a day in the next two weeks.",
    };
  }
  // The booking form hides past slots, but the server must reject
  // them too — a forged POST could otherwise book a lesson that
  // has already started.
  if (slotHasPassed(date, time)) {
    return {
      ok: false,
      error: `The ${fmtTime(time)} slot on ${fmtDay(date)} has already started. Pick a later slot.`,
    };
  }
  const admin = createAdminClient();
  // Coach billing — a lesson with a frozen coach cannot be
  // booked, whoever is booking it: the coach cannot deliver it,
  // and the booking would spend the pupil's credit. (Grace and
  // trial coaches book normally.)
  if (
    coachId &&
    !(await coachCanWrite(admin, { id: coachId }))
  ) {
    return {
      ok: false,
      error:
        session.profile.role === "coach"
          ? COACH_FROZEN_MESSAGE
          : "Your coach's subscription is paused, so lessons can't be booked right now. They'll be back once they resubscribe.",
    };
  }
  // Weekly availability: a row saying off means the slot is not
  // offered. A slot with NO row is offered only if it is on by
  // default (09:00, 12:00, 15:00, 18:00) — the newer hours start
  // off until the coach switches them on in Settings.
  const { data: avail } = await admin
    .from("coach_availability")
    .select("is_on")
    .eq("coach_id", coachId)
    .eq("weekday", day.getDay())
    .eq("slot_time", time)
    .single();
  if (
    (avail && (avail as { is_on: boolean }).is_on === false) ||
    (!avail && !slotOnByDefault(time))
  ) {
    return {
      ok: false,
      error: `Your coach does not offer the ${fmtTime(time)} slot on ${fmtDay(date)}s. Pick another slot.`,
    };
  }
  // One-off block? A blocked cell overlaps the lesson's whole
  // interval — a 60-minute lesson at 10:00 is blocked by a blocked
  // 10:30 cell, and a 30-minute lesson at 10:30 by a blocked 10:00
  // cell only when that block runs the full hour (legacy blocks).
  const { data: blockedRows } = await admin
    .from("blocked_slots")
    .select("start_time, duration_mins")
    .eq("coach_id", coachId)
    .eq("lesson_date", date);
  const blockedHit = (blockedRows ?? []).some(
    (bl: { start_time: string; duration_mins: number | null }) =>
      intervalsOverlap(time, duration, bl.start_time, bl.duration_mins ?? 30),
  );
  if (blockedHit) {
    return {
      ok: false,
      error: `That slot (${fmtDay(date)} at ${fmtTime(time)}) is blocked — your coach is away. Pick another slot.`,
    };
  }
  // Already booked? Overlap is by interval, so a 10:00–11:00
  // lesson blocks a 10:30 start, and a 10:30–11:00 lesson blocks
  // a 10:00 60-minute start — while a 10:00 30-minute lesson
  // leaves 10:30 free.
  const { data: dayBookings } = await admin
    .from("bookings")
    .select("start_time, duration_mins")
    .eq("coach_id", coachId)
    .eq("lesson_date", date)
    .eq("status", "booked");
  const clashHit = (dayBookings ?? []).some(
    (bk: { start_time: string; duration_mins: number | null }) =>
      intervalsOverlap(time, duration, bk.start_time, bk.duration_mins ?? 60),
  );
  if (clashHit) {
    return {
      ok: false,
      error: "That slot is already booked — pick another time",
    };
  }
  // Credits: 1 credit from the lesson's own pool — a 30-minute
  // lesson spends a 30-minute credit, a 60-minute lesson a
  // 60-minute one. Credits from the other pool never count.
  const credit = await usableCredit(admin, pupil.id, coachId, duration);
  if (!credit) {
    const { data: allCredits } = await admin
      .from("package_credits")
      .select("lessons_total, lessons_used, expires_at, duration_mins")
      .eq("pupil_id", pupil.id)
      .eq("coach_id", coachId);
    const rows = (allCredits ?? []) as {
      lessons_total: number;
      lessons_used: number;
      expires_at: string | null;
      duration_mins: number | null;
    }[];
    const left30 = poolCreditsLeft(rows, 30);
    const left60 = poolCreditsLeft(rows, 60);
    const otherLeft = duration === 30 ? left60 : left30;
    const thisLabel = fmtLessonDuration(duration);
    const otherLabel = fmtLessonDuration(duration === 30 ? 60 : 30);
    if (otherLeft >= 1) {
      return {
        ok: false,
        error: `You have ${otherLabel} lesson credits, but a ${thisLabel} lesson needs its own ${thisLabel} credits — buy a ${thisLabel} package below, then book.`,
      };
    }
    return {
      ok: false,
      error:
        duration === 30
          ? "No 30-minute lesson credits left — buy a 30-minute package below (30-min Single Lesson £30), then book."
          : "No lesson credits left — buy a package first (Single Lesson £45, 5-Lesson Block £199, or Monthly Coaching £99), then book.",
    };
  }
  // Spend the credit: one update, guarded so it cannot go below 0
  // or past the row's total — the guard allows the spend only when
  // the row still holds at least the lesson's cost after it.
  const { data: spent } = await admin
    .from("package_credits")
    .update({ lessons_used: credit.lessons_used + cost })
    .eq("id", credit.id)
    .lte("lessons_used", credit.lessons_total - cost)
    .select("id");
  if (!spent?.length) {
    return {
      ok: false,
      error: "That credit was just used by another booking. Try again.",
    };
  }
  const { data: booking, error } = await admin
    .from("bookings")
    .insert({
      pupil_id: pupil.id,
      coach_id: coachId,
      lesson_date: date,
      start_time: time,
      duration_mins: duration,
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
      // Lost the race: someone else booked this slot a moment ago.
      return {
        ok: false,
        error: "That slot is already booked — pick another time",
      };
    }
    return {
      ok: false,
      error: error?.message ?? "Could not book that lesson. Try again.",
    };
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
    body: `Your ${duration}-minute lesson with your coach is booked for ${when}.${note ? ` Lesson focus: ${note}` : ""} It used 1 ${duration}-minute lesson credit.`,
    bookingId,
  });
  await createNotification({
    coachId,
    pupilId: pupil.id,
    recipientRole: "coach",
    kind: "booking_made",
    title: `New booking — ${who}, ${when}`,
    body: `${who} booked a ${duration}-minute lesson for ${when}.${note ? ` Lesson focus: ${note}` : ""}`,
    bookingId,
  });
  await maybeNotifyLowCredits({ coachId, pupilId: pupil.id, pupilName: who });
  revalidatePath("/coach/diary");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/**
 * Cancel a booked lesson — pupil cancelling their own, or the coach.
 * Returns 1 credit to the pool the lesson came from, never below 0.
 */
export async function cancelBooking(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await getSessionProfile();
  if (!session) return { ok: false, error: "Sign in first." };
  const bookingId = num(fd, "booking_id");
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("*")
    .eq("id", bookingId)
    .single();
  if (!booking) return { ok: false, error: "That booking was not found." };
  const b = booking as {
    id: number;
    pupil_id: string;
    coach_id: string;
    lesson_date: string;
    start_time: string;
    duration_mins: number | null;
    status: string;
    package_credit_id: number | null;
  };
  const pupil = await getScopedPupil(b.pupil_id, session);
  if (!pupil) return { ok: false, error: "That booking is not yours to cancel." };
  // Coach billing — a frozen coach cannot cancel a lesson (a pupil
  // cancelling their own is unaffected — the credit comes back).
  if (session.profile.role === "coach" && !(await coachCanWrite(admin, session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  if (b.status !== "booked") {
    return {
      ok: false,
      error: `That lesson is already ${b.status} — it cannot be cancelled.`,
    };
  }
  const { error } = await admin
    .from("bookings")
    .update({ status: "cancelled" })
    .eq("id", bookingId);
  if (error) return { ok: false, error: error.message };
  // Refund the credit to the exact row the booking used — 1 credit
  // to that row's pool. The one exception is a 30-minute lesson
  // booked while Stage 6 was live, which spent half a 60-minute
  // credit: refund exactly that half, never a whole credit.
  if (b.package_credit_id) {
    const { data: credit } = await admin
      .from("package_credits")
      .select("lessons_used, duration_mins")
      .eq("id", b.package_credit_id)
      .single();
    if (credit) {
      const used = (credit as { lessons_used: number }).lessons_used;
      const rowDuration =
        (credit as { duration_mins: number | null }).duration_mins ?? 60;
      const refund = rowDuration === (b.duration_mins ?? 60) ? 1 : 0.5;
      await admin
        .from("package_credits")
        .update({ lessons_used: Math.max(0, used - refund) })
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
  revalidatePath("/coach/diary");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/** Coach marks a booked lesson as done (completed). */
export async function completeBooking(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  // Coach billing — a frozen (read-only) coach cannot write.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) return { ok: false, error: COACH_FROZEN_MESSAGE };
  const bookingId = num(fd, "booking_id");
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("id, coach_id, status")
    .eq("id", bookingId)
    .single();
  if (!booking || (booking as { coach_id: string }).coach_id !== session.userId) {
    return { ok: false, error: "That booking is not one of yours." };
  }
  if ((booking as { status: string }).status !== "booked") {
    return { ok: false, error: "Only a booked lesson can be marked done." };
  }
  const { error } = await admin
    .from("bookings")
    .update({ status: "completed" })
    .eq("id", bookingId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/coach/diary");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/**
 * Coach moves a booked lesson to another date/time. Same guards as
 * booking: the slot must be offered that weekday, not blocked, not
 * already booked, and within the 14-day booking window. The credit
 * stays spent — the lesson just moves.
 */
export async function rescheduleBooking(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  // Coach billing — a frozen (read-only) coach cannot write.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) return { ok: false, error: COACH_FROZEN_MESSAGE };
  const bookingId = num(fd, "booking_id");
  const date = str(fd, "lesson_date");
  const time = str(fd, "start_time");
  const day = parseIsoDay(date);
  if (!day) return { ok: false, error: "Pick a date to move the lesson to." };
  if (!(SLOT_TIMES as readonly string[]).includes(time)) {
    return { ok: false, error: "Pick one of the lesson slots (08:00–19:30)." };
  }
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("*")
    .eq("id", bookingId)
    .single();
  if (!booking || (booking as { coach_id: string }).coach_id !== session.userId) {
    return { ok: false, error: "That booking is not one of yours." };
  }
  const b = booking as {
    id: number;
    pupil_id: string;
    coach_id: string;
    lesson_date: string;
    start_time: string;
    duration_mins: number | null;
    status: string;
  };
  if (b.status !== "booked") {
    return {
      ok: false,
      error: `Only a booked lesson can be moved — this one is ${b.status}.`,
    };
  }
  if (b.lesson_date === date && b.start_time === time) {
    return {
      ok: false,
      error: "That is the lesson's current time — pick a different slot.",
    };
  }
  // The lesson keeps its length — a 30-minute lesson stays 30
  // minutes when it moves.
  const duration = b.duration_mins ?? 60;
  if (minutesOfTime(time) + duration > DAY_END_MINUTES) {
    return {
      ok: false,
      error: `A ${duration}-minute lesson cannot start at ${fmtTime(time)} — it would run past 8:00pm. Pick an earlier slot.`,
    };
  }
  const allowed = bookingDays().map((d) => d.iso);
  if (!allowed.includes(date)) {
    return {
      ok: false,
      error: "Lessons can only be moved up to 14 days ahead.",
    };
  }
  // Same three guards as booking: offered, not blocked, not taken.
  const { data: avail } = await admin
    .from("coach_availability")
    .select("is_on")
    .eq("coach_id", session.userId)
    .eq("weekday", day.getDay())
    .eq("slot_time", time)
    .single();
  if (
    (avail && (avail as { is_on: boolean }).is_on === false) ||
    (!avail && !slotOnByDefault(time))
  ) {
    return {
      ok: false,
      error: `You do not offer the ${fmtTime(time)} slot on ${fmtDay(date)}s. Pick another slot.`,
    };
  }
  const { data: blockedRows } = await admin
    .from("blocked_slots")
    .select("start_time, duration_mins")
    .eq("coach_id", session.userId)
    .eq("lesson_date", date);
  const blockedHit = (blockedRows ?? []).some(
    (bl: { start_time: string; duration_mins: number | null }) =>
      intervalsOverlap(time, duration, bl.start_time, bl.duration_mins ?? 30),
  );
  if (blockedHit) {
    return {
      ok: false,
      error: `That slot (${fmtDay(date)} at ${fmtTime(time)}) is blocked. Pick another slot.`,
    };
  }
  const { data: dayBookings } = await admin
    .from("bookings")
    .select("id, start_time, duration_mins")
    .eq("coach_id", session.userId)
    .eq("lesson_date", date)
    .eq("status", "booked");
  const clashHit = (dayBookings ?? []).some(
    (bk: { id: number; start_time: string; duration_mins: number | null }) =>
      bk.id !== bookingId &&
      intervalsOverlap(time, duration, bk.start_time, bk.duration_mins ?? 60),
  );
  if (clashHit) {
    return {
      ok: false,
      error: "That slot is already booked — pick another time",
    };
  }
  const { error } = await admin
    .from("bookings")
    .update({ lesson_date: date, start_time: time })
    .eq("id", bookingId);
  if (error) return { ok: false, error: error.message };
  const pupil = await getScopedPupil(b.pupil_id, session);
  const who = pupil ? pupilDisplay(pupil) : "Pupil";
  const when = `${fmtDay(date)} at ${fmtTime(time)}`;
  await createNotification({
    coachId: session.userId,
    pupilId: b.pupil_id,
    recipientRole: "pupil",
    kind: "booking_made",
    title: `Lesson moved — ${when}`,
    body: `Your lesson was moved to ${when}.`,
    bookingId,
  });
  await createNotification({
    coachId: session.userId,
    pupilId: b.pupil_id,
    recipientRole: "coach",
    kind: "booking_made",
    title: `Lesson moved — ${who}, ${when}`,
    body: `${who}'s lesson was moved to ${when}.`,
    bookingId,
  });
  revalidatePath("/coach/diary");
  revalidatePath("/pupil/bookings");
  return { ok: true };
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
 * The redirect still throws (Next.js requires it); validation
 * failures return a result object instead.
 */
export async function buyPackage(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "pupil") {
    return {
      ok: false,
      error: "Only pupils buy packages. Sign in as a pupil first.",
    };
  }
  const pupil = session.profile;
  if (!pupil.coach_id) {
    return {
      ok: false,
      error: "Join your coach first (you need an invite code) before buying a package.",
    };
  }
  const packageId = num(fd, "package_id");
  const packages = await visiblePackages(pupil.coach_id);
  const pkg = packages.find((p) => p.id === packageId);
  if (!pkg) return { ok: false, error: "That package was not found." };
  // Coach billing — a package from a frozen coach cannot be
  // bought: the lessons it pays for cannot be delivered until the
  // coach resubscribes.
  if (!(await coachCanWrite(createAdminClient(), { id: pupil.coach_id }))) {
    return {
      ok: false,
      error: "Your coach's subscription is paused, so packages can't be bought right now. They'll be back once they resubscribe.",
    };
  }
  const stripe = getStripe();
  if (!stripe) return { ok: false, error: stripeNotConfiguredError().message };
  // Stripe Connect — the money goes to the COACH, not the platform.
  // Direct charge on the coach's connected Express account
  // (application fee 0): the coach pays Stripe's processing fee
  // out of the charge and the money settles to their bank. Refuse
  // cleanly — taking no payment — when the coach has not connected
  // Stripe or has not finished setup.
  const admin = createAdminClient();
  const { data: coachProfile } = await admin
    .from("profiles")
    .select("stripe_account_id")
    .eq("id", pupil.coach_id)
    .single();
  const stripeAccountId =
    (coachProfile as { stripe_account_id: string | null } | null)
      ?.stripe_account_id ?? null;
  const connectStatus = await getCoachStripeStatus(stripe, stripeAccountId);
  if (connectStatus.state === "uncheckable") {
    return {
      ok: false,
      error:
        "Your coach's card payments couldn't be checked right now — try again in a moment. No payment was taken.",
    };
  }
  if (connectStatus.state !== "ready" || !stripeAccountId) {
    return {
      ok: false,
      error: coachPaymentsNotReadyMessage(connectStatus.state),
    };
  }
  const base = appUrl();
  const checkout = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      currency: "gbp",
      line_items: [
        {
          price_data: {
            currency: "gbp",
            unit_amount: pkg.price_pence,
            product_data: {
              name: `The Performance Portal — ${pkg.name}`,
              description:
                pkg.blurb ||
                `${pkg.lessons_count} ${pkgDuration(pkg)}-minute lesson credit(s) — each lesson uses 1 credit from its own pool`,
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
    },
    // Direct charge on the coach's connected account — the money
    // goes to the coach, TPP takes nothing from lessons.
    { stripeAccount: stripeAccountId },
  );
  if (!checkout.url) {
    return {
      ok: false,
      error: "Stripe did not return a checkout page. Try again — no payment was taken.",
    };
  }
  redirect(checkout.url);
}

/**
 * Coach records a manual/offline payment (cash or bank transfer) for
 * one of their pupils. Clearly labelled 'Manual (cash/bank)' on the
 * receipt — this is the real equivalent of the prototype's demo
 * payments. Grants the package credits straight away (no Stripe).
 */
export async function recordManualPayment(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  // Coach billing — a frozen (read-only) coach cannot write.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) return { ok: false, error: COACH_FROZEN_MESSAGE };
  const pupilId = str(fd, "pupil_id");
  const pupil = await getScopedPupil(pupilId, session);
  if (!pupil) return { ok: false, error: "That pupil is not one of yours." };
  const packageId = num(fd, "package_id");
  const packages = await visiblePackages(session.userId);
  const pkg = packages.find((p) => p.id === packageId);
  if (!pkg) return { ok: false, error: "Pick a package for this payment." };
  // Optional override (e.g. a discount) — otherwise the package price.
  const overrideRaw = str(fd, "amount_pence");
  const amountPence =
    overrideRaw === "" ? pkg.price_pence : Math.round(Number(overrideRaw));
  if (!Number.isFinite(amountPence) || amountPence < 0 || amountPence > 100000) {
    return { ok: false, error: "Enter an amount between £0 and £1,000." };
  }
  const admin = createAdminClient();
  const issued = await issuePaymentWithCredits(admin, {
    pupilId: pupil.id,
    coachId: session.userId,
    packageName: pkg.name,
    lessonsCount: pkg.lessons_count,
    durationMins: pkgDuration(pkg),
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
      `Receipt ${issued.receiptCode}. ${pkg.lessons_count} ${pkgDuration(pkg)}-minute lesson credit(s) added, valid until ${fmtDay(isoDay(new Date(issued.expiresAt)))}.`,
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
  revalidatePath("/coach/diary");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}

/**
 * Coach refunds a Stripe (test) package payment in full — the
 * money goes back to the pupil from the account that took it.
 *
 * Stripe Connect: the refund is created on the connected account
 * recorded on the payment row (payments.stripe_account_id). Old
 * platform payments (stripe_account_id null, made before Connect)
 * refund on the platform account, exactly as before. Manual
 * payments have no card payment to refund and are refused here —
 * the coach refunds those the way they took them (cash/bank).
 *
 * Only a payment whose credits are all still unused can be
 * refunded here: refunding removes those credits, and a lesson
 * already taken or booked against them cannot be un-taken. If
 * any lesson has been used, the coach is told to refund the
 * pupil directly in their Stripe Dashboard instead.
 */
export async function refundPayment(_prev: Stage3Result, fd: FormData): Promise<Stage3Result> {
  const session = await requireCoach();
  if (!session) return notCoach();
  const paymentId = num(fd, "payment_id");
  const admin = createAdminClient();
  const { data: payment } = await admin
    .from("payments")
    .select("*")
    .eq("id", paymentId)
    .eq("coach_id", session.userId)
    .single();
  if (!payment) return { ok: false, error: "That payment was not found." };
  const pay = payment as {
    id: number;
    pupil_id: string;
    package_name: string;
    amount_pence: number;
    method: string;
    status: string;
    receipt_code: string;
    stripe_payment_intent_id: string | null;
    stripe_account_id: string | null;
  };
  if (pay.status === "refunded") {
    return { ok: false, error: "That payment has already been refunded." };
  }
  if (pay.status !== "paid") {
    return { ok: false, error: `That payment is ${pay.status} — it cannot be refunded.` };
  }
  if (pay.method !== "Stripe (test)") {
    return {
      ok: false,
      error:
        "That was a manual (cash/bank) payment — refund it the same way you took it. There is no card payment to refund.",
    };
  }
  if (!pay.stripe_payment_intent_id) {
    return {
      ok: false,
      error: "That payment has no Stripe payment to refund — check it in the Stripe Dashboard.",
    };
  }
  // Credits granted by this payment — refuse when any lesson has
  // been used (taken or booked) against them.
  const { data: credits } = await admin
    .from("package_credits")
    .select("id, lessons_used")
    .eq("stripe_payment_id", pay.id);
  const used = ((credits ?? []) as { id: number; lessons_used: number }[]).some(
    (c) => c.lessons_used > 0,
  );
  if (used) {
    return {
      ok: false,
      error:
        "Some lessons from this package have already been used, so a full refund isn't possible here — refund the pupil directly in your Stripe Dashboard.",
    };
  }
  const stripe = getStripe();
  if (!stripe) return { ok: false, error: stripeNotConfiguredError().message };
  try {
    await stripe.refunds.create(
      { payment_intent: pay.stripe_payment_intent_id },
      // Connected account that took the payment, or the platform
      // account for old pre-Connect payments (null).
      pay.stripe_account_id ? { stripeAccount: pay.stripe_account_id } : undefined,
    );
  } catch (e) {
    return {
      ok: false,
      error: `Stripe could not refund that payment (${e instanceof Error ? e.message : "unknown error"}). Nothing changed — try again or refund it in the Stripe Dashboard.`,
    };
  }
  const { error: updateError } = await admin
    .from("payments")
    .update({ status: "refunded" })
    .eq("id", pay.id);
  if (updateError) {
    return {
      ok: false,
      error:
        "Stripe refunded the payment, but the receipt could not be updated — check the receipt in Bookings and contact support if it still shows as paid.",
    };
  }
  // The credits this payment granted are now worthless — remove
  // them (none were used, checked above).
  await admin.from("package_credits").delete().eq("stripe_payment_id", pay.id);
  const pupil = await getScopedPupil(pay.pupil_id, session);
  const who = pupil ? pupilDisplay(pupil) : "Pupil";
  await createNotification({
    coachId: session.userId,
    pupilId: pay.pupil_id,
    recipientRole: "pupil",
    kind: "payment_receipt",
    title: `Payment refunded — ${pay.package_name} (${fmtPence(pay.amount_pence)})`,
    body:
      `Your payment of ${fmtPence(pay.amount_pence)} for ${pay.package_name} has been refunded in full. ` +
      `Receipt ${pay.receipt_code}. The lesson credits from that package have been removed.`,
    paymentId: pay.id,
  });
  await createNotification({
    coachId: session.userId,
    pupilId: pay.pupil_id,
    recipientRole: "coach",
    kind: "payment_receipt",
    title: `Payment refunded — ${who}, ${pay.package_name} (${fmtPence(pay.amount_pence)})`,
    body: `You refunded ${who}'s payment of ${fmtPence(pay.amount_pence)} for ${pay.package_name}. Receipt ${pay.receipt_code}. The credits from that package have been removed.`,
    paymentId: pay.id,
  });
  revalidatePath("/coach/diary");
  revalidatePath("/pupil/bookings");
  return { ok: true };
}
