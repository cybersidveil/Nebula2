"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import Avatar, { displayName, isPlus, PlusMark } from "./Avatar";
import { bannerCss } from "@/lib/banners";
import type { Member, Profile } from "@/utils/types";

type Client = ReturnType<typeof createClient>;
type Row = Profile & { is_following: boolean };
type Stats = { followers: number; following: number; is_following: boolean };

export default function ProfileCard({
  supabase,
  meId,
  member,
  iAmOwner,
  canMod,
  isBlocked,
  onClose,
  onMessage,
  onBlock,
  onUnblock,
  onReport,
  onEdit,
  onMod,
  notify,
}: {
  supabase: Client;
  meId: string;
  member: Member;
  iAmOwner: boolean;
  canMod: boolean;
  isBlocked: boolean;
  onClose: () => void;
  onMessage: (id: string) => void;
  onBlock: (id: string) => void;
  onUnblock: (id: string) => void;
  onReport: (id: string) => void;
  onEdit: () => void;
  onMod: (kind: "kick" | "ban" | "admin" | "member") => void;
  notify: (msg: string) => void;
}) {
  // The card can navigate to other people from the followers/following lists.
  const [view, setView] = useState<Profile>(member.profiles);
  const [stats, setStats] = useState<Stats>({ followers: 0, following: 0, is_following: false });
  const [list, setList] = useState<{ kind: "followers" | "following"; rows: Row[] | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const isMe = view.id === meId;
  const isOriginal = view.id === member.user_id;

  const loadStats = useCallback(
    async (id: string) => {
      const { data } = await supabase.rpc("profile_stats", { uid: id });
      const r = (data as Stats[] | null)?.[0];
      if (r) setStats({ followers: Number(r.followers), following: Number(r.following), is_following: r.is_following });
    },
    [supabase]
  );

  useEffect(() => {
    setStats({ followers: 0, following: 0, is_following: false });
    loadStats(view.id);
  }, [view.id, loadStats]);

  async function toggleFollow() {
    if (busy || isMe) return;
    setBusy(true);
    const was = stats.is_following;
    setStats((s) => ({ ...s, is_following: !was, followers: s.followers + (was ? -1 : 1) }));
    const { error } = was
      ? await supabase.from("follows").delete().match({ follower_id: meId, following_id: view.id })
      : await supabase.from("follows").insert({ follower_id: meId, following_id: view.id });
    if (error) {
      setStats((s) => ({ ...s, is_following: was, followers: s.followers + (was ? 1 : -1) }));
      notify(error.message);
    }
    setBusy(false);
  }

  async function openList(kind: "followers" | "following") {
    setList({ kind, rows: null });
    const { data, error } = await supabase.rpc("follow_list", { uid: view.id, kind });
    if (error) {
      notify(error.message);
      setList(null);
      return;
    }
    setList({ kind, rows: (data ?? []) as Row[] });
  }

  async function toggleRow(r: Row) {
    if (r.id === meId) return;
    const { error } = r.is_following
      ? await supabase.from("follows").delete().match({ follower_id: meId, following_id: r.id })
      : await supabase.from("follows").insert({ follower_id: meId, following_id: r.id });
    if (error) return notify(error.message);
    setList((l) =>
      l && l.rows ? { ...l, rows: l.rows.map((x) => (x.id === r.id ? { ...x, is_following: !r.is_following } : x)) } : l
    );
    loadStats(view.id);
  }

  function openProfile(r: Row) {
    setView(r);
    setList(null);
  }

  // ---------- followers / following list ----------
  if (list) {
    return (
      <div className="glass modal wide-modal">
        <div className="row-between">
          <h3>{list.kind === "followers" ? "Followers" : "Following"}</h3>
          <span className="sub">{displayName(view)}</span>
        </div>
        <div className="results">
          {list.rows === null && <p className="sub">Loading…</p>}
          {list.rows?.length === 0 && (
            <p className="sub">{list.kind === "followers" ? "No followers yet." : "Not following anyone yet."}</p>
          )}
          {list.rows?.map((r) => (
            <div key={r.id} className="person">
              <button className="person-main" onClick={() => openProfile(r)}>
                <Avatar p={r} small />
                <span className="trunc">
                  <b>{displayName(r)}</b> <span className="sub">@{r.username}</span>
                </span>
              </button>
              {r.id !== meId && (
                <button className={"btn small" + (r.is_following ? "" : " primary")} onClick={() => toggleRow(r)}>
                  {r.is_following ? "Following" : "Follow"}
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={() => setList(null)}>Back</button>
        </div>
      </div>
    );
  }

  // ---------- profile ----------
  return (
    <div className="glass modal profile-card">
      {isPlus(view) && bannerCss(view.banner) && <div className="pc-banner" style={{ background: bannerCss(view.banner)! }} />}
      <div className="pc-head">
        <Avatar p={view} large />
        <div className="trunc">
          <div className="pc-name">{displayName(view)}<PlusMark p={view} /></div>
          <div className="sub">
            @{view.username}
            {isOriginal && member.role !== "member" ? ` · ${member.role === "owner" ? "Owner" : "Admin"}` : ""}
          </div>
        </div>
      </div>

      {view.bio && <p className="bio">{view.bio}</p>}

      <div className="stats">
        <button onClick={() => openList("followers")}>
          <b>{stats.followers}</b> <span>Followers</span>
        </button>
        <button onClick={() => openList("following")}>
          <b>{stats.following}</b> <span>Following</span>
        </button>
      </div>

      <div className="pc-actions">
        {isMe ? (
          <button className="btn primary" onClick={onEdit}>Edit profile</button>
        ) : (
          <>
            <button className={"btn" + (stats.is_following ? "" : " primary")} disabled={busy || isBlocked} onClick={toggleFollow}>
              {stats.is_following ? "Following" : "Follow"}
            </button>
            <button className="btn" onClick={() => onMessage(view.id)}>Message</button>
            {isBlocked ? (
              <button className="btn" onClick={() => onUnblock(view.id)}>Unblock</button>
            ) : (
              <button className="btn" onClick={() => onBlock(view.id)}>Block</button>
            )}
            <button className="btn" onClick={() => onReport(view.id)}>Report</button>
          </>
        )}
      </div>

      {isOriginal && canMod && (
        <div className="pc-mod">
          <div className="lbl">Moderation</div>
          <div className="pc-actions">
            {iAmOwner &&
              (member.role === "member" ? (
                <button className="btn" onClick={() => onMod("admin")}>Make admin</button>
              ) : (
                <button className="btn" onClick={() => onMod("member")}>Remove admin</button>
              ))}
            <button className="btn" onClick={() => onMod("kick")}>Kick</button>
            <button className="btn danger-btn" onClick={() => onMod("ban")}>Ban</button>
          </div>
        </div>
      )}

      <div className="modal-actions">
        {!isOriginal && <button className="btn" onClick={() => setView(member.profiles)}>Back</button>}
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
