import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." });

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply(401, { error: "Sign in as the Owner first." });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return reply(500, { error: "Staff provisioning is not configured on the server." });

  const token = authorization.slice("Bearer ".length);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return reply(401, { error: "Your session is invalid. Please sign in again." });

  const { data: owner, error: ownerError } = await admin
    .from("staff_profiles")
    .select("role,is_active")
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (ownerError || owner?.role !== "owner" || owner.is_active !== true) {
    return reply(403, { error: "Only an active PCR Owner can create staff accounts." });
  }

  let body: { displayName?: string; email?: string; password?: string; role?: string };
  try { body = await req.json(); } catch { return reply(400, { error: "Invalid request body." }); }

  const displayName = body.displayName?.trim() ?? "";
  const email = body.email?.trim().toLowerCase() ?? "";
  const password = body.password ?? "";
  const role = body.role ?? "";
  if (!displayName || displayName.length > 100) return reply(400, { error: "Enter a valid staff name (maximum 100 characters)." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return reply(400, { error: "Enter a valid email address." });
  if (password.length < 12 || password.length > 128) return reply(400, { error: "Use a temporary password of at least 12 characters." });
  if (!["manager", "sales", "stock"].includes(role)) return reply(400, { error: "Choose Manager, Sales or Stock. Owner access cannot be granted from this screen." });

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: displayName },
  });
  if (createError || !created.user) return reply(400, { error: createError?.message ?? "Could not create the login." });

  const { error: profileError } = await admin.from("staff_profiles").insert({
    user_id: created.user.id,
    display_name: displayName,
    role,
    is_active: true,
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return reply(500, { error: "The staff profile could not be saved. The new login was rolled back. Please try again." });
  }

  return reply(200, {
    success: true,
    staff: { userId: created.user.id, email, displayName, role },
  });
});
