import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Stage 1 middleware: refreshes the Supabase auth session on every request.
 * It does NOT block any route yet — role-based redirects live in the
 * dashboard pages themselves (coach -> /coach, pupil -> /pupil).
 * If Supabase is not configured, requests pass through untouched so the
 * setup / landing page can still render with its instructions.
 */
export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return NextResponse.next();

  let supabaseResponse = NextResponse.next({ request });
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(
        cookiesToSet: { name: string; value: string; options: CookieOptions }[]
      ) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });
  // "Stay signed in" unchecked: the sign-in page sets a session cookie
  // (tpp-session-alive, dropped by the browser on close) and a
  // persistent tpp-remember-me=0 flag. If the flag says "don't
  // remember" and the alive cookie is gone, this is a new browser
  // session after a close — sign out before any page renders. (The
  // auth cookies themselves always carry a long max-age — the
  // library forces it — so the alive cookie is the signal that the
  // browser was closed.)
  const rememberMe = request.cookies.get("tpp-remember-me")?.value;
  const sessionAlive = request.cookies.get("tpp-session-alive")?.value;
  if (rememberMe === "0" && !sessionAlive) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      // Local scope only: clear this browser's session without
      // signing the user out on their other devices (the default
      // global scope would revoke every session they have).
      await supabase.auth.signOut({ scope: "local" });
      return supabaseResponse;
    }
  }
  await supabase.auth.getUser();
  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
