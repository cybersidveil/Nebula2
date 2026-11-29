// Profile banners are a Plus feature. Keys must match the check constraint in schema_v4.sql.
export const BANNERS: { key: string; label: string; css: string }[] = [
  { key: "aurora", label: "Aurora", css: "linear-gradient(135deg, #6d5bff, #00b8ff)" },
  { key: "sunset", label: "Sunset", css: "linear-gradient(135deg, #ff5d8f, #ffc66b)" },
  { key: "ocean", label: "Ocean", css: "linear-gradient(135deg, #0072ff, #00d4c8)" },
  { key: "forest", label: "Forest", css: "linear-gradient(135deg, #0f9b8e, #52e08a)" },
  { key: "grape", label: "Grape", css: "linear-gradient(135deg, #8e2de2, #4a00e0)" },
  { key: "mono", label: "Mono", css: "linear-gradient(135deg, #3a3f5c, #14162a)" },
];

export const bannerCss = (key?: string | null) => BANNERS.find((b) => b.key === key)?.css ?? null;
