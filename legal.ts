import legal from "@/content/legal.json";
import { SITE, rupees } from "@/lib/site";

export type Section = { h: string; p?: string[]; ul?: string[] };
export type Doc = { title: string; intro: string; sections: Section[] };
export type Slug = keyof typeof legal;

export const DOC_LINKS: { slug: Slug; label: string }[] = [
  { slug: "terms", label: "Terms" },
  { slug: "privacy", label: "Privacy" },
  { slug: "refund", label: "Refunds" },
  { slug: "delivery", label: "Delivery" },
  { slug: "guidelines", label: "Guidelines" },
  { slug: "contact", label: "Contact" },
  { slug: "about", label: "About" },
];

const tokens: Record<string, string> = {
  name: SITE.name,
  company: SITE.company,
  address: SITE.address,
  email: SITE.email,
  officer: SITE.officer,
  officerTitle: SITE.officerTitle,
  minAge: String(SITE.minAge),
  refundDays: String(SITE.refundDays),
  jurisdiction: SITE.jurisdiction,
  effective: SITE.effective,
  freeServerLimit: String(SITE.freeServerLimit),
  plusServerLimit: String(SITE.plusServerLimit),
  price30: rupees(SITE.plans[0].paise),
  price365: rupees(SITE.plans[1].paise),
};

const fill = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => tokens[k] ?? "");

export function getDoc(slug: Slug): Doc {
  const d = legal[slug] as Doc;
  return {
    title: fill(d.title),
    intro: fill(d.intro),
    sections: d.sections.map((s) => ({
      h: fill(s.h),
      p: s.p?.map(fill),
      ul: s.ul?.map(fill),
    })),
  };
}
