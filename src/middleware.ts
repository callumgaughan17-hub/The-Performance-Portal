import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Stage 1 middleware: refreshes the Supabase auth session on every request.
 * It also redirects a signed-in visitor on "/" straight to their
 * dashboard by role (coach -> /coach, pupil -> /pupil) — the home
 * page itself is static and does no auth work, so this replaces the
 * redirect the page used to do after rendering itself. Only "/" is
 * redirected; every other route passes through untouched, and the
 * auth callback is unaffected. If Supabase is not configured,
 * requests pass through untouched so the setup / landing page can
 * still render with its instructions.
 */
export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return NextResponse.next();

  // Signed-out visitors carry no Supabase auth cookie, so there is
  // no session to refresh, no remember-me sign-out to enforce and
  // no dashboard redirect to make. Skipping the auth round trip
  // entirely keeps public pages (home, coaches, privacy, sign-in)
  // fast for prospects. Anyone with an auth cookie — including an
  // expired one needing refresh — takes the full path below,
  // unchanged.
  const hasAuthCookie = request.cookies
    .getAll()
    .some(
      (c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"),
    );
  if (!hasAuthCookie) {
    // Signed-in areas bounce straight to sign-in — the pages do
    // exactly this when there is no session, but doing it here
    // avoids rendering (and streaming) a shell first.
    const path = request.nextUrl.pathname;
    if (
      path === "/coach" ||
      path.startsWith("/coach/") ||
      path === "/pupil" ||
      path.startsWith("/pupil/") ||
      path === "/owner" ||
      path.startsWith("/owner/") ||
      path === "/darts" ||
      path.startsWith("/darts/")
    ) {
      const signIn = request.nextUrl.clone();
      signIn.pathname = "/sign-in";
      signIn.search = "";
      return NextResponse.redirect(signIn);
    }
    return NextResponse.next();
  }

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
  // Signed-in users landing on "/" go straight to their dashboard
  // by role. Only "/" is redirected; every other route passes
  // through untouched below.
  if (request.nextUrl.pathname === "/") {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, is_founder")
        .eq("id", user.id)
        .single();
      const role = profile?.role;
      // Hidden darts module (Stage 1): founders can view the
      // homepage sport picker via /?sport=1 instead of being
      // redirected to their dashboard. Everyone else — and
      // founders without the flag — keeps the usual redirect, so
      // the header logo stays a "back to dashboard" button.
      if (
        profile?.is_founder &&
        request.nextUrl.searchParams.get("sport") === "1"
      ) {
        return supabaseResponse;
      }
      if (role === "coach" || role === "pupil") {
        const redirectUrl = request.nextUrl.clone();
        redirectUrl.pathname = `/${role}`;
        redirectUrl.search = "";
        const redirectResponse = NextResponse.redirect(redirectUrl);
        // Carry any refreshed session cookies onto the redirect
        // response so a token refresh is not lost on the way.
        for (const cookie of supabaseResponse.cookies.getAll()) {
          redirectResponse.cookies.set(cookie.name, cookie.value, {
            path: cookie.path,
            maxAge: cookie.maxAge,
            expires: cookie.expires,
            httpOnly: cookie.httpOnly,
            secure: cookie.secure,
            sameSite: cookie.sameSite,
            domain: cookie.domain,
          });
        }
        return redirectResponse;
      }
    }
    return supabaseResponse;
  }
  await supabase.auth.getUser();
  return supabaseResponse;
}

export const config = {
  matcher: [
    // Everything except static assets and PWA files (service
    // worker, workbox, manifest, robots, sitemap) — none of those
    // need a session refresh.
    "/((?!_next/static|_next/image|favicon.ico|sw.js|workbox-.*|worker-.*|manifest.webmanifest|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|json|js|webmanifest|map)$).*)",
  ],
};
