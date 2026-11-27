import { createBrowserClient } from "@supabase/ssr";

/**
 * Browser Supabase client. Uses only the public anon key.
 * If env vars are missing (before setup), this throws a clear error
 * instead of silently failing — see README.md Stage 1 setup.
 */
export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "Supabase is not configured yet. Copy .env.example to .env.local and add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (see README.md)."
    );
  }
  return createBrowserClient(url, anonKey);
}
