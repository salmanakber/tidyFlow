"use client"

import Link from "next/link"
import { SUBSCRIBE_THEME as T } from "@/lib/public-plan-scope"
import { tx, useTx } from "@/i18n/useTx"

export default function AccountUpgradeBanner({
  needsCheckout,
  onTrial,
  trialDaysLeft,
  currentLabel,
  onChoosePlan,
}: {
  needsCheckout: boolean
  onTrial: boolean
  trialDaysLeft: number
  currentLabel?: string
  onChoosePlan: () => void
}) {
  const tx = useTx()
  if (!needsCheckout && !onTrial) return null

  return (
    <div
      style={{
        marginBottom: 4,
        padding: 16,
        borderRadius: 20,
        background: `linear-gradient(135deg, ${T.navyDeep}, ${T.navyMid})`,
        color: "#fff",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 14,
        boxShadow: "0 16px 36px rgba(11,30,54,0.16)",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div
        aria-hidden
        style={{
          position: "absolute",
          width: 180,
          height: 180,
          right: -40,
          top: -60,
          borderRadius: "50%",
          background: "rgba(245,158,11,0.18)",
          filter: "blur(24px)",
        }}
      />
      <div style={{ maxWidth: 640, position: "relative", zIndex: 1 }}>
        <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: 1.2, color: T.amber }}>
          {needsCheckout ? tx("CHOOSE A PLAN TO CONTINUE") : tx("YOU ARE ON A FREE TRIAL")}
        </p>
        <h2 style={{ margin: "6px 0 0", fontSize: 18, fontWeight: 800, letterSpacing: "-0.02em" }}>
          {needsCheckout
            ? tx("No plan is selected yet")
            : tx("{{plan}} trial is active", { plan: currentLabel || tx("Your plan") })}
        </h2>
        <p style={{ margin: "6px 0 0", fontSize: 13, lineHeight: 1.5, color: "rgba(255,255,255,0.82)" }}>
          {needsCheckout
            ? tx("Pick Startup, Standard, or Premium when you are ready. Nothing is billed until you complete checkout.")
            : trialDaysLeft > 0
              ? tx(trialDaysLeft === 1 ? "{{count}} day left. Upgrade anytime to unlock higher limits." : "{{count}} days left. Upgrade anytime to unlock higher limits.", { count: trialDaysLeft })
              : tx("Upgrade to keep access and unlock more properties, cleaners, and AI tools.")}
        </p>
        <Link
          href="/subscribe"
          style={{
            display: "inline-block",
            marginTop: 10,
            color: T.amber,
            fontSize: 13,
            fontWeight: 700,
            textDecoration: "underline",
            textUnderlineOffset: 3,
          }}
        >
          {tx("Compare full plan scope")}
        </Link>
      </div>
      <button
        type="button"
        onClick={onChoosePlan}
        style={{
          position: "relative",
          zIndex: 1,
          minWidth: 140,
          width: "100%",
          maxWidth: 280,
          minHeight: 46,
          border: "none",
          borderRadius: 12,
          padding: "11px 14px",
          background: needsCheckout
            ? `linear-gradient(135deg, ${T.amber}, ${T.amberDeep})`
            : "rgba(255,255,255,0.12)",
          color: needsCheckout ? T.navyDeep : "#fff",
          borderWidth: needsCheckout ? undefined : 1,
          borderStyle: needsCheckout ? undefined : "solid",
          borderColor: needsCheckout ? undefined : "rgba(255,255,255,0.22)",
          fontWeight: 800,
          fontSize: 13,
          cursor: "pointer",
          boxShadow: needsCheckout ? "0 10px 22px rgba(217,119,6,0.28)" : "none",
        }}
      >
        {needsCheckout ? tx("Choose a plan") : tx("Upgrade")}
      </button>
    </div>
  )
}
