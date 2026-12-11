"use server";

/**
 * Delete my account — server action behind the form in pupil
 * Profile and Coach Settings (src/app/delete-account-form.tsx).
 *
 * Safety shape:
 *   - The account deleted is ALWAYS the signed-in user's own. No
 *     user id is accepted from the client, ever.
 *   - The user must type DELETE and re-enter their password, so a
 *     borrowed unlocked phone cannot delete an account.
 *   - Founder accounts are refused outright (accident protection
 *     for the platform owners); the core deletion re-checks this.
 *   - Errors redirect back to the form page with a plain message;
 *     success signs out and lands on the home page with a
 *     confirmation banner (/?account=deleted).
 *
 * The deletion itself lives in src/lib/account-deletion.ts.
 */

import { redirect } from "next/navigation";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/lib/stage2";
import { deleteOwnAccount } from "@/lib/account-deletion";

function backWithError(returnTo: string, message: string): never {
  redirect(`${returnTo}?delete_error=${encodeURIComponent(message)}`);
}

/** Verify the password against Supabase Auth without touching the
 * browser session cookies (a throwaway anon client, no
 * persistence). */
async function passwordIsCorrect(
  email: string,
  password: string,
): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return false;
  const client = createSupabaseClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (error || !data.user) return false;
  // The throwaway session is never stored; sign it out server-side
  // so it does not linger as a live refresh token.
  await client.auth.signOut().catch(() => undefined);
  return true;
}

export async function deleteMyAccount(fd: FormData): Promise<void> {
  const session = await getSessionProfile();
  if (!session) redirect("/sign-in");
  const { profile } = session;
  const returnTo =
    profile.role === "coach" ? "/coach/settings" : "/pupil/profile";

  if (profile.is_founder === true) {
    backWithError(
      returnTo,
      "Founder accounts cannot be deleted from inside the app. " +
        "This protects the platform owners from accidents.",
    );
  }

  const confirmText = String(fd.get("delete_confirm_text") ?? "").trim();
  if (confirmText !== "DELETE") {
    backWithError(
      returnTo,
      "Type DELETE exactly (in capitals) to confirm you want to " +
        "delete your account. Nothing has been deleted.",
    );
  }
  const password = String(fd.get("delete_password") ?? "");
  if (!password) {
    backWithError(
      returnTo,
      "Enter your password to confirm. Nothing has been deleted.",
    );
  }
  if (!(await passwordIsCorrect(profile.email, password))) {
    backWithError(
      returnTo,
      "That password is not correct, so your account has NOT been " +
        "deleted. Check it and try again.",
    );
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    backWithError(
      returnTo,
      "Account deletion is not available right now (server setup " +
        "incomplete), so nothing has been deleted. Please email " +
        "info@theperformanceportal.co.uk and we will delete your " +
        "account for you.",
    );
  }

  try {
    await deleteOwnAccount(admin, session.userId);
  } catch (e) {
    console.error(
      "deleteMyAccount failed:",
      e instanceof Error ? e.message : e,
    );
    backWithError(
      returnTo,
      e instanceof Error
        ? e.message
        : "Your account could not be deleted. Please try again, or " +
            "email info@theperformanceportal.co.uk.",
    );
  }

  // The auth user is gone, so the session is already dead; sign
  // out locally to clear the cookies, then land on the home page
  // with the confirmation banner.
  try {
    const supabase = createClient();
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Cookies for a deleted user are harmless; middleware will
    // treat the next request as signed out.
  }
  redirect("/?account=deleted");
}
