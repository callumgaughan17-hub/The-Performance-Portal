import { shotCategory, type SgCategory } from "@/lib/strokes-gained";
import type { RoundShotRow } from "@/lib/practice";

/**
 * Round → drill link: the weakest strokes-gained category in a
 * round (or on the Test Area & Performance page) suggests drills from the
 * library the coach actually has. Suggestions are display-only —
 * nothing here assigns a drill; the coach assigns from the drills
 * page as normal.
 *
 * There is NO per-drill route (no drills/[id]) — drills live only
 * on /coach/practice and /pupil/practice (the drill library
 * section) — so suggested drills link to the practice page, not
 * to a drill.
 */

export type DrillRow = {
  id: number;
  title: string;
  category: string;
  focus_area: string | null;
  is_basic: boolean;
};

export const SG_CATEGORY_LABELS: Record<SgCategory, string> = {
  tee: "Off the tee",
  approach: "Approach",
  around: "Around the green",
  putting: "Putting",
};

/**
 * Focus areas first, then categories — both from the real library
 * (seeded in supabase/schema-stage2.sql; coaches can add their
 * own drills with the same fields). Approach matches any focus
 * area starting with "Approach", so a coach-created "Approach
 * 40–60y" drill is picked up too.
 *
 * Seed library coverage, checked against schema-stage2.sql:
 * - Putting → Clockface Putting, Start-Line Tee Pegs
 * - Approach → 60-Yard Landing Spot, Three-Zone Wedges,
 *   Gate Drill — Mid Irons, Dispersion Ladder
 * - Around the green → Up-and-Down Challenge (focus "Short game"),
 *   then the Short Game category (Three-Zone Wedges)
 * - Off the tee → Fairway Finder Routine (focus "Driving"), then
 *   the Full Swing category (Gate Drill — Mid Irons)
 * Every category has at least one drill — none comes back empty
 * from the seed library.
 */
const MAP: Record<SgCategory, { focus: string[]; category: string[] }> = {
  putting: { focus: ["Putting"], category: ["Putting"] },
  approach: { focus: ["Approach"], category: ["Trackman / Distance Control", "Full Swing"] },
  around: { focus: ["Short game"], category: ["Short Game"] },
  tee: { focus: ["Driving"], category: ["Full Swing"] },
};

function focusMatches(category: SgCategory, focusArea: string | null): boolean {
  if (!focusArea) return false;
  if (category === "approach") return focusArea.startsWith("Approach");
  return MAP[category].focus.includes(focusArea);
}

/** Up to `limit` drills for a category — focus matches first,
 *  then category matches, library order (id), no duplicates. */
export function suggestedDrillsForCategory(
  category: SgCategory,
  drills: DrillRow[],
  limit = 3,
): DrillRow[] {
  const picked: DrillRow[] = [];
  const seen = new Set<number>();
  for (const d of drills) {
    if (picked.length >= limit) break;
    if (focusMatches(category, d.focus_area) && !seen.has(d.id)) {
      picked.push(d);
      seen.add(d.id);
    }
  }
  for (const d of drills) {
    if (picked.length >= limit) break;
    if (MAP[category].category.includes(d.category) && !seen.has(d.id)) {
      picked.push(d);
      seen.add(d.id);
    }
  }
  return picked;
}

/**
 * The weakest category in a round's SG, among categories that
 * actually had shots — a category with no shots scores 0 by
 * default, and naming it "weakest" would be wrong. Returns null
 * when no category had a shot. Ties go to the first category in
 * tee → approach → around → putting order.
 */
export function weakestCategoryWithShots(
  byCategory: Record<SgCategory, number>,
  shots: RoundShotRow[],
): SgCategory | null {
  const order: SgCategory[] = ["tee", "approach", "around", "putting"];
  const hasShots = new Set<SgCategory>(shots.map((s) => shotCategory(s)));
  let weakest: SgCategory | null = null;
  for (const cat of order) {
    if (!hasShots.has(cat)) continue;
    if (weakest === null || byCategory[cat] < byCategory[weakest]) weakest = cat;
  }
  return weakest;
}
