/**
 * Account deletion — the single place the deletion rules live.
 *
 * Required by Google Play and the Apple App Store: a signed-in user
 * must be able to delete their account and associated data from
 * inside the app. The public /delete-account page covers people who
 * cannot sign in.
 *
 * Order matters:
 *   1. Cancel any live Stripe subscription FIRST. If Stripe refuses,
 *      deletion stops — an account must never be deleted while a
 *      subscription could still charge the user.
 *   2. Delete the user's files from storage (swing videos,
 *      voice-overs, photos, logos, drill videos). If storage
 *      removal fails, deletion stops rather than leaving orphaned
 *      personal files behind a deleted database row.
 *   3. Delete / anonymise database rows (see per-table decisions
 *      below).
 *   4. Delete the Supabase auth user LAST. profiles.id references
 *      auth.users on delete cascade, so this removes the profile
 *      row, push subscriptions and anything the explicit steps
 *      missed. Sessions die with the auth user.
 *
 * Shared-data decisions (privacy-safe option chosen each time):
 *   - Messages: the whole coach<->pupil thread is deleted, whoever
 *     deletes. The other party loses the thread too — messages are
 *     the deleting user's personal data as much as the other
 *     party's.
 *   - Notifications referencing the deleting user (either side of
 *     the row, or addressed to their email) are deleted: bodies
 *     routinely contain the other party's name and activity.
 *   - Lesson notes: deleted when the pupil deletes. When the coach
 *     deletes, notes are kept for the pupil with coach_id nulled
 *     (they are the pupil's lesson record) — that needs
 *     supabase/schema-account-deletion.sql; before it is run the
 *     NOT NULL foreign key means notes cascade-delete with the
 *     coach instead.
 *   - Coach feedback text / annotations on a pupil's swings stay
 *     with the pupil (unattributed once the coach profile is gone);
 *     the coach's voice-over audio is deleted and cleared, as a
 *     voice recording is the coach's personal data.
 *   - Bookings, package credits and reward vouchers tied to a
 *     deleting coach are deleted: the diary is gone and credits /
 *     vouchers with a deleted coach cannot be honoured. The delete
 *     form warns coaches about unused pupil credits.
 *   - Payments and commission history are financial records the
 *     company must retain, so they are anonymised, not deleted:
 *     the deleting party's id is nulled and free-text notes are
 *     scrubbed; amount, package, status, date, receipt code and
 *     Stripe transaction references stay as the audit trail. That
 *     also needs schema-account-deletion.sql (the ids are NOT NULL
 *     today); before it is run those rows cascade-delete with the
 *     account instead, and Stripe keeps its own records either way.
 *   - Commission detail rows (which pupil earned a coach £2) are
 *     anonymised when the pupil deletes (id + name scrubbed, count
 *     kept) and deleted when the coach deletes (the anonymised
 *     monthly total is the retained record).
 *   - Referrals: rows where the deleting pupil was the referrer are
 *     deleted; where they were the referred player, the link and
 *     their recorded name are scrubbed so the referrer keeps an
 *     anonymised referral history.
 *   - Leaderboard awards naming the deleting user are deleted.
 *   - A coach's drills and lesson packages are deleted (shared
 *     library drills/packages with coach_id null stay). Drill
 *     assignments to a deleted drill cascade away with it.
 *   - The coach's Stripe Connect (Express) account is left at
 *     Stripe — it is the coach's own account with Stripe, and
 *     lesson money already settled there is theirs. Only the
 *     platform subscription (coach plan / pupil Paid) is cancelled.
 *
 * Every step is idempotent, so a half-finished deletion can simply
 * be retried from the same form.
 */

import { createAdminClient } from "@/lib/supabase/server";
import { getStripe } from "@/lib/stripe";
import { parseVoiceover } from "@/lib/voiceover";
import type { ProfileRow } from "@/lib/stage2";

type Admin = ReturnType<typeof createAdminClient>;

/** Profile columns the deletion needs beyond ProfileRow. */
type DeletingProfile = ProfileRow & {
  photo_url?: string | null;
  logo_url?: string | null;
};

export type DeleteAccountResult = {
  /** Storage objects removed across both buckets. */
  storageFilesRemoved: number;
};

/* ------------------------------------------------------------------ */
/* Small query helpers                                                 */
/* ------------------------------------------------------------------ */

type QueryError = { message: string; code?: string } | null;

/** True when the error just means a table/column does not exist yet
 * (its schema file has not been run) — then there is no data to
 * delete in it, so skipping is correct, never a crash. */
