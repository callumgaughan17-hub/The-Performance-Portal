/**
 * POST /api/push/subscribe — save this device's push subscription.
 *
 * Signed-in users only (401 otherwise). Body is the browser's
 * PushSubscription JSON { endpoint, keys: { p256dh, auth } }.
 * Upserted by endpoint, so re-subscribing the same device updates
 * the stored keys instead of duplicating the row. RLS on
 * push_subscriptions only lets a user write their own rows.
 *
 * GET /api/push/subscribe?endpoint=… — is this browser's
 * subscription actually registered server-side? The toggle asks
 * this on mount: a failed subscribe POST used to leave the box
 * showing ticked with no server row, so the toggle never trusts
 * the browser alone.
 */
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const endpoint = new URL(req.url).searchParams.get("endpoint");
  if (!endpoint) {
    return NextResponse.json({ error: "Missing endpoint." }, { status: 400 });
  }
  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("id")
    .eq("user_id", user.id)
    .eq("endpoint", endpoint)
    .limit(1);
  if (error) {
    console.error("push subscribe check failed:", error.message);
    return NextResponse.json(
      { error: "Couldn't check the push subscription." },
      { status: 500 },
    );
  }
  return NextResponse.json({ registered: (data?.length ?? 0) > 0 });
}

export async function POST(req: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const sub = body as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  const endpoint = sub.endpoint;
  const p256dh = sub.keys?.p256dh;
  const auth = sub.keys?.auth;
  if (
    typeof endpoint !== "string" ||
    endpoint.length === 0 ||
    typeof p256dh !== "string" ||
    p256dh.length === 0 ||
    typeof auth !== "string" ||
    auth.length === 0
  ) {
    return NextResponse.json(
      { error: "A push subscription needs an endpoint, p256dh and auth." },
      { status: 400 },
    );
  }

  const { error } = await supabase.from("push_subscriptions").upsert(
    { user_id: user.id, endpoint, p256dh, auth },
    { onConflict: "endpoint" },
  );
  if (error) {
    console.error("push subscribe failed:", error.message);
    return NextResponse.json(
      { error: "Couldn't save the push subscription." },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true });
}
