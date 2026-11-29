"use client";

import { useState } from "react";
import Avatar, { displayName, PlusMark } from "./Avatar";
import type { Message, Profile, Reaction } from "@/utils/types";

export const QUICK_EMOJI = ["👍", "❤️", "😂", "🔥", "😮", "🙏"];

type Props = {
  m: Message;
  first: boolean;
  author?: Profile;
  me: string;
  reply: { name: string; text: string } | null;
  reactions: Reaction[];
  canMod: boolean;
  isDM: boolean;
  blocked: boolean;
  editing: boolean;
  editText: string;
  setEditText: (s: string) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onReact: (emoji: string) => void;
  onPin: () => void;
  onReport: () => void;
  onProfile: () => void;
};

export default function MessageItem(p: Props) {
  const [open, setOpen] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [sure, setSure] = useState(false);

  const mine = p.m.user_id === p.me;

  if (p.blocked && !reveal) {
    return (
      <div className="msg blocked">
        <span>Message from a blocked user</span>
        <button className="link" onClick={() => setReveal(true)}>
          Show
        </button>
      </div>
    );
  }

  const time = new Date(p.m.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  const groups: { emoji: string; n: number; mine: boolean }[] = [];
  for (const r of p.reactions) {
    let g = groups.find((x) => x.emoji === r.emoji);
    if (!g) {
      g = { emoji: r.emoji, n: 0, mine: false };
      groups.push(g);
    }
    g.n++;
    if (r.user_id === p.me) g.mine = true;
  }

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div
      className={"msg" + (p.first ? " first" : "") + (open ? " open" : "")}
      onClick={() => {
        setOpen((o) => !o);
        setSure(false);
      }}
    >
      {p.first ? (
        <button
          className="avatar-btn"
          onClick={(e) => {
            stop(e);
            p.onProfile();
          }}
          aria-label={`Open ${p.author?.username ?? "user"} profile`}
        >
          <Avatar p={p.author} />
        </button>
      ) : (
        <span className="msg-gutter">{time}</span>
      )}

      <div className="msg-body">
        {p.reply && (
          <div className="reply-ref">
            <span className="rr-name">{p.reply.name}</span> <span className="trunc">{p.reply.text}</span>
          </div>
        )}
        {p.first && (
          <div className="msg-meta">
            <button
              className="msg-name"
              style={{ color: p.author?.avatar_color }}
              onClick={(e) => {
                stop(e);
                p.onProfile();
              }}
            >
              {displayName(p.author)}<PlusMark p={p.author} />
            </button>
            <span className="msg-time">{time}</span>
            {p.m.pinned && <span className="pinned-tag">Pinned</span>}
          </div>
        )}

        {p.editing ? (
          <form
            className="edit-form"
            onClick={stop}
            onSubmit={(e) => {
              e.preventDefault();
              p.onSaveEdit();
            }}
          >
            <input
              className="field"
              autoFocus
              value={p.editText}
              onChange={(e) => p.setEditText(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && p.onCancelEdit()}
              maxLength={2000}
            />
            <div className="hint">Enter to save, Esc to cancel</div>
          </form>
        ) : (
          <>
            {p.m.content && (
              <div className="msg-text">
                {p.m.content}
                {p.m.edited_at && <span className="edited"> (edited)</span>}
              </div>
            )}
            {p.m.attachment_url && (
              <a href={p.m.attachment_url} target="_blank" rel="noreferrer" onClick={stop}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="att" src={p.m.attachment_url} alt="Attachment" loading="lazy" />
              </a>
            )}
          </>
        )}

        {groups.length > 0 && (
          <div className="reacts" onClick={stop}>
            {groups.map((g) => (
              <button
                key={g.emoji}
                className={"react" + (g.mine ? " mine" : "")}
                onClick={() => p.onReact(g.emoji)}
              >
                <span>{g.emoji}</span> {g.n}
              </button>
            ))}
          </div>
        )}
      </div>

      {!p.editing && (
        <div className="actions" onClick={stop}>
          {QUICK_EMOJI.slice(0, 4).map((em) => (
            <button
              key={em}
              title={`React ${em}`}
              onClick={() => {
                p.onReact(em);
                setOpen(false);
              }}
            >
              {em}
            </button>
          ))}
          <button
            onClick={() => {
              p.onReply();
              setOpen(false);
            }}
          >
            Reply
          </button>
          {mine && (
            <button
              onClick={() => {
                p.onEdit();
                setOpen(false);
              }}
            >
              Edit
            </button>
          )}
          {p.canMod && !p.isDM && (
            <button
              onClick={() => {
                p.onPin();
                setOpen(false);
              }}
            >
              {p.m.pinned ? "Unpin" : "Pin"}
            </button>
          )}
          {(mine || p.canMod) && (
            <button
              className="danger"
              onClick={() => {
                if (!sure) return setSure(true);
                p.onDelete();
              }}
            >
              {sure ? "Sure?" : "Delete"}
            </button>
          )}
          {!mine && (
            <button
              onClick={() => {
                p.onReport();
                setOpen(false);
              }}
            >
              Report
            </button>
          )}
        </div>
      )}
    </div>
  );
}
