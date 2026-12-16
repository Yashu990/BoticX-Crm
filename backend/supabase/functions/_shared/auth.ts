import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
// Legacy anon key is injected automatically; projects using only the new API keys can set
// SUPABASE_PUBLISHABLE_KEY as a function secret instead.
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

export type AppRole = "super_admin" | "hr" | "manager" | "accounts" | "employee";

/** Service-role client: bypasses RLS. Use only after requireRole(). */
export function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Verifies the caller's JWT and that they hold at least one of `roles`. */
export async function requireRole(
  req: Request,
  roles: AppRole[],
): Promise<{ user: User; userClient: SupabaseClient }> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) throw new HttpError(401, "Missing Authorization header");

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: { user }, error } = await userClient.auth.getUser();
  if (error || !user) throw new HttpError(401, "Invalid or expired session");

  const { data: allowed, error: rpcError } = await userClient.rpc("has_any_role", { _roles: roles });
  if (rpcError) throw new HttpError(500, rpcError.message);
  if (!allowed) throw new HttpError(403, "You do not have permission to perform this action");

  return { user, userClient };
}
