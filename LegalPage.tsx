import Link from "next/link";
import SiteFooter from "./SiteFooter";
import { getDoc, type Slug } from "@/lib/legal";
import { SITE } from "@/lib/site";

export default function LegalPage({ slug }: { slug: Slug }) {
  const doc = getDoc(slug);
  const dated = slug === "terms" || slug === "privacy" || slug === "refund";
  return (
    <div className="legal-page">
      <div className="orb o1" />
      <div className="orb o2" />
      <article className="legal">
        <Link href="/" className="legal-back">← {SITE.name}</Link>
        <h1>{doc.title}</h1>
        {dated && <p className="muted">Effective {SITE.effective}</p>}
        <p className="lead">{doc.intro}</p>
        {doc.sections.map((s) => (
          <section key={s.h}>
            <h2>{s.h}</h2>
            {s.p?.map((t, i) => <p key={i}>{t}</p>)}
            {s.ul && <ul>{s.ul.map((t, i) => <li key={i}>{t}</li>)}</ul>}
          </section>
        ))}
      </article>
      <SiteFooter />
    </div>
  );
}
