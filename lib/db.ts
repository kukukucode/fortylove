import { createClient } from "@supabase/supabase-js";

function createDbClient(url: string, key: string) {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// The client is stateless for our use (no persisted session), so one instance
// per environment configuration is enough instead of rebuilding it per call.
let cached: { url: string; key: string; client: ReturnType<typeof createDbClient> } | null = null;

export function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase環境変数が設定されていません");
  if (cached?.url !== url || cached.key !== key) {
    cached = { url, key, client: createDbClient(url, key) };
  }
  return cached.client;
}
