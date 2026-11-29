import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Auth callback: exchanges the code for a session, then redirects.
 * - Email confirmation (sign-up): `next` defaults to "/" — unchanged.
 * - Password recovery: the reset link is built with
 *   `?next=/reset-password` (and Supabase may also add `type=recovery`).
 *   Either signal sends the user to /reset-password, where they set a
 *   new password with the recovery session the exchange just created.
 * A failed/expired recovery code goes back to /forgot-password with
 * ?error=expired so the user can request a fresh link; a failed
 * confirmation code still goes to /sign-in?error=confirm as before.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const rawNext = searchParams.get("next") ?? "/";
  // Only allow same-app relative redirects (no open redirect).
  const next =
    rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";
  const isRecovery =
    searchParams.get("type") === "recovery" ||
    next === "/reset-password" ||
    next.startsWith("/reset-password?");
  if (code) {
    const supabase = createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(
        `${origin}${isRecovery ? "/reset-password" : next}`
      );
    }
    if (isRecovery) {
      return NextResponse.redirect(`${origin}/forgot-password?error=expired`);
    }
  } else if (isRecovery) {
    // Recovery link with no usable code (already used / expired / malformed).
    return NextResponse.redirect(`${origin}/forgot-password?error=expired`);
  }
  return NextResponse.redirect(`${origin}/sign-in?error=confirm`);
}
