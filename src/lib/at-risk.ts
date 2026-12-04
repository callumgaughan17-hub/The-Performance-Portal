/**
 * At-risk pupils — coach dashboard flags only. No automatic
 * messages or emails are sent in this pass; the coach sees who is
 * drifting and can message them by hand.
 *
 * Fixed thresholds (no settings UI for these):
 *  1. No practice logged in the last 14 days — only once the pupil
 *     joined more than 14 days ago, so a brand-new pupil is never
 *     flagged for this. A round on the course counts as practice:
 *     the date the caller passes is the later of the latest
 *     practice log and the latest round.
 *  2. No completed lesson in the last 30 days AND no upcoming
 *     lesson booked.
 *  3. No swing uploaded in the last 21 days — only once the pupil
 *     joined more than 21 days ago.
 *
 * A pupil is at risk when ANY of the three fires. Pupils with no
 * rows at all in a table (never practised, never uploaded) are
 * handled: the gap is measured from when they joined instead.
 */
import { parseIsoDay } from "@/lib/booking";

export const AT_RISK_PRACTICE_DAYS = 14;
export const AT_RISK_LESSON_DAYS = 30;
export const AT_RISK_SWING_DAYS = 21;

export type AtRiskReason = {
  key: "practice" | "lesson" | "swing";
  text: string;
};

export type AtRiskPupil = {
  pupilId: string;
  reasons: AtRiskReason[];
};

export type AtRiskInputs = {
  pupilId: string;
  /** profiles.created_at of the pupil. */
  joinedAt: string | null;
  /** Latest practice activity (YYYY-MM-DD) — the later of the
   *  latest practice_logs.log_date and the latest rounds.round_date —
   *  or null if neither exists. A round counts as practice. */
  lastPracticeDate: string | null;
  /** Latest swings.created_at, or null if never. */
  lastSwingAt: string | null;
  /** Latest completed bookings.lesson_date (YYYY-MM-DD), or null. */
  lastCompletedLessonDate: string | null;
  /** True when a lesson is booked for today or later. */
  hasUpcomingLesson: boolean;
};

function dayStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 86400000);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** At-risk reasons for one pupil, or null when they are not at risk. */
export function computeAtRiskPupil(input: AtRiskInputs, now = new Date()): AtRiskPupil | null {
  const today = dayStart(now);
  const joined = input.joinedAt ? new Date(input.joinedAt) : null;
  // Days since they joined; null when the join date is unknown (a
  // missing date never hides a flag — it is treated as "around a
  // long time", so the grace periods do not apply).
  const daysSinceJoined = joined ? Math.max(0, daysBetween(dayStart(joined), today)) : null;
  const reasons: AtRiskReason[] = [];

  // 1. Practice — grace period for brand-new pupils.
  if (daysSinceJoined === null || daysSinceJoined > AT_RISK_PRACTICE_DAYS) {
    const last = input.lastPracticeDate ? parseIsoDay(input.lastPracticeDate) : null;
    const gap = last ? Math.max(0, daysBetween(last, today)) : daysSinceJoined;
    if (gap === null || gap > AT_RISK_PRACTICE_DAYS) {
      reasons.push({
        key: "practice",
        text: gap === null ? "No practice yet" : `No practice in ${plural(gap, "day")}`,
      });
    }
  }

  // 2. Lessons — no completed lesson in 30 days and nothing booked.
  const lastLesson = input.lastCompletedLessonDate
    ? parseIsoDay(input.lastCompletedLessonDate)
    : null;
  const daysSinceLesson = lastLesson ? Math.max(0, daysBetween(lastLesson, today)) : null;
  if ((daysSinceLesson === null || daysSinceLesson > AT_RISK_LESSON_DAYS) && !input.hasUpcomingLesson) {
    reasons.push({
      key: "lesson",
      text:
        daysSinceLesson === null
          // "No lesson yet" used to read as if no lesson had ever
          // been booked — the rule is about COMPLETED lessons, so
          // say so: a booked-but-never-marked-done lesson does not
          // count.
          ? "No completed lesson yet"
          : daysSinceLesson >= 14
            ? `No lesson in ${plural(Math.round(daysSinceLesson / 7), "week")}`
            : `No lesson in ${plural(daysSinceLesson, "day")}`,
    });
  }

  // 3. Swings — grace period for brand-new pupils.
  if (daysSinceJoined === null || daysSinceJoined > AT_RISK_SWING_DAYS) {
    const lastSwing = input.lastSwingAt ? new Date(input.lastSwingAt) : null;
    const gap = lastSwing ? Math.max(0, daysBetween(dayStart(lastSwing), today)) : daysSinceJoined;
    if (gap === null || gap > AT_RISK_SWING_DAYS) {
      reasons.push({
        key: "swing",
        text: gap === null ? "No swing yet" : `No swing in ${plural(gap, "day")}`,
      });
    }
  }

  if (reasons.length === 0) return null;
  return { pupilId: input.pupilId, reasons };
}

/** At-risk pupils for a coach, in the order the pupils were given. */
export function computeAtRisk(inputs: AtRiskInputs[], now = new Date()): AtRiskPupil[] {
  const out: AtRiskPupil[] = [];
  for (const input of inputs) {
    const found = computeAtRiskPupil(input, now);
    if (found) out.push(found);
  }
  return out;
}