function isMissingSchema(error: QueryError): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "42703") return true;
  return /does not exist|schema cache/i.test(error.message);
}

/** True for constraint failures the pre-migration schema produces
 * when we try to null a NOT NULL foreign key (anonymising financial
 * rows, keeping lesson notes). Those steps degrade to the cascade
 * behaviour until schema-account-deletion.sql is run. */
function isConstraintFailure(error: QueryError): boolean {
  if (!error) return false;
  return (
    error.code === "23502" || // not-null violation
    error.code === "23503" || // foreign-key violation
    /null value in column|violates not-null|violates foreign key/i.test(
      error.message,
    )
  );
}

/**
 * Await a Supabase query and throw a plain error on failure.
 * Missing-schema errors are swallowed (return null) — see
 * isMissingSchema. Constraint failures are swallowed only when
 * allowConstraintFailure is set (the anonymise/retain steps).
 */
async function run<T>(
  label: string,
  query: PromiseLike<{ data: T | null; error: QueryError }>,
  opts?: { allowConstraintFailure?: boolean },
): Promise<T | null> {
  const { data, error } = await query;
  if (!error) return data;
  if (isMissingSchema(error)) {
    console.warn(`account deletion: skipping ${label} (${error.message})`);
    return null;
  }
  if (opts?.allowConstraintFailure && isConstraintFailure(error)) {
    console.warn(
      `account deletion: ${label} not possible yet (${error.message}) — ` +
        "run supabase/schema-account-deletion.sql to enable it",
    );
    return null;
  }
  throw new Error(`Could not delete your account (${label}): ${error.message}`);
}

async function deleteWhere(
  admin: Admin,
  table: string,
  column: string,
  userId: string,
): Promise<void> {
  await run(
    `delete from ${table}`,
    admin.from(table).delete().eq(column, userId),
  );
}

async function updateWhere(
  admin: Admin,
  table: string,
  values: Record<string, unknown>,
  column: string,
  userId: string,
  opts?: { allowConstraintFailure?: boolean },
): Promise<void> {
  await run(
    `update ${table}`,
    admin.from(table).update(values).eq(column, userId),
    opts,
  );
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

/** Every object path under a storage prefix, recursively. */
async function listStoragePrefix(
  admin: Admin,
  bucket: string,
  prefix: string,
): Promise<string[]> {
  const paths: string[] = [];
  const queue: string[] = [prefix];
  while (queue.length > 0) {
    const folder = queue.shift() as string;
    let offset = 0;
    for (;;) {
      const { data, error } = await admin.storage
        .from(bucket)
        .list(folder, { limit: 1000, offset });
      if (error) {
        throw new Error(
          `Could not delete your account (listing ${bucket}/${folder}): ${error.message}`,
        );
      }
      const entries = data ?? [];
      for (const entry of entries) {
        const path = folder ? `${folder}/${entry.name}` : entry.name;
        // Folders come back with a null id; files have one.
        if (entry.id === null) queue.push(path);
        else paths.push(path);
      }
      if (entries.length < 1000) break;
      offset += entries.length;
    }
  }
  return paths;
}

/** Remove storage objects in batches; returns how many were asked
 * for. Missing objects are not an error in Supabase storage. */
async function removeStoragePaths(
  admin: Admin,
  bucket: string,
  paths: string[],
): Promise<number> {
  const unique = Array.from(new Set(paths.filter(Boolean)));
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    const { error } = await admin.storage.from(bucket).remove(batch);
    if (error) {
      throw new Error(
        `Could not delete your account (removing files from ${bucket}): ${error.message}`,
      );
    }
  }
  return unique.length;
}

async function removeStoragePrefix(
  admin: Admin,
  bucket: string,
  prefix: string,
): Promise<number> {
  const paths = await listStoragePrefix(admin, bucket, prefix);
  return removeStoragePaths(admin, bucket, paths);
}

/* ------------------------------------------------------------------ */
/* Stripe                                                              */
/* ------------------------------------------------------------------ */

/** Subscription statuses that can still charge the user. */
const CANCELLABLE_STATUSES = new Set([
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "incomplete",
]);

