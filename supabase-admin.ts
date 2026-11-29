import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client. SERVER ONLY: it bypasses Row Level Security.
 * Never import this from a client component and never prefix its key with NEXT_PUBLIC_.
 */
export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("SUPABASE_SECRET_KEY is not set");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
