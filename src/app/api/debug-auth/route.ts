import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";

/** Temporary diagnostic: what does the SERVER see after sign-in? */
export async function GET() {
  const cookieStore = cookies();
  const names = cookieStore.getAll().map((c) => c.name);
  const supabase = createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  let profile: unknown = null;
  let profileError: string | null = null;
  if (user) {
    const { data, error: pErr } = await supabase
      .from("profiles")
      .select("email, role, is_founder")
      .eq("id", user.id)
      .single();
    profile = data;
    profileError = pErr?.message ?? null;
  }
  return NextResponse.json({
    cookieNames: names,
    hasUser: !!user,
    userEmail: user?.email ?? null,
    userId: user?.id ?? null,
    getUserError: error?.message ?? null,
    profile,
    profileError,
  });
}
