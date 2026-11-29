"use client";

import { useCallback, useEffect, useState } from "react";

/* All data goes through /api/admin/*. This component holds no keys and no
   permissions of its own: every request is re-checked on the server. */

type Tab = "overview" | "users" | "servers" | "messages" | "logins" | "reports" | "offers" | "data" | "api" | "audit";
type Stats = { users: number; newUsers: number; servers: number; messages: number; openReports: number; banned: number; plus: number; revenuePaise: number; paidOrders: number; offersOn: number };
type U = { id: string; username: string; display_name: string | null; email: string | null; last_sign_in_at: string | null; created_at: string; plus_until: string | null; ban: { reason: string | null; banned_at: string } | null; is_admin: boolean };
type R = { id: number; reason: string; status: string; created_at: string; reporter: string | null; reported: string | null; reported_user_id: string | null; message: { id: number; content: string; attachment_url: string | null } | null };
type O = { id: number; slug: string; title: string; body: string; cta_label: string | null; cta_url: string | null; theme: string; enabled: boolean; starts_at: string | null; ends_at: string | null };
type L = { id: number; admin_email: string | null; action: string; target: string | null; meta: Record<string, unknown>; created_at: string };

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-");
const inr = (paise: number) => "₹" + (paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 });
const isActive = (iso?: string | null) => !!iso && new Date(iso) > new Date();
const toLocalInput = (iso?: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

async function api<T = Record<string, unknown>>(path: string, init?: RequestInit): Promise<T & { error?: string }> {
  try {
    const r = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
    return await r.json();
  } catch {
    return { error: "Network error" } as T & { error?: string };
  }
}
const post = (body: Record<string, unknown>) => api<{ ok?: boolean }>("/api/admin", { method: "POST", body: JSON.stringify(body) });

async function download(path: string, body: unknown, fallbackName: string) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error ?? "Download failed");
  }
  const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export default function AdminPanel({ email }: { email: string }) {
  const [tab, setTab] = useState<Tab>("overview");
  const [toast, setToast] = useState<string | null>(null);
  const say = (m: string) => { setToast(m); setTimeout(() => setToast(null), 3500); };
  const tabs: [Tab, string][] = [["overview", "Overview"], ["users", "Users"], ["servers", "Servers"], ["messages", "Messages"], ["logins", "Logins"], ["reports", "Reports"], ["offers", "Offers"], ["data", "Backup & Export"], ["api", "API keys"], ["audit", "Audit log"]];

  return (
    <div className="adm">
      <div className="stage"><i className="orb o1" /><i className="orb o2" /></div>
      <div className="adm-wrap">
        <header className="glass adm-head">
          <div><b>Nebula Admin</b><span className="muted"> · {email}</span></div>
          <a className="btn small" href="/channels">Back to app</a>
        </header>
        <nav className="glass adm-tabs">
          {tabs.map(([k, l]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}
        </nav>
        <main className="glass adm-main">
          {tab === "overview" && <Overview />}
          {tab === "users" && <Users say={say} />}
          {tab === "servers" && <Servers say={say} />}
          {tab === "messages" && <Messages say={say} />}
          {tab === "logins" && <Logins />}
          {tab === "reports" && <Reports say={say} />}
          {tab === "offers" && <Offers say={say} />}
          {tab === "data" && <Data say={say} />}
          {tab === "api" && <ApiKeys say={say} />}
          {tab === "audit" && <Audit />}
        </main>
      </div>
      {toast && <div className="toast glass">{toast}</div>}
    </div>
  );
}

function Overview() {
  const [s, setS] = useState<Stats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<Stats>("/api/admin?view=stats").then((d) => (d.error ? setErr(d.error) : setS(d))); }, []);
  if (err) return <p className="err">{err}</p>;
  if (!s) return <p className="muted">Loading…</p>;
  const cards: [string, string | number, string?][] = [
    ["Total users", s.users, `${s.newUsers} new in 7 days`], ["Servers", s.servers], ["Messages", s.messages],
    ["Open reports", s.openReports, "Check the Reports tab"], ["Banned users", s.banned], ["Active Plus", s.plus],
    ["Revenue (paid)", inr(s.revenuePaise), `${s.paidOrders} orders`], ["Offer popups ON", s.offersOn],
  ];
  return <div className="adm-cards">{cards.map(([k, v, sub]) => <div key={k} className="adm-card"><span>{k}</span><b>{v}</b>{sub && <small>{sub}</small>}</div>)}</div>;
}

