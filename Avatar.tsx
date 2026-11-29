import type { Profile } from "@/utils/types";

type P = Pick<Profile, "username" | "avatar_color"> & Partial<Pick<Profile, "display_name" | "avatar_url">>;

/** Name shown to people: display name if set, otherwise the username. */
export function displayName(p?: Pick<Profile, "username" | "display_name"> | null) {
  return p?.display_name?.trim() || p?.username || "Unknown";
}

export function isPlus(p?: { plus_until?: string | null } | null) {
  return !!p?.plus_until && new Date(p.plus_until).getTime() > Date.now();
}

/** Small mark shown next to the name of an active Plus member. */
export function PlusMark({ p }: { p?: { plus_until?: string | null } | null }) {
  return isPlus(p) ? (
    <span className="plus-mark" title="Nebula Plus" aria-label="Nebula Plus member">✦</span>
  ) : null;
}

export default function Avatar({
  p,
  small,
  large,
  online,
}: {
  p?: P;
  small?: boolean;
  large?: boolean;
  online?: boolean;
}) {
  const cls = "avatar" + (small ? " sm" : "") + (large ? " lg" : "");
  return (
    <span className={cls} style={{ ["--c" as string]: p?.avatar_color ?? "#6b6f8a" }}>
      {p?.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.avatar_url} alt="" />
      ) : (
        (displayName(p)[0] ?? "?").toUpperCase()
      )}
      {online !== undefined && <i className={"dot" + (online ? " on" : "")} />}
    </span>
  );
}
