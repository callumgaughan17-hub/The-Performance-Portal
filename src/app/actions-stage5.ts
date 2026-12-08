"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { validateAnnotation } from "@/lib/annotation";
import { COACH_FROZEN_MESSAGE, coachCanWrite } from "@/lib/coach-billing";

/* ------------------------------------------------------------------ */
/* Stage 5 — video annotation                                          */
/* ------------------------------------------------------------------ */

/**
 * Coach saves a drawing on one of their pupils' swings. The drawing
 * is overlay data (strokes + the video time it was drawn at), stored
 * as JSON in swings.annotation_json — the video itself is never
 * re-encoded. Saving a drawing also protects the swing from the
 * 6-month tidy-up (annotated swings are always kept, same as swings
 * with feedback). The pupil sees the drawing on their Swings page.
 *
 * Called directly from the client component (SwingPlayer), so it
 * takes plain arguments and returns a result object instead of
 * throwing — a server-action error would otherwise surface as the
 * generic "Application error" page.
 */
export async function saveAnnotation(
  swingId: number,
  annotationJson: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await getSessionProfile();
  if (!session || session.profile.role !== "coach") {
    return { ok: false, error: "Only coaches can draw on a swing. Sign in as a coach first." };
  }
  // Coach billing — a frozen coach cannot annotate swings.
  if (!(await coachCanWrite(createAdminClient(), session.profile))) {
    return { ok: false, error: COACH_FROZEN_MESSAGE };
  }
  if (!Number.isFinite(swingId) || swingId <= 0) {
    return { ok: false, error: "That swing was not found." };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(annotationJson);
  } catch {
    return { ok: false, error: "That drawing did not come through properly. Try again." };
  }
  const checked = validateAnnotation(raw);
  if (!checked.ok) return { ok: false, error: checked.error };

  const admin = createAdminClient();
  const { data: swing } = await admin
    .from("swings")
    .select("id, coach_id")
    .eq("id", swingId)
    .single();
  if (!swing || swing.coach_id !== session.userId) {
    return { ok: false, error: "That swing is not one of your pupils'." };
  }
  const { error } = await admin
    .from("swings")
    .update({
      annotation_json: JSON.stringify(checked.data),
      // An annotated swing is protected from the 6-month tidy-up.
      is_protected: true,
    })
    .eq("id", swingId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/coach/swings");
  revalidatePath("/pupil/swings");
  return { ok: true };
}
