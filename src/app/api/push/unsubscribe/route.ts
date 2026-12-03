/**
 * DELETE /api/push/unsubscribe — remove this device's push
 * subscription. Signed-in users only (401 otherwise); only the
 * caller's own rows can be deleted (RLS + the user_id filter).
 * Idempotent: deleting an endpoint that isn't stored still
 * returns ok.
 */
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function DELETE(req: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  let endpoint: unknown = null;
  try {
    endpoint = (await req.json())?.endpoint ?? null;
  } catch {
    // No body — nothing to delete.
  }
  if (typeof endpoint === "string" && endpoint.length > 0) {
    const { error } = await supabase
      .from("push_subscriptions")
      .delete()
      .eq("user_id", user.id)
      .eq("endpoint", endpoint);
    if (error) {
      console.error("push unsubscribe failed:", error.message);
      return NextResponse.json(
        { error: "Couldn't remove the push subscription." },
        { status: 500 },
      );
    }
  }
  return NextResponse.json({ ok: true });
}
