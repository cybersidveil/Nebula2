"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/utils/supabase/client";

type Offer = {
  id: number; slug: string; title: string; body: string;
  cta_label: string | null; cta_url: string | null; theme: string; updated_at: string;
};

// Shows the newest offer that the admin panel has switched ON. RLS only lets
// signed-in users read offers that are enabled and inside their date window,
// so switching OFF in /admin hides it immediately for everyone.
export default function OfferPopup() {
  const [offer, setOffer] = useState<Offer | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await createClient()
        .from("site_offers")
        .select("id, slug, title, body, cta_label, cta_url, theme, updated_at")
        .order("updated_at", { ascending: false })
        .limit(1);
      const o = (data?.[0] ?? null) as Offer | null;
      if (!alive || !o) return;
      try {
        if (localStorage.getItem(`offer:${o.id}:${o.updated_at}`)) return; // already closed by this user
      } catch { /* storage blocked: show anyway */ }
      setOffer(o);
    })();
    return () => { alive = false; };
  }, []);

  if (!offer) return null;
  const close = () => {
    try { localStorage.setItem(`offer:${offer.id}:${offer.updated_at}`, "1"); } catch { /* ignore */ }
    setOffer(null);
  };
  // Only https:// or same-site links are allowed (also enforced in the database).
  const safeUrl = offer.cta_url && (offer.cta_url.startsWith("https://") || (offer.cta_url.startsWith("/") && !offer.cta_url.startsWith("//"))) ? offer.cta_url : null;

  return (
    <div className="offer-back" onClick={close} role="presentation">
      <div className={`glass offer offer-${offer.theme}`} role="dialog" aria-modal="true" aria-label={offer.title} onClick={(e) => e.stopPropagation()}>
        <button className="offer-x" onClick={close} aria-label="Close">×</button>
        <div className="offer-spark" aria-hidden>{offer.theme === "diwali" ? "🪔" : offer.theme === "holi" ? "🎨" : "🎁"}</div>
        <h3>{offer.title}</h3>
        <p>{offer.body}</p>
        <div className="offer-actions">
          {safeUrl && offer.cta_label && (
            <a className="btn primary" href={safeUrl} onClick={close} {...(safeUrl.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
              {offer.cta_label}
            </a>
          )}
          <button className="btn" onClick={close}>Maybe later</button>
        </div>
      </div>
    </div>
  );
}
