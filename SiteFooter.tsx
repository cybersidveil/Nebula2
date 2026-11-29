import Link from "next/link";
import { DOC_LINKS } from "@/lib/legal";
import { SITE } from "@/lib/site";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <nav aria-label="Legal and help">
        {DOC_LINKS.map((l) => (
          <Link key={l.slug} href={`/${l.slug}`}>{l.label}</Link>
        ))}
      </nav>
      <p>
        © {new Date().getFullYear()} {SITE.company}, {SITE.address}. {SITE.name} is for people aged {SITE.minAge} and over.
      </p>
    </footer>
  );
}