/**
 * Cancel every live platform subscription the user has (pupil Paid
 * and/or coach plan), immediately — the account is going away now,
 * so cancel-at-period-end would leave a charging subscription
 * behind a deleted account. Any Stripe failure throws and stops
 * the deletion before anything else is touched.
 *
 * Deliberately NOT gated on the test-key check the buy/cancel
 * actions use: cancellation must keep working when Stripe goes
 * live, and cancelling the recorded subscription with the
 * configured key is safe in either mode. If the key mode does not
 * match the subscription, Stripe errors and deletion stops with a
 * plain message instead of orphaning a live subscription.
 */
async function cancelStripeSubscriptions(
  admin: Admin,
  userId: string,
): Promise<void> {
  const rows: { stripe_subscription_id: string | null; status: string }[] = [];
  const pupilSub = await run(
    "read pupil subscription",
    admin
      .from("pupil_subscriptions")
      .select("stripe_subscription_id, status")
      .eq("pupil_id", userId)
      .maybeSingle(),
  );
  if (pupilSub) rows.push(pupilSub as (typeof rows)[number]);
  const coachSub = await run(
    "read coach subscription",
    admin
      .from("coach_subscriptions")
      .select("stripe_subscription_id, status")
      .eq("coach_id", userId)
      .maybeSingle(),
  );
  if (coachSub) rows.push(coachSub as (typeof rows)[number]);

  const live = rows.filter(
    (r) => r.stripe_subscription_id && CANCELLABLE_STATUSES.has(r.status),
  );
  if (live.length === 0) return;

  const stripe = getStripe();
  if (!stripe) {
    throw new Error(
      "Your subscription could not be cancelled because Stripe is not " +
        "configured on the server, so your account has NOT been deleted. " +
        "Please contact info@theperformanceportal.co.uk and we will " +
        "cancel it and delete your account for you.",
    );
  }
  for (const sub of live) {
    try {
      await stripe.subscriptions.cancel(sub.stripe_subscription_id as string);
    } catch (e) {
      console.error(
        "account deletion: Stripe cancel failed:",
        e instanceof Error ? e.message : e,
      );
      throw new Error(
        "Stripe could not cancel your subscription, so your account has " +
          "NOT been deleted and nothing has changed. Please try again, " +
          "or contact info@theperformanceportal.co.uk if it keeps failing.",
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* The deletion itself                                                 */
/* ------------------------------------------------------------------ */

/**
 * Delete the given user's account and data. The caller (the server
 * action) has already authenticated the user, checked the typed
 * confirmation + password, and refused founders — the founder
 * check is repeated here as defence in depth. The profile is
 * re-read fresh so role/coach link/photo paths are current.
 */
export async function deleteOwnAccount(
  admin: Admin,
  userId: string,
): Promise<DeleteAccountResult> {
  const profile = (await run(
    "read profile",
    admin.from("profiles").select("*").eq("id", userId).single(),
  )) as DeletingProfile | null;
  if (!profile) {
    throw new Error("Your account could not be found — sign in and try again.");
  }
  if (profile.is_founder === true) {
    throw new Error(
      "Founder accounts cannot be deleted from inside the app. " +
        "This protects the platform owners from accidents.",
    );
  }
  const isCoach = profile.role === "coach";
  let storageFilesRemoved = 0;

  /* 1. Stripe first — stop here if a subscription cannot cancel. */
  await cancelStripeSubscriptions(admin, userId);

  /* 2. Gather file references before rows disappear. */
  type SwingRow = {
    id: number;
    pupil_id: string;
    coach_id: string | null;
    video_path: string | null;
    voiceover_json: string | null;
  };
  const ownSwings =
    ((await run(
      "read own swings",
      admin
        .from("swings")
        .select("id, pupil_id, coach_id, video_path, voiceover_json")
        .eq("pupil_id", userId),
    )) as SwingRow[] | null) ?? [];
  const coachedSwings = isCoach
    ? (((await run(
        "read pupils' swings",
        admin
          .from("swings")
          .select("id, pupil_id, coach_id, video_path, voiceover_json")
          .eq("coach_id", userId),
      )) as SwingRow[] | null) ?? [])
    : [];
  const ownDrills = isCoach
    ? (((await run(
        "read own drills",
        admin.from("drills").select("id, video_path").eq("coach_id", userId),
      )) as { id: number; video_path: string | null }[] | null) ?? [])
    : [];

  /* 3. Storage. */
  // Own swing videos + voice-overs, by recorded path and by prefix
  // (prefixes also catch uploads that were never recorded as rows).
  const ownSwingPaths: string[] = [];
  for (const swing of ownSwings) {
    if (swing.video_path) ownSwingPaths.push(swing.video_path);
    const voiceover = parseVoiceover(swing.voiceover_json ?? "{}");
    if (voiceover) ownSwingPaths.push(voiceover.audioPath);
  }
  storageFilesRemoved += await removeStoragePaths(
    admin,
    "swing-videos",
    ownSwingPaths,
  );
  storageFilesRemoved += await removeStoragePrefix(
    admin,
    "swing-videos",
    `standalone/${userId}`,
  );
  storageFilesRemoved += await removeStoragePrefix(
    admin,
    "swing-videos",
    `pupil-photos/${userId}`,
  );
  const swingCoachIds = new Set<string>();
  if (profile.coach_id) swingCoachIds.add(profile.coach_id);
  for (const swing of ownSwings) {
    if (swing.coach_id) swingCoachIds.add(swing.coach_id);
  }
  for (const coachId of Array.from(swingCoachIds)) {
    storageFilesRemoved += await removeStoragePrefix(
      admin,
      "swing-videos",
      `${coachId}/${userId}`,
    );
  }
  for (const swing of ownSwings) {
    storageFilesRemoved += await removeStoragePrefix(
      admin,
      "swing-videos",
      `voiceovers/${swing.id}`,
    );
  }
  // Pupil photo path stored on the profile (private bucket path,
  // never a URL for pupils).
  if (profile.photo_url && !profile.photo_url.startsWith("http")) {
    storageFilesRemoved += await removeStoragePaths(admin, "swing-videos", [
      profile.photo_url,
    ]);
  }

  if (isCoach) {
    // Coach photo + logo live in the public coach-photos bucket
    // under <coach_id>/; the partnership lockup is a site asset
    // (/tpp-x-...png) unless it was uploaded into the same folder,
    // which the prefix removal covers either way.
    storageFilesRemoved += await removeStoragePrefix(
      admin,
      "coach-photos",
      userId,
    );
    // Drill demo videos.
    storageFilesRemoved += await removeStoragePrefix(
      admin,
      "swing-videos",
      `drills/${userId}`,
    );
    storageFilesRemoved += await removeStoragePaths(
      admin,
      "swing-videos",
      ownDrills
        .map((d) => d.video_path)
        .filter((p): p is string => Boolean(p)),
    );
    // Voice-over audio on pupils' swings (the coach's voice). The
    // swing rows themselves stay with the pupils; the JSON pointer
    // is cleared in the database step below.
    const voiceoverPaths: string[] = [];
    for (const swing of coachedSwings) {
      if (swing.pupil_id === userId) continue; // own swings done above
      const voiceover = parseVoiceover(swing.voiceover_json ?? "{}");
      if (voiceover) voiceoverPaths.push(voiceover.audioPath);
    }
    storageFilesRemoved += await removeStoragePaths(
      admin,
      "swing-videos",
      voiceoverPaths,
    );
    for (const swing of coachedSwings) {
      if (swing.pupil_id === userId) continue;
      storageFilesRemoved += await removeStoragePrefix(
        admin,
        "swing-videos",
        `voiceovers/${swing.id}`,
      );
    }
  }

  /* 4. Database — the user's own pupil-side data (both roles: a
        coach account should have none, but purge by id regardless
        so nothing personal survives under either hat). */
  // Financial records: anonymise, do not delete (see header). The
  // null update needs schema-account-deletion.sql; before it runs
  // this degrades to cascade-deletion with the profile.
  await updateWhere(admin, "payments", { pupil_id: null }, "pupil_id", userId, {
    allowConstraintFailure: true,
  });
  await updateWhere(
    admin,
    "commission_month_pupils",
    { pupil_id: null, pupil_name: null },
    "pupil_id",
    userId,
    { allowConstraintFailure: true },
  );
  // Referrals where this user was the referred player: scrub the
  // link and the recorded name, keep the referrer's history.
  await run(
    "scrub referrals",
    admin
      .from("referrals")
      .update({ referred_pupil_id: null, referred_name: "" })
      .eq("referred_pupil_id", userId),
  );

  await deleteWhere(admin, "messages", "pupil_id", userId);
  await deleteWhere(admin, "notifications", "pupil_id", userId);
  await run(
    "delete notifications by email",
    admin.from("notifications").delete().eq("email_to", profile.email),
  );
  await deleteWhere(admin, "lesson_notes", "pupil_id", userId);
  await deleteWhere(admin, "bookings", "pupil_id", userId);
  await deleteWhere(admin, "package_credits", "pupil_id", userId);
  await deleteWhere(admin, "rewards", "pupil_id", userId);
  await deleteWhere(admin, "referrals", "referrer_pupil_id", userId);
  await deleteWhere(admin, "leaderboard_awards", "pupil_id", userId);
  await deleteWhere(admin, "drill_assignments", "pupil_id", userId);
  await deleteWhere(admin, "swings", "pupil_id", userId);
  await deleteWhere(admin, "combines", "pupil_id", userId);
  await deleteWhere(admin, "targets_goals", "pupil_id", userId);
  await deleteWhere(admin, "practice_logs", "pupil_id", userId);
  await deleteWhere(admin, "practice_sessions", "pupil_id", userId);
  await deleteWhere(admin, "rounds", "pupil_id", userId);
  await deleteWhere(admin, "putting_tests", "pupil_id", userId);
  await deleteWhere(admin, "pupil_subscriptions", "pupil_id", userId);
  await deleteWhere(admin, "push_subscriptions", "user_id", userId);

  /* 5. Database — coach-side. Pupils are unlinked, never deleted. */
  if (isCoach) {
    // Clear voice-over pointers on pupils' swings before the
    // coach_id null below makes them unfindable by coach.
    await updateWhere(
      admin,
      "swings",
      { voiceover_json: "{}" },
      "coach_id",
      userId,
    );
    // Pupil-owned rows keep living as standalone data. swings and
    // combines are critical here: their coach_id foreign key is
    // ON DELETE CASCADE, so nulling first is what stops the
    // profile deletion taking pupils' videos and tests with it.
    for (const table of [
      "swings",
      "combines",
      "practice_logs",
      "rounds",
      "putting_tests",
      "practice_sessions",
      "referrals",
      "pupil_subscriptions",
    ]) {
      await updateWhere(admin, table, { coach_id: null }, "coach_id", userId);
    }
    // Lesson notes stay with the pupil when the schema allows it.
    await updateWhere(
      admin,
      "lesson_notes",
      { coach_id: null },
      "coach_id",
      userId,
      { allowConstraintFailure: true },
    );
    // Financial records anonymised (see header).
    await updateWhere(admin, "payments", { coach_id: null }, "coach_id", userId, {
      allowConstraintFailure: true,
    });
    await updateWhere(
      admin,
      "commission_months",
      { coach_id: null, notes: null },
      "coach_id",
      userId,
      { allowConstraintFailure: true },
    );
    await deleteWhere(admin, "commission_month_pupils", "coach_id", userId);
    // Assignments of shared drills survive; the assigner link goes.
    await updateWhere(
      admin,
      "drill_assignments",
      { assigned_by: null },
      "assigned_by",
      userId,
    );
    // Coach-owned rows.
    await deleteWhere(admin, "messages", "coach_id", userId);
    await deleteWhere(admin, "notifications", "coach_id", userId);
    await deleteWhere(admin, "bookings", "coach_id", userId);
    await deleteWhere(admin, "package_credits", "coach_id", userId);
    await deleteWhere(admin, "rewards", "coach_id", userId);
    await deleteWhere(admin, "leaderboard_awards", "coach_id", userId);
    await deleteWhere(admin, "drills", "coach_id", userId);
    await deleteWhere(admin, "lesson_packages", "coach_id", userId);
    await deleteWhere(admin, "coach_pricing", "coach_id", userId);
    await deleteWhere(admin, "coach_availability", "coach_id", userId);
    await deleteWhere(admin, "blocked_slots", "coach_id", userId);
    await deleteWhere(admin, "coach_reward_settings", "coach_id", userId);
    await deleteWhere(admin, "invites", "coach_id", userId);
    await deleteWhere(admin, "coach_subscriptions", "coach_id", userId);
  }

  // Unlink anyone pointing at this account as their coach (the
  // coach's pupils become standalone players). The foreign key is
  // ON DELETE SET NULL, but doing it explicitly first means pupils
  // are safe even if a later step fails and deletion is retried.
  await updateWhere(admin, "profiles", { coach_id: null }, "coach_id", userId);

  /* 6. Auth user last — cascades the profile row and anything
        left referencing it, and kills every session. */
  const { error: authError } = await admin.auth.admin.deleteUser(userId);
  if (authError) {
    throw new Error(
      "Your data has been deleted but the sign-in itself could not be " +
        `removed (${authError.message}). Please contact ` +
        "info@theperformanceportal.co.uk so we can finish the job.",
    );
  }

  return { storageFilesRemoved };
}
