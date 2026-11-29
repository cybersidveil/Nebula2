"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import { SITE, rupees } from "@/lib/site";
import { isPlus } from "./Avatar";
import type { Profile } from "@/utils/types";

type Client = ReturnType<typeof createClient>;
type Pay = { plan: string; amount_paise: number; status: string; razorpay_payment_id: string | null; created_at: string };

type RzpInstance = { open: () => void; on: (e: string, cb: () => void) => void };
type RzpCtor = new (o: Record<string, unknown>) => RzpInstance;

function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    const w = window as unknown as { Razorpay?: RzpCtor };
    if (w.Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function MembershipPanel({
  supabase,
  me,
  onPlusChanged,
  notify,
}: {
  supabase: Client;
  me: Profile;
  onPlusChanged: (plusUntil: string | null) => void;
  notify: (msg: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [history, setHistory] = useState<Pay[] | null>(null);
  const active = isPlus(me);

  const loadHistory = useCallback(async () => {
    const { data } = await supabase
      .from("payments")
      .select("plan, amount_paise, status, razorpay_payment_id, created_at")
      .in("status", ["paid", "refunded"])
      .order("created_at", { ascending: false })
      .limit(20);
    setHistory((data ?? []) as Pay[]);
  }, [supabase]);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  async function pay(planId: string) {
    setBusy(planId);
    try {
      const res = await fetch("/api/razorpay/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: planId }),
      });
      const o = await res.json();
      if (!res.ok) throw new Error(o.error ?? "Could not start the payment.");
      if (!(await loadRazorpay())) throw new Error("Could not open the payment window. Check your connection.");

      const Razorpay = (window as unknown as { Razorpay: RzpCtor }).Razorpay;
      const rz = new Razorpay({
        key: o.keyId,
        amount: o.amount,
        currency: o.currency,
        name: SITE.name,
        description: o.description,
        order_id: o.orderId,
        prefill: { email: o.email },
        theme: { color: "#8b7bff" },
        modal: { ondismiss: () => setBusy(null) },
        handler: async (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          const v = await fetch("/api/razorpay/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(r),
          });
          const j = await v.json();
          setBusy(null);
          if (!v.ok) {
            notify(`${j.error ?? "Could not confirm the payment."} If you were charged, it will be sorted out automatically or write to ${SITE.email}.`);
            return;
          }
          onPlusChanged(j.plus_until);
          notify("Payment received. Plus is active.");
          loadHistory();
        },
      });
      rz.on("payment.failed", () => {
        setBusy(null);
        notify("The payment failed. If money was deducted, your bank returns it in 5 to 7 business days.");
      });
      rz.open();
    } catch (e) {
      setBusy(null);
      notify((e as Error).message);
    }
  }

  return (
    <div className="stack">
      <div className="plus-card">
        <div className="plus-title">
          {SITE.name} Plus {active && <span className="plus-mark">✦</span>}
        </div>
        {active ? (
          <p className="sub">Active until <b>{fmtDate(me.plus_until!)}</b>. Buying again adds time to the end.</p>
        ) : (
          <p className="sub">An optional prepaid pass. No auto-renewal, no recurring debit.</p>
        )}
        <ul className="perks">
          <li>Plus badge next to your name</li>
          <li>Profile banners</li>
          <li>Own up to {SITE.plusServerLimit} servers instead of {SITE.freeServerLimit}</li>
        </ul>
        <div className="plan-row">
          {SITE.plans.map((p) => (
            <button key={p.id} className="plan" disabled={busy !== null} onClick={() => pay(p.id)}>
              <span className="plan-label">{p.label}</span>
              <span className="plan-price">{rupees(p.paise)}</span>
              <span className="plan-cta">{busy === p.id ? "Opening…" : active ? "Extend" : "Get Plus"}</span>
            </button>
          ))}
        </div>
        <p className="hint">
          Prices include applicable taxes. Paid securely through Razorpay, so we never see your card or UPI details.{" "}
          <a href="/refund" target="_blank" rel="noreferrer">Refund policy</a>
        </p>
      </div>

      <div>
        <div className="lbl">Payment history</div>
        {history === null && <p className="sub">Loading…</p>}
        {history?.length === 0 && <p className="sub">No payments yet.</p>}
        <div className="results">
          {history?.map((h, i) => (
            <div key={i} className="result">
              <div className="result-meta">
                <b>{SITE.plans.find((p) => p.id === h.plan)?.label ?? h.plan}, {rupees(h.amount_paise)}</b>
                <span>{fmtDate(h.created_at)} · {h.status}</span>
              </div>
              {h.razorpay_payment_id && <div className="hint mono">Payment ID: {h.razorpay_payment_id}</div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
