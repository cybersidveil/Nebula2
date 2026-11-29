"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import Avatar, { isPlus } from "./Avatar";
import MembershipPanel from "./MembershipPanel";
import { BANNERS } from "@/lib/banners";
import { SITE } from "@/lib/site";
import { OWN_COLS } from "@/utils/cols";
import type { DmPolicy, Profile } from "@/utils/types";

type Client = ReturnType<typeof createClient>;
export type SettingsTab = "profile" | "privacy" | "account" | "membership" | "help";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "profile", label: "Profile" },
  { id: "privacy", label: "Privacy" },
  { id: "account", label: "Account" },
  { id: "membership", label: "Membership" },
  { id: "help", label: "Help and legal" },
];
const COLORS = ["#7c8cff", "#ff7ca8", "#7cf0c8", "#ffc66b", "#b07cff", "#6bd5ff"];
const DM_OPTIONS: { v: DmPolicy; t: string; d: string }[] = [
  { v: "everyone", t: "Everyone", d: "Anyone who shares a server with you can message you." },
  { v: "following", t: "People I follow", d: "Only people you follow can start a new conversation." },
  { v: "nobody", t: "Nobody", d: "No one can start a new conversation. Existing ones continue." },
];

/** Crops to a centred square and shrinks to 256px so profile pictures stay small and fast. */
async function toSquareBlob(file: File, size = 256): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d")!.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not process that image"))), "image/webp", 0.9)
  );
}

