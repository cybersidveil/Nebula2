"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import MessageItem from "./MessageItem";
import SettingsModal from "./SettingsModal";
import ProfileCard from "./ProfileCard";
import Avatar, { displayName, isPlus, PlusMark } from "./Avatar";
import type { SettingsTab } from "./SettingsModal";
import { SITE } from "@/lib/site";
import { OWN_COLS } from "@/utils/cols";
import type { Channel, Member, Message, Profile, Reaction, Role, Server } from "@/utils/types";

type ModalKind =
  | "create" | "join" | "channel" | "invite"
  | "settings" | "report" | "search" | "pins" | "profile";

const MSG_COLS = "id, channel_id, user_id, content, created_at, edited_at, reply_to, attachment_url, pinned";
const MAX_FILE = 8 * 1024 * 1024;

const hueOf = (s: string) => {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
};
const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
const slug = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

const svg = (d: React.ReactNode, size = 18) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {d}
  </svg>
);
const Icon = {
  join: svg(<><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="M10 17l5-5-5-5" /><path d="M15 12H3" /></>, 20),
  gear: svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>),
  send: svg(<><path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4 20-7z" /></>),
  clip: svg(<path d="M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8" />),
  invite: svg(<><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6M22 11h-6" /></>, 16),
  search: svg(<><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></>, 16),
  pin: svg(<><path d="M12 17v5" /><path d="M9 3h6l-1 7 3 3H7l3-3z" /></>, 16),
  voice: svg(<><path d="M11 5L6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /></>, 16),
  home: svg(<><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /></>, 22),
};

function Badge({ n }: { n: number }) {
  return n > 0 ? <i className="badge">{n > 99 ? "99+" : n}</i> : null;
}

export default function ChatApp({
  me: meProp,
  initialServers,
  initialBlocked,
}: {
  me: Profile;
  initialServers: Server[];
  initialBlocked: string[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  const [me, setMe] = useState<Profile>(meProp);
  const [servers, setServers] = useState<Server[]>(initialServers);
  const firstReal = initialServers.find((s) => s.kind === "server");
  const [home, setHome] = useState(false);
  const [activeServerId, setActiveServerId] = useState<string | null>(firstReal?.id ?? null);
  const [allChannels, setAllChannels] = useState<Channel[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [dmPeers, setDmPeers] = useState<Record<string, Profile>>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [typing, setTyping] = useState<Record<string, { name: string; at: number }>>({});
  const [blocked, setBlocked] = useState<Set<string>>(new Set(initialBlocked));

  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");

  const [modal, setModal] = useState<ModalKind | null>(null);
  const [modalText, setModalText] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [reportMsg, setReportMsg] = useState<Message | null>(null);
  const [reportUser, setReportUser] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("Spam");
  const [cardMember, setCardMember] = useState<Member | null>(null);
  const [menu, setMenu] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("profile");
  const [results, setResults] = useState<Message[] | null>(null);
  const [pins, setPins] = useState<Message[]>([]);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const activeChannelRef = useRef<string | null>(null);
  const activeServerRef = useRef<string | null>(null);
  const channelsRef = useRef<Channel[]>([]);
  const membersRef = useRef<Member[]>([]);
  const blockedRef = useRef(blocked);
  const typingCh = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastTypingSent = useRef(0);

  // ---------- derived ----------
  const realServers = servers.filter((s) => s.kind === "server");
  const dms = servers.filter((s) => s.kind === "dm");
  const server = servers.find((s) => s.id === activeServerId) ?? null;
  const isDM = server?.kind === "dm";
  const showHome = home || isDM;
  const channels = allChannels.filter((c) => c.server_id === activeServerId);
  const channel = channels.find((c) => c.id === activeChannelId) ?? null;
  const myRole: Role | undefined = members.find((m) => m.user_id === me.id)?.role;
  const isMod = !isDM && (myRole === "owner" || myRole === "admin");
  const peer = isDM && server ? dmPeers[server.id] : undefined;

  const profileOf = useCallback((id: string) => members.find((m) => m.user_id === id)?.profiles, [members]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  const chServer = useMemo(() => new Map(allChannels.map((c) => [c.id, c.server_id])), [allChannels]);
  const serverUnread = useMemo(() => {
    const o: Record<string, number> = {};
    for (const [cid, n] of Object.entries(unread)) {
      const sid = chServer.get(cid);
      if (sid && n > 0) o[sid] = (o[sid] ?? 0) + n;
    }
    return o;
  }, [unread, chServer]);
  const dmUnread = dms.reduce((a, d) => a + (serverUnread[d.id] ?? 0), 0);

  // ---------- ref sync ----------
  useEffect(() => { activeChannelRef.current = activeChannelId; }, [activeChannelId]);
  useEffect(() => { activeServerRef.current = activeServerId; }, [activeServerId]);
  useEffect(() => { channelsRef.current = allChannels; }, [allChannels]);
  useEffect(() => { membersRef.current = members; }, [members]);
  useEffect(() => { blockedRef.current = blocked; }, [blocked]);

  // ---------- helpers ----------
  const markRead = useCallback(
    (channelId: string) => {
      supabase
        .from("read_states")
        .upsert({ user_id: me.id, channel_id: channelId, last_read_at: new Date().toISOString() })
        .then(() => {});
    },
    [supabase, me.id]
  );

  const loadMembers = useCallback(
    async (sid: string) => {
      const { data } = await supabase
        .from("server_members")
        .select("user_id, role, profiles(id, username, display_name, avatar_url, avatar_color, bio, plus_until, banner)")
        .eq("server_id", sid);
      if (activeServerRef.current === sid) setMembers((data ?? []) as unknown as Member[]);
    },
    [supabase]
  );

  const refreshServers = useCallback(async () => {
    const { data } = await supabase
      .from("server_members")
      .select("joined_at, servers(id, name, invite_code, owner_id, kind)")
      .eq("user_id", me.id)
      .order("joined_at");
    const list = ((data ?? []) as unknown as { servers: Server | null }[])
      .map((m) => m.servers)
      .filter(Boolean) as Server[];
    setServers(list);
  }, [supabase, me.id]);

  const notifyMsg = useCallback((m: Message) => {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const ch = channelsRef.current.find((c) => c.id === m.channel_id);
    const author = membersRef.current.find((x) => x.user_id === m.user_id)?.profiles.username ?? "New message";
    new Notification(ch && ch.name !== "chat" ? `${author} in #${ch.name}` : author, {
      body: m.content || "Sent an image",
    });
  }, []);

  // ---------- load all channels, unread counts and DM peers ----------
  const serverKey = servers.map((s) => s.id).join(",");
  useEffect(() => {
    const ids = servers.map((s) => s.id);
    if (!ids.length) {
      setAllChannels([]);
      return;
    }
    const dmIds = servers.filter((s) => s.kind === "dm").map((s) => s.id);
    let cancelled = false;
    (async () => {
      const [{ data: ch }, { data: un }, dmRes] = await Promise.all([
        supabase.from("channels").select("id, server_id, name").in("server_id", ids).order("created_at"),
        supabase.rpc("unread_counts"),
        dmIds.length
          ? supabase
              .from("server_members")
              .select("server_id, profiles(id, username, display_name, avatar_url, avatar_color, bio, plus_until, banner)")
              .in("server_id", dmIds)
              .neq("user_id", me.id)
          : Promise.resolve({ data: [] as unknown[] }),
      ]);
      if (cancelled) return;
      setAllChannels((ch ?? []) as Channel[]);
      const u: Record<string, number> = {};
      ((un ?? []) as { channel_id: string; unread: number }[]).forEach((r) => (u[r.channel_id] = Number(r.unread)));
      setUnread(u);
      const peers: Record<string, Profile> = {};
      ((dmRes.data ?? []) as unknown as { server_id: string; profiles: Profile }[]).forEach((r) => {
        peers[r.server_id] = r.profiles;
      });
      setDmPeers(peers);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey, supabase, me.id]);

  // ---------- pick a channel when the server changes ----------
  useEffect(() => {
    if (!activeServerId) {
      setActiveChannelId(null);
      return;
    }
    setActiveChannelId((prev) => {
      const list = allChannels.filter((c) => c.server_id === activeServerId);
      return list.some((c) => c.id === prev) ? prev : list[0]?.id ?? null;
    });
  }, [activeServerId, allChannels]);

  useEffect(() => {
    if (!activeServerId) {
      setMembers([]);
      return;
    }
    setMembers([]);
    loadMembers(activeServerId);
  }, [activeServerId, loadMembers]);

  // ---------- realtime: one inbox for messages, reactions, channels, members ----------
  useEffect(() => {
    const sub = supabase
      .channel("inbox")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (p) => {
        const m = p.new as Message;
        const fromOther = m.user_id !== me.id && !blockedRef.current.has(m.user_id);
        if (m.channel_id === activeChannelRef.current) {
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
          markRead(m.channel_id);
        } else if (fromOther) {
          setUnread((u) => ({ ...u, [m.channel_id]: (u[m.channel_id] ?? 0) + 1 }));
        }
        if (fromOther && (document.hidden || m.channel_id !== activeChannelRef.current)) notifyMsg(m);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, (p) => {
        const m = p.new as Message;
        setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, (p) => {
        const id = (p.old as { id: number }).id;
        setMessages((prev) => prev.filter((x) => x.id !== id));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "message_reactions" }, (p) => {
        const r = p.new as Reaction;
        setReactions((prev) =>
          prev.some((x) => x.message_id === r.message_id && x.user_id === r.user_id && x.emoji === r.emoji)
            ? prev
            : [...prev, r]
        );
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "message_reactions" }, (p) => {
        const r = p.old as Reaction;
        setReactions((prev) =>
          prev.filter((x) => !(x.message_id === r.message_id && x.user_id === r.user_id && x.emoji === r.emoji))
        );
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "channels" }, (p) => {
        const c = p.new as Channel;
        setAllChannels((prev) => (prev.some((x) => x.id === c.id) ? prev : [...prev, c]));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "server_members" }, (p) => {
        const r = p.new as { server_id: string; user_id: string };
        if (r.user_id === me.id) refreshServers();
        else if (r.server_id === activeServerRef.current) loadMembers(r.server_id);
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "server_members" }, (p) => {
        const r = p.old as { server_id: string; user_id: string };
        if (r.user_id === me.id) {
          setServers((prev) => prev.filter((s) => s.id !== r.server_id));
          if (activeServerRef.current === r.server_id) setActiveServerId(null);
          setToast("You are no longer in that server");
        } else if (r.server_id === activeServerRef.current) {
          loadMembers(r.server_id);
        }
      })
      .subscribe();
    return () => {
      supabase.removeChannel(sub);
    };
  }, [supabase, me.id, markRead, notifyMsg, loadMembers, refreshServers]);

  // ---------- messages for the open channel ----------
  useEffect(() => {
    setMessages([]);
    setReactions([]);
    setReplyTo(null);
    setEditingId(null);
    if (!activeChannelId) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("messages")
        .select(MSG_COLS)
        .eq("channel_id", activeChannelId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (cancelled) return;
      const list = ((data ?? []) as Message[]).reverse();
      setMessages((prev) => {
        const ids = new Set(list.map((m) => m.id));
        return [...list, ...prev.filter((x) => !ids.has(x.id))];
      });
      if (list.length) {
        const { data: rx } = await supabase
          .from("message_reactions")
          .select("message_id, user_id, emoji")
          .in("message_id", list.map((m) => m.id));
        if (!cancelled) setReactions((prev) => [...((rx ?? []) as Reaction[]), ...prev]);
      }
      markRead(activeChannelId);
      setUnread((u) => ({ ...u, [activeChannelId]: 0 }));
    })();
    return () => { cancelled = true; };
  }, [activeChannelId, supabase, markRead]);

  // ---------- presence ----------
  useEffect(() => {
    if (!activeServerId) return;
    const ch = supabase.channel(`presence:${activeServerId}`, { config: { presence: { key: me.id } } });
    ch.on("presence", { event: "sync" }, () => setOnline(new Set(Object.keys(ch.presenceState())))).subscribe(
      async (status) => {
        if (status === "SUBSCRIBED" && me.show_online !== false) await ch.track({ at: Date.now() });
      }
    );
    return () => { supabase.removeChannel(ch); };
  }, [activeServerId, me.id, me.show_online, supabase]);

  // ---------- typing indicator ----------
  useEffect(() => {
    if (!activeChannelId) return;
    const ch = supabase.channel(`typing:${activeChannelId}`);
    ch.on("broadcast", { event: "typing" }, ({ payload }) => {
      if (payload.id === me.id) return;
      setTyping((t) => ({ ...t, [payload.id]: { name: payload.name, at: Date.now() } }));
    }).subscribe();
    typingCh.current = ch;
    return () => {
      typingCh.current = null;
      supabase.removeChannel(ch);
      setTyping({});
    };
  }, [activeChannelId, me.id, supabase]);

  useEffect(() => {
    const t = setInterval(() => {
      setTyping((prev) => {
        const now = Date.now();
        const next: typeof prev = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (now - v.at < 3500) next[k] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages.length]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // ---------- actions ----------
  function onDraft(v: string) {
    setDraft(v);
    const now = Date.now();
    if (v && now - lastTypingSent.current > 2000) {
      lastTypingSent.current = now;
      typingCh.current?.send({ type: "broadcast", event: "typing", payload: { id: me.id, name: me.username } });
    }
  }

  function pickFile(f: File | undefined) {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) return setToast("Only PNG, JPG, WebP or GIF images");
    if (f.size > MAX_FILE) return setToast("Image is over 8 MB");
    setFile(f);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if ((!text && !file) || !activeChannelId || busy) return;
    setBusy(true);
    try {
      let attachment_url: string | null = null;
      if (file) {
        const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = `${me.id}/${Date.now()}-${safe}`;
        const { error: upErr } = await supabase.storage.from("attachments").upload(path, file, { contentType: file.type });
        if (upErr) throw upErr;
        attachment_url = supabase.storage.from("attachments").getPublicUrl(path).data.publicUrl;
      }
      const { data, error } = await supabase
        .from("messages")
        .insert({ channel_id: activeChannelId, user_id: me.id, content: text, reply_to: replyTo?.id ?? null, attachment_url })
        .select(MSG_COLS)
        .single();
      if (error) throw error;
      setDraft("");
      setFile(null);
      setReplyTo(null);
      setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data as Message]));
    } catch (err) {
      setToast((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    if (editingId == null) return;
    const text = editText.trim();
    if (!text) return;
    const { data, error } = await supabase.from("messages").update({ content: text }).eq("id", editingId).select(MSG_COLS).single();
    if (error) setToast(error.message);
    else setMessages((prev) => prev.map((m) => (m.id === editingId ? (data as Message) : m)));
    setEditingId(null);
  }

  async function deleteMsg(m: Message) {
    const { error } = await supabase.from("messages").delete().eq("id", m.id);
    if (error) setToast(error.message);
    else setMessages((prev) => prev.filter((x) => x.id !== m.id));
  }

  async function react(m: Message, emoji: string) {
    const has = reactions.some((r) => r.message_id === m.id && r.user_id === me.id && r.emoji === emoji);
    if (has) {
      setReactions((prev) => prev.filter((r) => !(r.message_id === m.id && r.user_id === me.id && r.emoji === emoji)));
      await supabase.from("message_reactions").delete().match({ message_id: m.id, user_id: me.id, emoji });
    } else {
      setReactions((prev) => [...prev, { message_id: m.id, user_id: me.id, emoji }]);
      const { error } = await supabase.from("message_reactions").insert({ message_id: m.id, user_id: me.id, emoji });
      if (error) setToast(error.message);
    }
  }

  async function togglePin(m: Message) {
    const { error } = await supabase.rpc("toggle_pin", { mid: m.id });
    if (error) setToast(error.message);
    else setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, pinned: !x.pinned } : x)));
  }

  async function blockUser(id: string) {
    const { error } = await supabase.from("blocks").insert({ blocker_id: me.id, blocked_id: id });
    if (error && error.code !== "23505") return setToast(error.message);
    setBlocked((prev) => new Set(prev).add(id));
    setToast("User blocked");
  }
  async function unblockUser(id: string) {
    await supabase.from("blocks").delete().match({ blocker_id: me.id, blocked_id: id });
    setBlocked((prev) => {
      const n = new Set(prev);
      n.delete(id);
      return n;
    });
  }
  async function unblockAll() {
    await supabase.from("blocks").delete().eq("blocker_id", me.id);
    setBlocked(new Set());
  }

  async function openDM(userId: string) {
    const { data, error } = await supabase.rpc("open_dm", { other: userId });
    if (error) return setToast(error.message);
    await refreshServers();
    setCardMember(null);
    setModal(null);
    setHome(true);
    setActiveServerId(data as string);
  }

  async function modAction(kind: "kick" | "ban" | "admin" | "member", m: Member) {
    if (!server) return;
    const call =
      kind === "kick" ? supabase.rpc("kick_member", { sid: server.id, target: m.user_id })
      : kind === "ban" ? supabase.rpc("ban_member", { sid: server.id, target: m.user_id })
      : supabase.rpc("set_role", { sid: server.id, target: m.user_id, new_role: kind });
    const { error } = await call;
    if (error) return setToast(error.message);
    setToast(kind === "kick" ? "Member removed" : kind === "ban" ? "Member banned" : "Role updated");
    setCardMember(null);
    setModal(null);
    loadMembers(server.id);
  }

  function openModal(kind: ModalKind) {
    setModal(kind);
    setModalText("");
    setModalError(null);
    setResults(null);
  }
  function closeModal() {
    setModal(null);
    setModalError(null);
    setReportMsg(null);
    setReportUser(null);
    setCardMember(null);
  }

  function openSettings(tab: SettingsTab) {
    setMenu(false);
    setSettingsTab(tab);
    openModal("settings");
  }
  function viewMyProfile() {
    setMenu(false);
    setCardMember({ user_id: me.id, role: myRole ?? "member", profiles: me } as Member);
    setModal("profile");
  }

  function openReport(m: Message | null, userId: string) {
    setReportMsg(m);
    setReportUser(userId);
    setReportReason("Spam");
    setModal("report");
  }

  async function submitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!activeServerId || !reportUser) return;
    setBusy(true);
    const { error } = await supabase.from("reports").insert({
      reporter_id: me.id,
      reported_user_id: reportUser,
      server_id: activeServerId,
      message_id: reportMsg?.id ?? null,
      reason: modalText.trim() ? `${reportReason}: ${modalText.trim()}` : reportReason,
    });
    setBusy(false);
    if (error) return setModalError(error.message);
    closeModal();
    setToast("Report sent. Thank you.");
  }

  async function openPins() {
    if (!activeChannelId) return;
    openModal("pins");
    const { data } = await supabase.from("messages").select(MSG_COLS).eq("channel_id", activeChannelId).eq("pinned", true).order("created_at");
    setPins((data ?? []) as Message[]);
  }

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = modalText.trim();
    if (!q || !activeChannelId) return;
    const { data } = await supabase
      .from("messages")
      .select(MSG_COLS)
      .eq("channel_id", activeChannelId)
      .ilike("content", `%${q.replace(/[%_]/g, "\\$&")}%`)
      .order("created_at", { ascending: false })
      .limit(30);
    setResults((data ?? []) as Message[]);
  }

  async function adoptServer(id: string) {
    await refreshServers();
    setHome(false);
    setActiveServerId(id);
  }

  async function submitModal(e: React.FormEvent) {
    e.preventDefault();
    if (modal === "invite") return;
    const value = modalText.trim();
    if (!value) return;
    setBusy(true);
    setModalError(null);
    try {
      if (modal === "create") {
        const { data: id, error } = await supabase.rpc("create_server", { server_name: value });
        if (error) throw error;
        await adoptServer(id as string);
      } else if (modal === "join") {
        const { data: id, error } = await supabase.rpc("join_server", { code: value });
        if (error) throw error;
        await adoptServer(id as string);
      } else if (modal === "channel" && server) {
        const name = slug(value);
        if (!name) throw new Error("Pick a valid channel name");
        const { data, error } = await supabase.from("channels").insert({ server_id: server.id, name }).select("id, server_id, name").single();
        if (error) throw error;
        setAllChannels((prev) => (prev.some((c) => c.id === data.id) ? prev : [...prev, data as Channel]));
        setActiveChannelId(data.id);
      }
      closeModal();
    } catch (err) {
      setModalError((err as Error).message || "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite() {
    if (!server) return;
    try {
      await navigator.clipboard.writeText(server.invite_code);
      setToast("Invite code copied");
    } catch {
      setToast(`Invite code: ${server.invite_code}`);
    }
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  async function confirmAge() {
    const { data, error } = await supabase
      .from("profiles")
      .update({ age_confirmed_at: new Date().toISOString(), terms_version: SITE.legalVersion, terms_accepted_at: new Date().toISOString() })
      .eq("id", me.id)
      .select(OWN_COLS)
      .single();
    if (error) return setToast(error.message);
    setMe(data as Profile);
  }

  function goHome() {
    setHome(true);
    setActiveServerId(dms[0]?.id ?? null);
  }

  const copy: Record<"create" | "join" | "channel" | "invite", { title: string; sub: string; ph: string; cta: string }> = {
    create: { title: "Create your server", sub: "A server is your space. It comes with #general and #random.", ph: "Server name", cta: "Create" },
    join: { title: "Join a server", sub: "Paste the invite code a friend sent you.", ph: "Invite code", cta: "Join" },
    channel: { title: "Create channel", sub: "Lowercase, dashes instead of spaces.", ph: "new-channel", cta: "Create" },
    invite: { title: "Invite people", sub: "Share this code. They can paste it under Join a server.", ph: "", cta: "" },
  };

  const onlineMembers = members.filter((m) => online.has(m.user_id)).sort((a, b) => a.profiles.username.localeCompare(b.profiles.username));
  const offlineMembers = members.filter((m) => !online.has(m.user_id)).sort((a, b) => a.profiles.username.localeCompare(b.profiles.username));

  const typingNames = Object.entries(typing).filter(([id]) => !blocked.has(id)).map(([, v]) => v.name);
  const typingText = typingNames.length === 0 ? "" : typingNames.length === 1 ? `${typingNames[0]} is typing…` : `${typingNames.slice(0, 2).join(" and ")} are typing…`;

  const cardIsMe = cardMember?.user_id === me.id;
  const canActOn =
    !!cardMember && !cardIsMe && isMod && cardMember.role !== "owner" && (myRole === "owner" || cardMember.role === "member");

  const title = isDM ? `@${peer?.username ?? "direct message"}` : channel ? `#${channel.name}` : "";

  return (
    <div className="stage">
      <div className="orb o1" />
      <div className="orb o2" />
      <div className="orb o3" />

      <div className="shell">
        {/* Rail */}
        <nav className="glass rail" aria-label="Servers">
          <button className={"rail-btn home" + (showHome ? " on" : "")} title="Direct messages" onClick={goHome} aria-label="Direct messages">
            {Icon.home}
            <Badge n={dmUnread} />
          </button>
          <div className="rail-sep" />
          {realServers.map((s) => (
            <button
              key={s.id}
              title={s.name}
              className={"rail-btn" + (!showHome && s.id === activeServerId ? " on" : "")}
              style={{ ["--tint" as string]: `hsl(${hueOf(s.name)} 75% 55% / 0.55)` }}
              onClick={() => {
                setHome(false);
                setActiveServerId(s.id);
              }}
            >
              {initials(s.name)}
              <Badge n={serverUnread[s.id] ?? 0} />
            </button>
          ))}
          <div className="rail-sep" />
          <button className="rail-btn ghost" title="Create a server" aria-label="Create a server" onClick={() => openModal("create")}>+</button>
          <button className="rail-btn ghost" title="Join a server" aria-label="Join a server" onClick={() => openModal("join")}>{Icon.join}</button>
          <button className="rail-btn me" title="Your profile" aria-label="Your profile" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <Avatar p={me} small />
          </button>
        </nav>

        {/* Sidebar */}
        <aside className="glass sidebar">
          {showHome ? (
            <>
              <header className="side-head"><span className="trunc">Direct messages</span></header>
              <div className="chan-list">
                {dms.length === 0 && (
                  <p className="sub pad">No conversations yet. Open a member&apos;s profile in any server and tap Message.</p>
                )}
                {dms.map((d) => {
                  const p = dmPeers[d.id];
                  return (
                    <button key={d.id} className={"chan dm" + (d.id === activeServerId ? " on" : "")} onClick={() => setActiveServerId(d.id)}>
                      <Avatar p={p} small online={p ? online.has(p.id) : undefined} />
                      <span className="trunc">{p?.username ?? "Direct message"}</span>
                      <Badge n={serverUnread[d.id] ?? 0} />
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <header className="side-head">
                <span className="trunc">{server?.name ?? "Nebula"}</span>
                {server && (
                  <button className="icon-btn" title="Invite people" aria-label="Invite people" onClick={() => openModal("invite")}>{Icon.invite}</button>
                )}
              </header>
              <div className="chan-list">
                {server && (
                  <div className="chan-title">
                    <span>TEXT CHANNELS</span>
                    {isMod && <button className="icon-btn tiny" title="Create channel" aria-label="Create channel" onClick={() => openModal("channel")}>+</button>}
                  </div>
                )}
                {channels.map((c) => (
                  <button key={c.id} className={"chan" + (c.id === activeChannelId ? " on" : "")} onClick={() => setActiveChannelId(c.id)}>
                    <span className="hash">#</span>
                    <span className="trunc">{c.name}</span>
                    <Badge n={unread[c.id] ?? 0} />
                  </button>
                ))}
                {server && (
                  <>
                    {/* PLACEHOLDER: voice rooms need LiveKit keys (see .env.example) */}
                    <div className="chan-title"><span>VOICE ROOMS</span></div>
                    <button className="chan soon" disabled title="Needs LiveKit keys">
                      <span className="hash">{Icon.voice}</span>
                      <span className="trunc">Lounge</span>
                      <span className="soon-tag">soon</span>
                    </button>
                  </>
                )}
              </div>
            </>
          )}

          <footer className="glass-soft userbar">
            <Avatar p={me} small online />
            <div className="who">
              <div className="trunc who-name">{displayName(me)}</div>
              <div className="who-sub">@{me.username}</div>
            </div>
            <button className="icon-btn" title="Settings" aria-label="Settings" onClick={() => openSettings("profile")}>{Icon.gear}</button>
          </footer>
        </aside>

        {/* Chat */}
        <main className="glass chat">
          {server && channel ? (
            <>
              <header className="chat-head">
                <span className="trunc">{title}</span>
                <span className="head-actions">
                  {!isDM && <button className="icon-btn" title="Pinned messages" aria-label="Pinned messages" onClick={openPins}>{Icon.pin}</button>}
                  <button className="icon-btn" title="Search this channel" aria-label="Search this channel" onClick={() => openModal("search")}>{Icon.search}</button>
                </span>
                {!isDM && (
                  <select className="chan-select" value={activeChannelId ?? ""} onChange={(e) => setActiveChannelId(e.target.value)} aria-label="Channel">
                    {channels.map((c) => <option key={c.id} value={c.id}># {c.name}</option>)}
                  </select>
                )}
              </header>

              <div className="msgs">
                {messages.length === 0 && (
                  <div className="empty-chan">
                    <div className="empty-title">{isDM ? `Say hi to ${peer?.username ?? "them"}` : `Welcome to #${channel.name}`}</div>
                    <div>This is the start of the conversation. Say something.</div>
                  </div>
                )}
                {messages.map((m, i) => {
                  const prev = messages[i - 1];
                  const first =
                    !prev || prev.user_id !== m.user_id || m.reply_to != null ||
                    new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() > 5 * 60 * 1000;
                  const t = m.reply_to ? byId.get(m.reply_to) : undefined;
                  const reply = m.reply_to
                    ? { name: t ? profileOf(t.user_id)?.username ?? "Unknown" : "", text: t ? t.content || "Image" : "Original message" }
                    : null;
                  return (
                    <MessageItem
                      key={m.id}
                      m={m}
                      first={first}
                      author={m.user_id === me.id ? me : profileOf(m.user_id)}
                      me={me.id}
                      reply={reply}
                      reactions={reactions.filter((r) => r.message_id === m.id)}
                      canMod={isMod}
                      isDM={!!isDM}
                      blocked={blocked.has(m.user_id)}
                      editing={editingId === m.id}
                      editText={editText}
                      setEditText={setEditText}
                      onSaveEdit={saveEdit}
                      onCancelEdit={() => setEditingId(null)}
                      onReply={() => setReplyTo(m)}
                      onEdit={() => { setEditingId(m.id); setEditText(m.content); }}
                      onDelete={() => deleteMsg(m)}
                      onReact={(em) => react(m, em)}
                      onPin={() => togglePin(m)}
                      onReport={() => openReport(m, m.user_id)}
                      onProfile={() => {
                        const mem = members.find((x) => x.user_id === m.user_id);
                        if (mem) { setCardMember(mem); setModal("profile"); }
                      }}
                    />
                  );
                })}
                <div ref={bottomRef} />
              </div>

              <div className="typing" aria-live="polite">{typingText}</div>

              {replyTo && (
                <div className="replybar">
                  <span className="trunc">Replying to <b>{profileOf(replyTo.user_id)?.username ?? "message"}</b>: {replyTo.content || "Image"}</span>
                  <button className="icon-btn tiny" aria-label="Cancel reply" onClick={() => setReplyTo(null)}>×</button>
                </div>
              )}
              {file && (
                <div className="filechip">
                  <span className="trunc">{file.name}</span>
                  <button className="icon-btn tiny" aria-label="Remove image" onClick={() => setFile(null)}>×</button>
                </div>
              )}

              <form className="glass-soft composer" onSubmit={send}>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
                <button type="button" className="icon-btn" title="Attach image" aria-label="Attach image" onClick={() => fileRef.current?.click()}>{Icon.clip}</button>
                <input value={draft} onChange={(e) => onDraft(e.target.value)} placeholder={isDM ? `Message @${peer?.username ?? ""}` : `Message #${channel.name}`} maxLength={2000} autoComplete="off" aria-label="Message" />
                <button className="send" disabled={(!draft.trim() && !file) || busy} aria-label="Send">{Icon.send}</button>
              </form>
            </>
          ) : (
            <div className="empty-main">
              <div className="brand big">Nebula</div>
              <p className="sub">
                {showHome ? "Pick a conversation, or start one from a member's profile." : servers.length === 0 ? "You are not in any server yet. Create one or join with an invite code." : "Pick a channel to start chatting."}
              </p>
              {realServers.length === 0 && (
                <div className="row">
                  <button className="btn primary" onClick={() => openModal("create")}>Create a server</button>
                  <button className="btn" onClick={() => openModal("join")}>Join with code</button>
                </div>
              )}
            </div>
          )}
        </main>

        {/* Members */}
        <aside className="glass members">
          {server && (
            <>
              <div className="mem-title">ONLINE, {onlineMembers.length}</div>
              {onlineMembers.map((m) => (
                <button key={m.user_id} className="mem" onClick={() => { setCardMember(m); setModal("profile"); }}>
                  <Avatar p={m.profiles} small online />
                  <span className="trunc">{displayName(m.profiles)}<PlusMark p={m.profiles} /></span>
                  {m.role === "owner" && <span className="crown" title="Server owner">★</span>}
                  {m.role === "admin" && <span className="mod-tag">Admin</span>}
                </button>
              ))}
              {offlineMembers.length > 0 && <div className="mem-title">OFFLINE, {offlineMembers.length}</div>}
              {offlineMembers.map((m) => (
                <button key={m.user_id} className="mem off" onClick={() => { setCardMember(m); setModal("profile"); }}>
                  <Avatar p={m.profiles} small online={false} />
                  <span className="trunc">{displayName(m.profiles)}<PlusMark p={m.profiles} /></span>
                </button>
              ))}
            </>
          )}
        </aside>
      </div>

      {menu && (
        <>
          <div className="menu-backdrop" onClick={() => setMenu(false)} />
          <div className="glass menu-pop" role="menu">
            <button className="menu-head" role="menuitem" onClick={viewMyProfile}>
              <Avatar p={me} />
              <span className="trunc">
                <b>{displayName(me)}<PlusMark p={me} /></b>
                <span className="sub">@{me.username}</span>
              </span>
            </button>
            <button role="menuitem" onClick={viewMyProfile}>View profile</button>
            <button role="menuitem" onClick={() => openSettings("profile")}>Settings</button>
            <button role="menuitem" onClick={() => openSettings("membership")}>
              {SITE.name} Plus <span className={"menu-tag" + (isPlus(me) ? " on" : "")}>{isPlus(me) ? "Active" : "Upgrade"}</span>
            </button>
            <button role="menuitem" onClick={() => openSettings("privacy")}>Privacy</button>
            <button role="menuitem" onClick={() => openSettings("help")}>Help and legal</button>
            <button role="menuitem" className="danger" onClick={() => { setMenu(false); logout(); }}>Log out</button>
          </div>
        </>
      )}

      {/* Create / join / channel / invite */}
      {(modal === "create" || modal === "join" || modal === "channel" || modal === "invite") && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
          <form className="glass modal" onSubmit={submitModal}>
            <h3>{copy[modal].title}</h3>
            <p className="sub">{copy[modal].sub}</p>
            {modal === "invite" ? (
              <div className="invite-box">{server?.invite_code}</div>
            ) : (
              <input className="field" autoFocus value={modalText} onChange={(e) => setModalText(e.target.value)} placeholder={copy[modal].ph} maxLength={60} aria-label={copy[modal].ph} />
            )}
            {modalError && <div className="err">{modalError}</div>}
            <div className="modal-actions">
              <button type="button" className="btn" onClick={closeModal}>{modal === "invite" ? "Close" : "Cancel"}</button>
              {modal === "invite" ? (
                <button type="button" className="btn primary" onClick={copyInvite}>Copy code</button>
              ) : (
                <button className="btn primary" disabled={busy || !modalText.trim()}>{busy ? "Please wait…" : copy[modal].cta}</button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Search */}
      {modal === "search" && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
          <div className="glass modal wide-modal">
            <h3>Search {title}</h3>
            <form className="row" onSubmit={runSearch}>
              <input className="field" autoFocus value={modalText} onChange={(e) => setModalText(e.target.value)} placeholder="Search messages" aria-label="Search messages" />
              <button className="btn primary">Search</button>
            </form>
            <div className="results">
              {results && results.length === 0 && <p className="sub">No messages found.</p>}
              {results?.map((r) => (
                <div key={r.id} className="result">
                  <div className="result-meta">
                    <b style={{ color: profileOf(r.user_id)?.avatar_color }}>{profileOf(r.user_id)?.username ?? "Unknown"}</b>
                    <span>{new Date(r.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
                  </div>
                  <div className="msg-text">{r.content}</div>
                </div>
              ))}
            </div>
            <div className="modal-actions"><button className="btn" onClick={closeModal}>Close</button></div>
          </div>
        </div>
      )}

      {/* Pins */}
      {modal === "pins" && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
          <div className="glass modal wide-modal">
            <h3>Pinned in {title}</h3>
            <div className="results">
              {pins.length === 0 && <p className="sub">Nothing pinned yet. Owners and admins can pin from the message menu.</p>}
              {pins.map((r) => (
                <div key={r.id} className="result">
                  <div className="result-meta">
                    <b style={{ color: profileOf(r.user_id)?.avatar_color }}>{profileOf(r.user_id)?.username ?? "Unknown"}</b>
                    <span>{new Date(r.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
                  </div>
                  <div className="msg-text">{r.content || "Image"}</div>
                </div>
              ))}
            </div>
            <div className="modal-actions"><button className="btn" onClick={closeModal}>Close</button></div>
          </div>
        </div>
      )}

      {/* Report */}
      {modal === "report" && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
          <form className="glass modal" onSubmit={submitReport}>
            <h3>{reportMsg ? "Report message" : "Report user"}</h3>
            <p className="sub">Server owners and admins will see this report.</p>
            <select className="field" value={reportReason} onChange={(e) => setReportReason(e.target.value)} aria-label="Reason">
              {["Spam", "Harassment", "Hate speech", "Sexual content", "Threats or violence", "Other"].map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <input className="field" value={modalText} onChange={(e) => setModalText(e.target.value)} placeholder="Add details (optional)" maxLength={250} aria-label="Details" />
            {modalError && <div className="err">{modalError}</div>}
            <div className="modal-actions">
              <button type="button" className="btn" onClick={closeModal}>Cancel</button>
              <button className="btn primary" disabled={busy}>{busy ? "Sending…" : "Send report"}</button>
            </div>
          </form>
        </div>
      )}

      {/* Profile card */}
      {modal === "profile" && cardMember && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
          <ProfileCard
            supabase={supabase}
            meId={me.id}
            member={cardMember}
            iAmOwner={myRole === "owner"}
            canMod={canActOn}
            isBlocked={blocked.has(cardMember.user_id)}
            onClose={closeModal}
            onMessage={openDM}
            onBlock={(id) => { blockUser(id); closeModal(); }}
            onUnblock={unblockUser}
            onReport={(id) => openReport(null, id)}
            onEdit={() => openSettings("profile")}
            onMod={(k) => modAction(k, cardMember)}
            notify={setToast}
          />
        </div>
      )}

      {modal === "settings" && (
        <SettingsModal
          me={me}
          initialTab={settingsTab}
          onPlusChanged={(pu) => setMe((m) => ({ ...m, plus_until: pu }))}
          supabase={supabase}
          blockedCount={blocked.size}
          onClose={closeModal}
          onSaved={(p) => { setMe(p); setMembers((prev) => prev.map((m) => (m.user_id === p.id ? { ...m, profiles: p } : m))); }}
          onUnblockAll={unblockAll}
          onLoggedOut={() => { router.replace("/login"); router.refresh(); }}
          notify={setToast}
        />
      )}

      {/* Age gate for Google sign-ups */}
      {!me.age_confirmed_at && (
        <div className="overlay">
          <div className="glass modal">
            <h3>One quick check</h3>
            <p className="sub">Nebula is for people aged {SITE.minAge} and over. By continuing you accept the <a href="/terms" target="_blank" rel="noreferrer">Terms</a> and <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</p>
            <div className="modal-actions">
              <button className="btn" onClick={logout}>Log out</button>
              <button className="btn primary" onClick={confirmAge}>I am {SITE.minAge} or older</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="glass-soft toast" role="status">{toast}</div>}
    </div>
  );
}
