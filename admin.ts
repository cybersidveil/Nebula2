import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { createHash } from "node:crypto";
import { adminClient } from "@/lib/supabase-admin";

/**
 * SERVER ONLY. Every /api/admin route and the /admin page call requireAdmin().
 * The browser is never trusted: the admin check happens here on every request,
 * against the platform_admins table, using the service-role client.
 */
export type AdminCtx = { userId: string; email: string | null; db: ReturnType<typeof adminClient>; viaKey?: number };
export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export async function getAdmin(request?: Request): Promise<AdminCtx | null> {
  try {
    // API key access (scripts, cron). The key is hashed before lookup; revoked keys and keys of removed admins fail.
    const auth = request?.headers.get("authorization");
    if (auth?.startsWith("Bearer nbk_")) {
      const db = adminClient();
      const { data: k } = await db.from("admin_api_keys").select("id, created_by").eq("key_hash", sha256(auth.slice(7).trim())).is("revoked_at", null).maybeSingle();
      if (!k?.created_by) return null;
      const { data: still } = await db.from("platform_admins").select("user_id").eq("user_id", k.created_by).maybeSingle();
      if (!still) return null;
      await db.from("admin_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", k.id);
      return { userId: k.created_by, email: null, db, viaKey: k.id };
    }
    const supabase = createClient(await cookies());
    const {
      data: { user },
    } = await supabase.auth.getUser(); // validates the JWT with Supabase, not just the cookie
    if (!user) return null;
    const db = adminClient();
    const { data } = await db.from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle();
    if (!data) return null;
    return { userId: user.id, email: user.email ?? null, db };
  } catch {
    return null;
  }
}

// CSRF guard for state-changing requests: the Origin header must match our own host.
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

// Best-effort per-admin rate limit (in memory, per server instance).
const hits = new Map<string, number[]>();
export function rateLimited(key: string, max = 60, windowMs = 60_000): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  return list.length > max;
}

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
export const fileHeaders = (type: string, name: string): Record<string, string> => ({
  ...NO_STORE,
  "Content-Type": type,
  "Content-Disposition": `attachment; filename="${name}"`,
});

/** Common gate for every admin API route. Returns either a Response to send back, or the admin context. */
export async function guard(request: Request, opts?: { max?: number; key?: string }): Promise<Response | AdminCtx> {
  const bearer = request.headers.get("authorization")?.startsWith("Bearer nbk_");
  // Browser (cookie) requests need a same-origin check. Key requests carry no cookie, so CSRF does not apply.
  if (!bearer && request.method !== "GET" && !sameOrigin(request)) return json({ error: "Bad origin" }, 403);
  const admin = await getAdmin(request);
  // 404, not 403: do not reveal that an admin area exists
  if (!admin) return json({ error: "Not found" }, 404);
  if (rateLimited(`${admin.userId}:${opts?.key ?? "api"}`, opts?.max ?? 60)) return json({ error: "Too many requests, slow down" }, 429);
  return admin;
}

/** Record an admin action. Pass IDs and counts only, never keys, tokens or passwords. */
export async function audit(admin: AdminCtx, action: string, target?: string, meta: Record<string, unknown> = {}) {
  await admin.db.from("admin_audit_log").insert({ admin_id: admin.userId, action, target: target ?? null, meta: admin.viaKey ? { ...meta, via_api_key: admin.viaKey } : meta });
}

// CSV for Excel: UTF-8 BOM (Hindi/emoji open correctly) + defence against formula injection (=, +, -, @).
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "object" ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csvRow = (cells: unknown[]) => cells.map(csvCell).join(",") + "\r\n";

export const isUuid = (s: unknown): s is string =>
  typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** Read every row of a table in pages (Supabase returns max 1000 per request). Order must be a unique key. */
export async function* pages(
  db: AdminCtx["db"],
  table: string,
  order: string[],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  filter?: (q: any) => any,
  size = 1000,
  cap = Infinity,
): AsyncGenerator<Record<string, unknown>[]> {
  let from = 0;
  while (from < cap) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q: any = db.from(table).select("*");
    if (filter) q = filter(q);
    for (const col of order) q = q.order(col, { ascending: true });
    const { data, error } = await q.range(from, from + size - 1);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return;
    yield data as Record<string, unknown>[];
    if (data.length < size) return;
    from += size;
  }
}