export default function SettingsModal({
  me,
  supabase,
  blockedCount,
  initialTab,
  onClose,
  onSaved,
  onPlusChanged,
  onUnblockAll,
  onLoggedOut,
  notify,
}: {
  me: Profile;
  supabase: Client;
  blockedCount: number;
  initialTab: SettingsTab;
  onClose: () => void;
  onSaved: (p: Profile) => void;
  onPlusChanged: (plusUntil: string | null) => void;
  onUnblockAll: () => void;
  onLoggedOut: () => void;
  notify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [username, setUsername] = useState(me.username);
  const [name, setName] = useState(me.display_name ?? "");
  const [bio, setBio] = useState(me.bio ?? "");
  const [color, setColor] = useState(me.avatar_color);
  const [banner, setBanner] = useState<string | null>(me.banner ?? null);
  const [pendingDp, setPendingDp] = useState<{ blob: Blob; url: string } | null>(null);
  const [removeDp, setRemoveDp] = useState(false);
  const [stats, setStats] = useState<{ followers: number; following: number } | null>(null);
  const [email, setEmail] = useState<string>("");
  const [newPass, setNewPass] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [perm, setPerm] = useState<string>(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  const fileRef = useRef<HTMLInputElement>(null);
  const plus = isPlus(me);

  useEffect(() => {
    supabase.rpc("profile_stats", { uid: me.id }).then(({ data }) => {
      const r = (data as { followers: number; following: number }[] | null)?.[0];
      if (r) setStats({ followers: Number(r.followers), following: Number(r.following) });
    });
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? ""));
  }, [supabase, me.id]);

  useEffect(() => () => { if (pendingDp) URL.revokeObjectURL(pendingDp.url); }, [pendingDp]);

  function go(t: SettingsTab) {
    setTab(t);
    setError(null);
  }

  async function pickDp(f: File | undefined) {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return setError("Use a PNG, JPG or WebP image");
    if (f.size > 10 * 1024 * 1024) return setError("Image is too large");
    try {
      const blob = await toSquareBlob(f);
      setPendingDp({ blob, url: URL.createObjectURL(blob) });
      setRemoveDp(false);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const previewUrl = removeDp ? null : pendingDp?.url ?? me.avatar_url ?? null;

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let avatar_url: string | null = me.avatar_url ?? null;
      const oldPath = avatar_url?.split("/avatars/")[1];
      if (pendingDp) {
        const path = `${me.id}/avatar-${Date.now()}.webp`;
        const { error: upErr } = await supabase.storage.from("avatars").upload(path, pendingDp.blob, { contentType: "image/webp" });
        if (upErr) throw upErr;
        avatar_url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
      } else if (removeDp) {
        avatar_url = null;
      }
      const { data, error } = await supabase
        .from("profiles")
        .update({
          username: username.trim().toLowerCase(),
          display_name: name.trim() || null,
          bio: bio.trim() || null,
          avatar_color: color,
          avatar_url,
          banner: plus ? banner : null,
        })
        .eq("id", me.id)
        .select(OWN_COLS)
        .single();
      if (error) throw error;
      if (oldPath && oldPath !== avatar_url?.split("/avatars/")[1]) {
        supabase.storage.from("avatars").remove([oldPath]).then(() => {});
      }
      setPendingDp(null);
      setRemoveDp(false);
      onSaved(data as Profile);
      notify("Profile saved");
    } catch (err) {
      const e = err as { code?: string; message?: string };
      setError(
        e.code === "23505" ? "That username is taken."
        : e.code === "23514" ? "Use 2 to 24 letters, numbers, _ or . for the username, and up to 40 characters for the name."
        : e.message ?? "Could not save"
      );
    } finally {
      setBusy(false);
    }
  }

  async function savePrivacy(patch: { dm_policy?: DmPolicy; show_online?: boolean }) {
    const { data, error } = await supabase.from("profiles").update(patch).eq("id", me.id).select(OWN_COLS).single();
    if (error) return notify(error.message);
    onSaved(data as Profile);
    notify("Saved");
  }

  async function downloadData() {
    setBusy(true);
    const { data, error } = await supabase.rpc("export_my_data");
    setBusy(false);
    if (error) return notify(error.message);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `nebula-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.updateUser({ password: newPass });
    setBusy(false);
    if (error) return setError(error.message);
    setNewPass("");
    notify("Password changed");
  }

  async function logoutEverywhere() {
    await supabase.auth.signOut({ scope: "global" });
    onLoggedOut();
  }

  async function deleteAccount() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("delete_my_account");
    if (error) {
      setBusy(false);
      return setError(error.message);
    }
    await supabase.auth.signOut();
    onLoggedOut();
  }

  const draft = { username: username || me.username, display_name: name, avatar_color: color, avatar_url: previewUrl };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="glass modal wide-modal settings">
        <div className="tabs scroll" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={"tab" + (tab === t.id ? " on" : "")} onClick={() => go(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === "profile" && (
          <form className="stack" onSubmit={saveProfile}>
            <div className="dp-row">
              <Avatar p={draft} large />
              <div className="dp-actions">
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden
                  onChange={(e) => { pickDp(e.target.files?.[0]); e.target.value = ""; }} />
                <button type="button" className="btn small" onClick={() => fileRef.current?.click()}>Upload photo</button>
                {previewUrl && <button type="button" className="btn small" onClick={() => { setPendingDp(null); setRemoveDp(true); }}>Remove</button>}
                <div className="hint">Square crop, shown as a circle.</div>
              </div>
            </div>
            <div className="stats static">
              <span><b>{stats?.followers ?? "–"}</b> Followers</span>
              <span><b>{stats?.following ?? "–"}</b> Following</span>
            </div>
            <div>
              <label className="lbl" htmlFor="set-name">Name</label>
              <input id="set-name" className="field" value={name} maxLength={40} placeholder="Your name" onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className="lbl" htmlFor="set-username">Username</label>
              <input id="set-username" className="field" value={username} maxLength={24} required minLength={2}
                onChange={(e) => setUsername(e.target.value.replace(/[^A-Za-z0-9_.]/g, ""))} />
            </div>
            <div>
              <label className="lbl" htmlFor="set-bio">Bio</label>
              <input id="set-bio" className="field" value={bio} maxLength={160} placeholder="A line about you" onChange={(e) => setBio(e.target.value)} />
              <div className="hint">{bio.length}/160</div>
            </div>
            <div>
              <div className="lbl">Colour (used when you have no photo)</div>
              <div className="swatches">
                {COLORS.map((c) => (
                  <button type="button" key={c} aria-label={`Colour ${c}`} aria-pressed={color === c}
                    className={"swatch" + (color === c ? " on" : "")} style={{ background: c }} onClick={() => setColor(c)} />
                ))}
              </div>
            </div>
            <div>
              <div className="lbl">Profile banner {plus ? "" : "(Plus)"}</div>
              <div className="banners">
                {BANNERS.map((b) => (
                  <button type="button" key={b.key} disabled={!plus} aria-label={b.label} aria-pressed={banner === b.key}
                    className={"banner-opt" + (banner === b.key ? " on" : "")} style={{ background: b.css }}
                    onClick={() => setBanner(banner === b.key ? null : b.key)} />
                ))}
              </div>
              {!plus && (
                <div className="hint">
                  Banners are part of {SITE.name} Plus. <button type="button" className="link" onClick={() => go("membership")}>See Plus</button>
                </div>
              )}
            </div>
            {error && <div className="err">{error}</div>}
            <div className="modal-actions">
              <button type="button" className="btn" onClick={onClose}>Close</button>
              <button className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </form>
        )}

        {tab === "privacy" && (
          <div className="stack">
            <div>
              <div className="lbl">Who can start a direct message with you</div>
              <div className="radios">
                {DM_OPTIONS.map((o) => (
                  <label key={o.v} className={"radio" + ((me.dm_policy ?? "everyone") === o.v ? " on" : "")}>
                    <input type="radio" name="dm" checked={(me.dm_policy ?? "everyone") === o.v} onChange={() => savePrivacy({ dm_policy: o.v })} />
                    <span><b>{o.t}</b><span className="sub">{o.d}</span></span>
                  </label>
                ))}
              </div>
            </div>

            <label className="row-between toggle">
              <span>
                <span className="lbl">Show when I am online</span>
                <span className="sub">If off, you appear offline to everyone.</span>
              </span>
              <input type="checkbox" checked={me.show_online !== false} onChange={(e) => savePrivacy({ show_online: e.target.checked })} />
            </label>

            <div className="row-between">
              <div>
                <div className="lbl">Blocked users</div>
                <div className="sub">{blockedCount === 0 ? "You have not blocked anyone." : `${blockedCount} blocked`}</div>
              </div>
              {blockedCount > 0 && <button className="btn" onClick={onUnblockAll}>Unblock all</button>}
            </div>

            <div className="row-between">
              <div>
                <div className="lbl">Download my data</div>
                <div className="sub">A file with your profile, messages, follows and payments.</div>
              </div>
              <button className="btn" onClick={downloadData} disabled={busy}>Download</button>
            </div>

            <p className="hint">
              What we collect and why is in the <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>. We show no ads and do not sell your data.
            </p>
            <div className="modal-actions"><button className="btn" onClick={onClose}>Close</button></div>
          </div>
        )}

        {tab === "account" && (
          <div className="stack">
            <div>
              <div className="lbl">Email</div>
              <div className="sub">{email || "Loading…"}</div>
            </div>

            <form className="stack" onSubmit={changePassword}>
              <div className="lbl">Change password</div>
              <div className="row">
                <input className="field" type="password" aria-label="New password" placeholder="New password (min 6 characters)"
                  value={newPass} minLength={6} onChange={(e) => setNewPass(e.target.value)} />
                <button className="btn" disabled={busy || newPass.length < 6}>Change</button>
              </div>
            </form>

            <div className="row-between">
              <div>
                <div className="lbl">Desktop notifications</div>
                <div className="sub">
                  {perm === "granted" ? "On. You get alerts for messages you are not looking at."
                    : perm === "denied" ? "Blocked in your browser settings."
                    : perm === "unsupported" ? "Not supported in this browser."
                    : "Get alerts for messages you are not looking at."}
                </div>
              </div>
              {perm === "default" && <button className="btn" onClick={async () => setPerm(await Notification.requestPermission())}>Turn on</button>}
            </div>

            <div className="row-between">
              <div>
                <div className="lbl">Sign out everywhere</div>
                <div className="sub">Ends your session on every device, including this one.</div>
              </div>
              <button className="btn" onClick={logoutEverywhere}>Sign out</button>
            </div>

            <div className="danger-zone">
              <div className="lbl">Delete account</div>
              <div className="sub">
                Permanently deletes your profile, your messages and every server you own. Remaining Plus time is lost and is not refunded.
                This cannot be undone. Type DELETE to confirm.
              </div>
              <div className="row">
                <input className="field" aria-label="Type DELETE to confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="DELETE" />
                <button className="btn danger-btn" disabled={confirmText !== "DELETE" || busy} onClick={deleteAccount}>Delete</button>
              </div>
            </div>
            {error && <div className="err">{error}</div>}
            <div className="modal-actions"><button className="btn" onClick={onClose}>Close</button></div>
          </div>
        )}

        {tab === "membership" && (
          <>
            <MembershipPanel supabase={supabase} me={me} onPlusChanged={onPlusChanged} notify={notify} />
            <div className="modal-actions"><button className="btn" onClick={onClose}>Close</button></div>
          </>
        )}

        {tab === "help" && (
          <div className="stack">
            <div>
              <div className="lbl">Policies</div>
              <div className="linklist">
                <a href="/terms" target="_blank" rel="noreferrer">Terms of Service</a>
                <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>
                <a href="/refund" target="_blank" rel="noreferrer">Cancellation and Refund Policy</a>
                <a href="/guidelines" target="_blank" rel="noreferrer">Community Guidelines</a>
                <a href="/delivery" target="_blank" rel="noreferrer">Delivery Policy</a>
                <a href="/about" target="_blank" rel="noreferrer">About {SITE.name}</a>
              </div>
            </div>
            <div>
              <div className="lbl">Support</div>
              <p className="sub">Email <a href={`mailto:${SITE.email}`}>{SITE.email}</a>. We reply within 2 business days.</p>
            </div>
            <div>
              <div className="lbl">Grievance Officer</div>
              <p className="sub">{SITE.officer}, {SITE.officerTitle}. {SITE.email}. Complaints are acknowledged within 24 hours.</p>
            </div>
            <div>
              <div className="lbl">Your consent</div>
              <p className="sub">
                {me.terms_accepted_at
                  ? `You accepted the terms (version ${me.terms_version ?? "n/a"}) on ${new Date(me.terms_accepted_at).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}.`
                  : "No acceptance recorded yet."}
              </p>
            </div>
            <div className="modal-actions"><button className="btn" onClick={onClose}>Close</button></div>
          </div>
        )}
      </div>
    </div>
  );
}