function Users({ say }: { say: (m: string) => void }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ users: U[]; total: number; pageSize: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewId, setView] = useState<string | null>(null);
  const load = useCallback(async (query = q, p = page) => {
    const d = await api<{ users: U[]; total: number; pageSize: number }>(`/api/admin?view=users&q=${encodeURIComponent(query)}&page=${p}`);
    if (d.error) say(d.error); else setData(d);
  }, [q, page, say]);
  useEffect(() => { load("", 0); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const run = async (body: Record<string, unknown>, okMsg: string) => {
    setBusy(true);
    const d = await post(body);
    setBusy(false);
    if (d.error) return say(d.error);
    say(okMsg); load();
  };
  const ban = (u: U) => { const reason = prompt(`Ban @${u.username}? Reason (optional, private):`); if (reason !== null) run({ action: "ban", userId: u.id, reason }, "User banned"); };
  const plus = (u: U) => { const d = prompt(`Give @${u.username} how many days of Plus?`, "30"); if (d) run({ action: "grant_plus", userId: u.id, days: Number(d) }, "Plus granted"); };
  const del = (u: U) => { const c = prompt(`This permanently deletes @${u.username} and all their data.\nType the username to confirm:`); if (c) run({ action: "delete_user", userId: u.id, confirm: c }, "Account deleted"); };

  return (
    <>
      <form className="adm-row" onSubmit={(e) => { e.preventDefault(); setPage(0); load(q, 0); }}>
        <input className="field" placeholder="Search username, email or user id" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn primary" type="submit">Search</button>
      </form>
      {!data ? <p className="muted">Loading…</p> : (
        <div className="adm-scroll"><table className="adm-table">
          <thead><tr><th>User</th><th>Email</th><th>Joined</th><th>Last login</th><th>Plus</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{data.users.map((u) => (
            <tr key={u.id}>
              <td><b>@{u.username}</b>{u.is_admin && <span className="pill ok">admin</span>}<br /><small className="muted">{u.display_name ?? ""}</small></td>
              <td>{u.email ?? "-"}</td><td>{fmt(u.created_at)}</td><td>{fmt(u.last_sign_in_at)}</td>
              <td>{isActive(u.plus_until) ? `till ${fmt(u.plus_until)}` : "-"}</td>
              <td>{u.ban ? <span className="pill bad" title={u.ban.reason ?? ""}>banned</span> : <span className="pill ok">active</span>}</td>
              <td className="adm-actions">
                <button className="btn small primary" onClick={() => setView(u.id)}>View</button>
                {!u.is_admin && (u.ban
                  ? <button className="btn small" disabled={busy} onClick={() => run({ action: "unban", userId: u.id }, "User unbanned")}>Unban</button>
                  : <button className="btn small danger-btn" disabled={busy} onClick={() => ban(u)}>Ban</button>)}
                <button className="btn small" disabled={busy} onClick={() => plus(u)}>+ Plus</button>
                {isActive(u.plus_until) && <button className="btn small" disabled={busy} onClick={() => run({ action: "revoke_plus", userId: u.id }, "Plus removed")}>- Plus</button>}
                {!u.is_admin && <button className="btn small danger-btn" disabled={busy} onClick={() => del(u)}>Delete</button>}
              </td>
            </tr>))}
            {data.users.length === 0 && <tr><td colSpan={7} className="muted">No users found</td></tr>}
          </tbody></table></div>
      )}
      {viewId && <UserDetail id={viewId} say={say} onClose={() => { setView(null); load(); }} />}
      {data && data.total > data.pageSize && (
        <div className="adm-row">
          <button className="btn small" disabled={page === 0} onClick={() => { setPage(page - 1); load(q, page - 1); }}>Prev</button>
          <span className="muted">Page {page + 1} of {Math.ceil(data.total / data.pageSize)} · {data.total} users</span>
          <button className="btn small" disabled={(page + 1) * data.pageSize >= data.total} onClick={() => { setPage(page + 1); load(q, page + 1); }}>Next</button>
        </div>)}
    </>
  );
}

function Reports({ say }: { say: (m: string) => void }) {
  const [status, setStatus] = useState("open");
  const [list, setList] = useState<R[] | null>(null);
  const load = useCallback(async (st = status) => {
    const d = await api<{ reports: R[] }>(`/api/admin?view=reports&status=${st}`);
    if (d.error) say(d.error); else setList(d.reports);
  }, [status, say]);
  useEffect(() => { load(status); }, [status, load]);
  const act = async (body: Record<string, unknown>, msg: string) => { const d = await post(body); if (d.error) return say(d.error); say(msg); load(); };

  return (
    <>
      <div className="adm-row">{["open", "resolved", "dismissed", "all"].map((s) => <button key={s} className={`btn small ${status === s ? "primary" : ""}`} onClick={() => setStatus(s)}>{s}</button>)}</div>
      {!list ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="muted">Nothing here</p> : list.map((r) => (
        <div key={r.id} className="adm-item">
          <div><b>#{r.id}</b> <span className={`pill ${r.status === "open" ? "bad" : "ok"}`}>{r.status}</span> <small className="muted">{fmt(r.created_at)}</small></div>
          <div>@{r.reporter ?? "?"} reported @{r.reported ?? "unknown"}: “{r.reason}”</div>
          {r.message && <blockquote>{r.message.content || "(attachment only)"}</blockquote>}
          <div className="adm-actions">
            {r.status === "open" && <>
              <button className="btn small" onClick={() => act({ action: "report_status", id: r.id, status: "resolved" }, "Marked resolved")}>Resolve</button>
              <button className="btn small" onClick={() => act({ action: "report_status", id: r.id, status: "dismissed" }, "Dismissed")}>Dismiss</button>
            </>}
            {r.message && <button className="btn small danger-btn" onClick={() => confirm("Delete this message for everyone?") && act({ action: "delete_message", id: r.message!.id }, "Message deleted")}>Delete message</button>}
            {r.reported_user_id && <button className="btn small danger-btn" onClick={() => { const reason = prompt(`Ban @${r.reported}? Reason:`, r.reason); if (reason !== null) act({ action: "ban", userId: r.reported_user_id, reason }, "User banned"); }}>Ban user</button>}
          </div>
        </div>))}
    </>
  );
}

const EMPTY: Partial<O> = { slug: "", title: "", body: "", cta_label: "See Plus", cta_url: "/channels", theme: "default" };

function Offers({ say }: { say: (m: string) => void }) {
  const [list, setList] = useState<O[] | null>(null);
  const [edit, setEdit] = useState<Partial<O> | null>(null);
  const load = useCallback(async () => { const d = await api<{ offers: O[] }>("/api/admin?view=offers"); if (d.error) say(d.error); else setList(d.offers); }, [say]);
  useEffect(() => { load(); }, [load]);
  const toggle = async (o: O) => { const d = await post({ action: "offer_toggle", id: o.id, enabled: !o.enabled }); if (d.error) return say(d.error); say(o.enabled ? "Offer OFF" : "Offer ON, users will see it now"); load(); };
  const save = async () => {
    const e = edit!;
    const d = await post({ action: "offer_save", ...e, starts_at: e.starts_at ? new Date(e.starts_at).toISOString() : "", ends_at: e.ends_at ? new Date(e.ends_at).toISOString() : "" });
    if (d.error) return say(d.error);
    say("Offer saved"); setEdit(null); load();
  };
  const set = (k: keyof O, v: string) => setEdit((p) => ({ ...p, [k]: v }));

  return (
    <>
      <div className="adm-row"><span className="muted">Switch a popup ON or OFF. Users see it once; they can close it.</span><button className="btn small primary" onClick={() => setEdit({ ...EMPTY })}>+ New offer</button></div>
      {!list ? <p className="muted">Loading…</p> : list.map((o) => (
        <div key={o.id} className="adm-item adm-offer">
          <div><b>{o.title}</b> <small className="muted">({o.slug}, {o.theme})</small><br /><small>{o.body}</small>
            {(o.starts_at || o.ends_at) && <><br /><small className="muted">Window: {fmt(o.starts_at)} to {fmt(o.ends_at)}</small></>}</div>
          <div className="adm-actions">
            <button className={`switch ${o.enabled ? "on" : ""}`} onClick={() => toggle(o)} aria-pressed={o.enabled}><i /> {o.enabled ? "ON" : "OFF"}</button>
            <button className="btn small" onClick={() => setEdit({ ...o, starts_at: toLocalInput(o.starts_at), ends_at: toLocalInput(o.ends_at) })}>Edit</button>
            <button className="btn small danger-btn" onClick={async () => { if (!confirm("Delete this offer?")) return; const d = await post({ action: "offer_delete", id: o.id }); if (d.error) say(d.error); else load(); }}>Delete</button>
          </div>
        </div>))}
      {edit && (
        <div className="adm-form">
          <h4>{edit.id ? "Edit offer" : "New offer"}</h4>
          <input className="field" placeholder="Slug, e.g. diwali-2026" value={edit.slug ?? ""} onChange={(e) => set("slug", e.target.value)} />
          <input className="field" placeholder="Title (max 80)" maxLength={80} value={edit.title ?? ""} onChange={(e) => set("title", e.target.value)} />
          <textarea className="field" placeholder="Message (max 300)" maxLength={300} rows={3} value={edit.body ?? ""} onChange={(e) => set("body", e.target.value)} />
          <div className="adm-row"><input className="field" placeholder="Button text" maxLength={30} value={edit.cta_label ?? ""} onChange={(e) => set("cta_label", e.target.value)} />
            <input className="field" placeholder="Button link (https://… or /path)" value={edit.cta_url ?? ""} onChange={(e) => set("cta_url", e.target.value)} /></div>
          <div className="adm-row"><select className="field" value={edit.theme} onChange={(e) => set("theme", e.target.value)}>{["default", "diwali", "holi", "sale"].map((t) => <option key={t}>{t}</option>)}</select></div>
          <div className="adm-row"><label className="muted">Start (optional)<input className="field" type="datetime-local" value={edit.starts_at ?? ""} onChange={(e) => set("starts_at", e.target.value)} /></label>
            <label className="muted">End (optional)<input className="field" type="datetime-local" value={edit.ends_at ?? ""} onChange={(e) => set("ends_at", e.target.value)} /></label></div>
          <div className="adm-row"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={() => setEdit(null)}>Cancel</button></div>
        </div>)}
    </>
  );
}

function Data({ say }: { say: (m: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [f, setF] = useState({ dataset: "users", from: "", to: "", status: "", plus: "", banned: "", q: "" });
  const run = async (key: string, path: string, body: unknown, name: string) => {
    setBusy(key);
    try { await download(path, body, name); say("Download started"); } catch (e) { say((e as Error).message); }
    setBusy(null);
  };
  const upd = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const statuses: Record<string, string[]> = { payments: ["created", "paid", "failed", "refunded"], reports: ["open", "resolved", "dismissed"] };

  return (
    <>
      <section className="adm-item">
        <h4>1-click database backup</h4>
        <p className="muted">Downloads every table (users, servers, messages, payments, reports, offers…) as one compressed .json.gz file. Store it somewhere private: it contains personal data. Uploaded images/files are not inside it.</p>
        <button className="btn primary" disabled={!!busy} onClick={() => run("backup", "/api/admin/backup", {}, "nebula-backup.json.gz")}>{busy === "backup" ? "Preparing… (can take a minute)" : "Download backup now"}</button>
      </section>
      <section className="adm-item">
        <h4>Excel export (with filters)</h4>
        <div className="adm-row">
          <select className="field" value={f.dataset} onChange={(e) => setF({ dataset: e.target.value, from: f.from, to: f.to, status: "", plus: "", banned: "", q: "" })}>
            <option value="users">Users</option><option value="payments">Payments</option><option value="reports">Reports</option><option value="messages">Messages (max 50,000)</option>
          </select>
          <label className="muted">From<input className="field" type="date" value={f.from} onChange={(e) => upd("from", e.target.value)} /></label>
          <label className="muted">To<input className="field" type="date" value={f.to} onChange={(e) => upd("to", e.target.value)} /></label>
        </div>
        <div className="adm-row">
          {statuses[f.dataset] && <select className="field" value={f.status} onChange={(e) => upd("status", e.target.value)}><option value="">Any status</option>{statuses[f.dataset].map((s) => <option key={s}>{s}</option>)}</select>}
          {f.dataset === "users" && <>
            <select className="field" value={f.plus} onChange={(e) => upd("plus", e.target.value)}><option value="">Plus: any</option><option value="active">Plus active</option><option value="none">No Plus</option></select>
            <select className="field" value={f.banned} onChange={(e) => upd("banned", e.target.value)}><option value="">Banned: any</option><option value="yes">Banned</option><option value="no">Not banned</option></select>
            <input className="field" placeholder="Username contains" value={f.q} onChange={(e) => upd("q", e.target.value)} />
          </>}
        </div>
        <button className="btn primary" disabled={!!busy} onClick={() => run("export", "/api/admin/export", { dataset: f.dataset, filters: f }, "nebula-export.csv")}>{busy === "export" ? "Preparing…" : "Download Excel file"}</button>
        <p className="muted"><small>File opens directly in Excel. Dates use Indian time. Every download is written to the Audit log.</small></p>
      </section>
    </>
  );
}

function Audit() {
  const [log, setLog] = useState<L[] | null>(null);
  useEffect(() => { api<{ log: L[] }>("/api/admin?view=audit").then((d) => setLog(d.log ?? [])); }, []);
  if (!log) return <p className="muted">Loading…</p>;
  return (
    <div className="adm-scroll"><table className="adm-table">
      <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
      <tbody>{log.map((r) => <tr key={r.id}><td>{fmt(r.created_at)}</td><td>{r.admin_email ?? "-"}</td><td><code>{r.action}</code></td><td className="trunc">{r.target ?? ""}</td><td><small className="muted">{Object.keys(r.meta ?? {}).length ? JSON.stringify(r.meta) : ""}</small></td></tr>)}</tbody>
    </table></div>
  );
}

/* ------------------------------------------------------------ full user record */
type Detail = {
  profile: Record<string, unknown> & { username: string; display_name: string | null; bio: string | null; plus_until: string | null; age_confirmed_at: string | null; terms_version: string | null; terms_accepted_at: string | null };
  auth: { email: string | null; phone: string | null; created_at: string; last_sign_in_at: string | null; email_confirmed_at: string | null; providers: string[] };
  ban: { reason: string | null; banned_at: string } | null; is_admin: boolean;
  servers: { id: string; name: string; role: string; joined_at: string }[]; dm_count: number;
  logins: { ip: string | null; user_agent: string | null; created_at: string }[];
  payments: { plan: string; amount_paise: number; status: string; razorpay_payment_id: string | null; created_at: string }[];
  reports: { filed: number; against: { id: number; reason: string; status: string; created_at: string }[] };
  counts: { messages: number; followers: number; following: number };
  recent_messages: { id: number; content: string; created_at: string; where: string }[];
};

function UserDetail({ id, say, onClose }: { id: string; say: (m: string) => void; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const load = useCallback(async () => { const r = await api<Detail>(`/api/admin?view=user&id=${id}`); if (r.error) { say(r.error); onClose(); } else setD(r); }, [id, say, onClose]);
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);
  const run = async (body: Record<string, unknown>, ok: string) => { const r = await post({ ...body, userId: id }); if (r.error) return say(r.error); say(ok); load(); };
  if (!d) return <div className="adm-back"><div className="glass adm-modal"><p className="muted">Loading…</p></div></div>;
  const row = (k: string, v: React.ReactNode) => <tr key={k}><td className="muted">{k}</td><td>{v}</td></tr>;
  return (
    <div className="adm-back" onClick={onClose}>
      <div className="glass adm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="adm-row"><h3 style={{ margin: 0, flex: 1 }}>@{d.profile.username} {d.ban && <span className="pill bad">banned</span>} {d.is_admin && <span className="pill ok">admin</span>}</h3><button className="btn small" onClick={onClose}>Close</button></div>
        {!d.is_admin && (
          <div className="adm-actions">
            {d.ban ? <button className="btn small" onClick={() => run({ action: "unban" }, "Unbanned")}>Unban</button>
              : <button className="btn small danger-btn" onClick={() => { const r = prompt("Ban reason (private):"); if (r !== null) run({ action: "ban", reason: r }, "Banned"); }}>Ban</button>}
            <button className="btn small" onClick={() => confirm("Log this user out of every device?") && run({ action: "revoke_sessions" }, "Logged out everywhere (live tokens expire within an hour)")}>Force logout</button>
            <button className="btn small" onClick={() => { const n = prompt("Days of Plus to give:", "30"); if (n) run({ action: "grant_plus", days: Number(n) }, "Plus granted"); }}>+ Plus</button>
            <button className="btn small" onClick={() => { setTimeout(() => { navigator.clipboard?.writeText(id); say("User id copied"); }); }}>Copy id</button>
          </div>)}
        <h4>Account</h4>
        <table className="adm-table"><tbody>
          {row("User id", <code>{id}</code>)}{row("Email", d.auth.email ?? "-")}{row("Phone", d.auth.phone ?? "-")}
          {row("Joined", fmt(d.auth.created_at))}{row("Last login", fmt(d.auth.last_sign_in_at))}
          {row("Email verified", d.auth.email_confirmed_at ? fmt(d.auth.email_confirmed_at) : "No")}
          {row("Login method", d.auth.providers.join(", ") || "-")}{row("Display name", d.profile.display_name ?? "-")}{row("Bio", d.profile.bio ?? "-")}
          {row("Plus until", isActive(d.profile.plus_until) ? fmt(d.profile.plus_until) : "-")}
          {row("Age confirmed", fmt(d.profile.age_confirmed_at))}{row("Terms accepted", d.profile.terms_version ? `${d.profile.terms_version}, ${fmt(d.profile.terms_accepted_at)}` : "-")}
          {d.ban && row("Ban", `${fmt(d.ban.banned_at)}: ${d.ban.reason ?? "no reason"}`)}
          {row("Activity", `${d.counts.messages} messages, ${d.counts.followers} followers, ${d.counts.following} following, ${d.servers.length} servers, ${d.dm_count} DM chats`)}
          {row("Reports", `filed ${d.reports.filed}, against them ${d.reports.against.length}`)}
        </tbody></table>
        <h4>Login history</h4>
        {d.logins.length === 0 ? <p className="muted"><small>No sessions recorded yet. History starts after schema_v6 is installed; “Last login” above always works.</small></p> :
          <div className="adm-scroll"><table className="adm-table"><thead><tr><th>When</th><th>IP</th><th>Device</th></tr></thead><tbody>{d.logins.map((l, i) => <tr key={i}><td>{fmt(l.created_at)}</td><td>{l.ip ?? "-"}</td><td><small>{l.user_agent ?? "-"}</small></td></tr>)}</tbody></table></div>}
        <h4>Servers</h4>
        {d.servers.length ? <ul className="adm-ul">{d.servers.map((x) => <li key={x.id}><b>{x.name}</b> <small className="muted">{x.role}, joined {fmt(x.joined_at)}</small></li>)}</ul> : <p className="muted">None</p>}
        <h4>Payments</h4>
        {d.payments.length ? <ul className="adm-ul">{d.payments.map((p, i) => <li key={i}>{fmt(p.created_at)}: {p.plan} {inr(p.amount_paise)} <span className={`pill ${p.status === "paid" ? "ok" : "bad"}`}>{p.status}</span></li>)}</ul> : <p className="muted">None</p>}
        <h4>Reports against this user</h4>
        {d.reports.against.length ? <ul className="adm-ul">{d.reports.against.map((r) => <li key={r.id}>#{r.id} {r.reason} <span className="pill">{r.status}</span></li>)}</ul> : <p className="muted">None</p>}
        <h4>Recent messages (public servers)</h4>
        {d.recent_messages.length ? d.recent_messages.map((m) => <div key={m.id}><small className="muted">{fmt(m.created_at)} · {m.where}</small><blockquote>{m.content || "(attachment)"}</blockquote></div>) : <p className="muted">None</p>}
        <p className="muted"><small>Private DM contents are not shown here. A DM message appears only inside a report that a participant filed.</small></p>
        {!d.is_admin && <div className="adm-row"><button className="btn small danger-btn" onClick={() => { const c = prompt(`Permanently delete @${d.profile.username} and all their data?\nType the username to confirm:`); if (c) run({ action: "delete_user", confirm: c }, "Account deleted").then(onClose); }}>Delete account</button></div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ servers */
function Servers({ say }: { say: (m: string) => void }) {
  const [q, setQ] = useState(""); const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; pageSize: number; servers: { id: string; name: string; owner: string | null; owner_id: string; members: number; invite_code: string; created_at: string }[] } | null>(null);
  const [open, setOpen] = useState<{ server: { id: string; name: string; invite_code: string }; channels: { id: string; name: string }[]; messages: number; members: { user_id: string; username: string | null; role: string; joined_at: string }[] } | null>(null);
  const load = useCallback(async (query = q, p = page) => { const d = await api<NonNullable<typeof data>>(`/api/admin?view=servers&q=${encodeURIComponent(query)}&page=${p}`); if (d.error) say(d.error); else setData(d); }, [q, page, say]);
  useEffect(() => { load("", 0); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const openServer = async (id: string) => { const d = await api<NonNullable<typeof open>>(`/api/admin?view=server&id=${id}`); if (d.error) say(d.error); else setOpen(d); };
  const del = async () => { const c = prompt(`Delete server “${open!.server.name}” with all its channels and messages?\nType the server name to confirm:`); if (!c) return; const r = await post({ action: "server_delete", serverId: open!.server.id, confirm: c }); if (r.error) return say(r.error); say("Server deleted"); setOpen(null); load(); };
  return (
    <>
      <form className="adm-row" onSubmit={(e) => { e.preventDefault(); setPage(0); load(q, 0); }}><input className="field" placeholder="Search server name" value={q} onChange={(e) => setQ(e.target.value)} /><button className="btn primary" type="submit">Search</button></form>
      {!data ? <p className="muted">Loading…</p> : <div className="adm-scroll"><table className="adm-table"><thead><tr><th>Server</th><th>Owner</th><th>Members</th><th>Created</th><th></th></tr></thead><tbody>
        {data.servers.map((x) => <tr key={x.id}><td><b>{x.name}</b></td><td>@{x.owner ?? "?"}</td><td>{x.members}</td><td>{fmt(x.created_at)}</td><td><button className="btn small" onClick={() => openServer(x.id)}>Open</button></td></tr>)}
        {data.servers.length === 0 && <tr><td colSpan={5} className="muted">No servers</td></tr>}</tbody></table></div>}
      {data && data.total > data.pageSize && <div className="adm-row"><button className="btn small" disabled={page === 0} onClick={() => { setPage(page - 1); load(q, page - 1); }}>Prev</button><span className="muted">Page {page + 1} · {data.total} servers</span><button className="btn small" disabled={(page + 1) * data.pageSize >= data.total} onClick={() => { setPage(page + 1); load(q, page + 1); }}>Next</button></div>}
      {open && (
        <div className="adm-back" onClick={() => setOpen(null)}><div className="glass adm-modal" onClick={(e) => e.stopPropagation()}>
          <div className="adm-row"><h3 style={{ margin: 0, flex: 1 }}>{open.server.name}</h3><button className="btn small" onClick={() => setOpen(null)}>Close</button></div>
          <p className="muted">{open.messages} messages · invite code <code>{open.server.invite_code}</code></p>
          <h4>Channels</h4><ul className="adm-ul">{open.channels.map((c) => <li key={c.id}>#{c.name}</li>)}</ul>
          <h4>Members ({open.members.length})</h4><ul className="adm-ul">{open.members.map((m) => <li key={m.user_id}>@{m.username ?? "?"} <small className="muted">{m.role}, joined {fmt(m.joined_at)}</small></li>)}</ul>
          <div className="adm-row"><button className="btn small danger-btn" onClick={del}>Delete server</button></div>
        </div></div>)}
    </>
  );
}

/* ------------------------------------------------------------ messages (public servers) */
function Messages({ say }: { say: (m: string) => void }) {
  const [q, setQ] = useState(""); const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; pageSize: number; messages: { id: number; content: string; attachment_url: string | null; created_at: string; username: string | null; where: string }[] } | null>(null);
  const load = useCallback(async (query = q, p = page) => { const d = await api<NonNullable<typeof data>>(`/api/admin?view=messages&q=${encodeURIComponent(query)}&page=${p}`); if (d.error) say(d.error); else setData(d); }, [q, page, say]);
  useEffect(() => { load("", 0); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return (
    <>
      <form className="adm-row" onSubmit={(e) => { e.preventDefault(); setPage(0); load(q, 0); }}><input className="field" placeholder="Search message text (public servers)" value={q} onChange={(e) => setQ(e.target.value)} /><button className="btn primary" type="submit">Search</button></form>
      {!data ? <p className="muted">Loading…</p> : data.messages.map((m) => (
        <div key={m.id} className="adm-item"><small className="muted">@{m.username ?? "?"} · {m.where} · {fmt(m.created_at)}</small><div>{m.content || "(attachment)"}</div>
          <div className="adm-actions"><button className="btn small danger-btn" onClick={async () => { if (!confirm("Delete this message for everyone?")) return; const r = await post({ action: "delete_message", id: m.id }); if (r.error) say(r.error); else { say("Deleted"); load(); } }}>Delete</button></div></div>))}
      {data && data.total > data.pageSize && <div className="adm-row"><button className="btn small" disabled={page === 0} onClick={() => { setPage(page - 1); load(q, page - 1); }}>Prev</button><span className="muted">Page {page + 1} · {data.total} messages</span><button className="btn small" disabled={(page + 1) * data.pageSize >= data.total} onClick={() => { setPage(page + 1); load(q, page + 1); }}>Next</button></div>}
      <p className="muted"><small>Private DMs are intentionally not listed. They are reachable only through reports.</small></p>
    </>
  );
}

/* ------------------------------------------------------------ logins */
function Logins() {
  const [rows, setRows] = useState<{ username: string | null; email: string | null; ip: string | null; user_agent: string | null; created_at: string }[] | null>(null);
  useEffect(() => { api<{ logins: NonNullable<typeof rows> }>("/api/admin?view=logins").then((d) => setRows(d.logins ?? [])); }, []);
  if (!rows) return <p className="muted">Loading…</p>;
  return <div className="adm-scroll"><table className="adm-table"><thead><tr><th>When</th><th>User</th><th>Email</th><th>IP</th><th>Device</th></tr></thead><tbody>
    {rows.map((r, i) => <tr key={i}><td>{fmt(r.created_at)}</td><td>@{r.username ?? "?"}</td><td>{r.email ?? "-"}</td><td>{r.ip ?? "-"}</td><td><small>{r.user_agent ?? "-"}</small></td></tr>)}
    {rows.length === 0 && <tr><td colSpan={5} className="muted">No logins recorded yet (starts after schema_v6)</td></tr>}</tbody></table></div>;
}

/* ------------------------------------------------------------ API keys */
function ApiKeys({ say }: { say: (m: string) => void }) {
  const [keys, setKeys] = useState<{ id: number; name: string; prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null }[] | null>(null);
  const [name, setName] = useState(""); const [fresh, setFresh] = useState<string | null>(null);
  const load = useCallback(async () => { const d = await api<{ keys: NonNullable<typeof keys> }>("/api/admin?view=keys"); if (d.error) say(d.error); else setKeys(d.keys); }, [say]);
  useEffect(() => { load(); }, [load]);
  const create = async () => { const r = await api<{ key?: string }>("/api/admin", { method: "POST", body: JSON.stringify({ action: "key_create", name }) }); if (r.error) return say(r.error); setFresh(r.key ?? null); setName(""); load(); };
  const origin = typeof window !== "undefined" ? window.location.origin : "https://yourdomain.com";
  return (
    <>
      <div className="adm-item"><h4>Admin API</h4>
        <p className="muted">Use a key from scripts or cron jobs. Keys have full admin power, so keep them secret and revoke any that leak. Only a hash is stored here; the key is shown once.</p>
        <pre className="adm-pre">{`curl -H "Authorization: Bearer nbk_YOUR_KEY" \\\n  "${origin}/api/admin?view=stats"\n\ncurl -X POST -H "Authorization: Bearer nbk_YOUR_KEY" \\\n  ${origin}/api/admin/backup -o backup.json.gz`}</pre>
        <small className="muted">Views: stats, users, user&amp;id=, servers, server&amp;id=, messages, logins, reports, offers, audit. Actions: POST /api/admin with {`{"action": "..."}`}. Exports: POST /api/admin/export and /api/admin/backup.</small>
        <div className="adm-row"><input className="field" placeholder="Key name, e.g. nightly-backup" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /><button className="btn primary" onClick={create}>Create key</button></div>
        {fresh && <div className="adm-item"><b>Copy this key now. It will not be shown again.</b><code style={{ overflowWrap: "anywhere" }}>{fresh}</code><div><button className="btn small" onClick={() => { navigator.clipboard?.writeText(fresh); say("Copied"); }}>Copy</button> <button className="btn small" onClick={() => setFresh(null)}>I saved it</button></div></div>}
      </div>
      {!keys ? <p className="muted">Loading…</p> : keys.map((k) => (
        <div key={k.id} className="adm-item adm-offer"><div><b>{k.name}</b> <code>{k.prefix}…</code> {k.revoked_at && <span className="pill bad">revoked</span>}<br /><small className="muted">Created {fmt(k.created_at)} · last used {fmt(k.last_used_at)}</small></div>
          {!k.revoked_at && <button className="btn small danger-btn" onClick={async () => { if (!confirm("Revoke this key? Scripts using it will stop working.")) return; const r = await post({ action: "key_revoke", id: k.id }); if (r.error) say(r.error); else load(); }}>Revoke</button>}</div>))}
    </>
  );
}
