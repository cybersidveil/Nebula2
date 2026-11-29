export type Role = "owner" | "admin" | "member";
export type DmPolicy = "everyone" | "following" | "nobody";

export type Profile = {
  id: string;
  username: string;
  display_name?: string | null;
  avatar_url?: string | null;
  avatar_color: string;
  bio?: string | null;
  banner?: string | null;
  plus_until?: string | null;
  // Own-profile only
  age_confirmed_at?: string | null;
  dm_policy?: DmPolicy;
  show_online?: boolean;
  terms_version?: string | null;
  terms_accepted_at?: string | null;
};

export type Server = {
  id: string;
  name: string;
  invite_code: string;
  owner_id: string;
  kind: "server" | "dm";
};

export type Channel = { id: string; server_id: string; name: string };

export type Message = {
  id: number;
  channel_id: string;
  user_id: string;
  content: string;
  created_at: string;
  edited_at: string | null;
  reply_to: number | null;
  attachment_url: string | null;
  pinned: boolean;
};

export type Reaction = { message_id: number; user_id: string; emoji: string };

export type Member = { user_id: string; role: Role; profiles: Profile };
