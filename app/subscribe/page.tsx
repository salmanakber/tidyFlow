'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import {
  getPublicPlanBlurb,
  getPublicPlanHighlightLimits,
  getPublicPlanScopeItems,
  SUBSCRIBE_THEME as T,
  type PublicPlanPayload,
  type ScopeItem,
} from '@/lib/public-plan-scope';
import { getCustomerUserEmail } from '@/lib/customer-account';
import { isCustomerLoggedIn, startCustomerCheckout } from '@/lib/customer-checkout';

const STEPS_NEW = ['Choose plan', 'Start free trial', 'Download app', 'Sign in'];
const STEPS_UPGRADE = ['Choose plan', 'Stripe checkout', 'Plan upgraded'];

function CheckIcon({ dimmed }: { dimmed?: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden style={{ flexShrink: 0, opacity: dimmed ? 0.35 : 1 }}>
      <circle cx="10" cy="10" r="9" fill={dimmed ? '#E8E4DC' : T.amberSoft} />
      <path
        d="M6 10.2L8.6 12.8L14 7.4"
        stroke={dimmed ? T.inkFaint : T.amberDeep}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden style={{ flexShrink: 0, opacity: 0.4 }}>
      <circle cx="10" cy="10" r="9" fill="#F0EDE7" />
      <path d="M7 7L13 13M13 7L7 13" stroke={T.inkFaint} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function ScopeRow({ item }: { item: ScopeItem }) {
  return (
    <li style={{ opacity: item.included ? 1 : 0.48 }}>
      {item.included ? <CheckIcon /> : <CrossIcon />}
      <span
        style={{
          flex: 1,
          textDecoration: item.included ? 'none' : 'line-through',
          color: item.included ? T.inkMid : T.inkFaint,
        }}
      >
        {item.label}
      </span>
      {item.kind === 'limit' ? (
        <strong style={{ color: item.included ? T.navyDeep : T.inkFaint }}>
          {item.included ? item.value : '—'}
        </strong>
      ) : null}
    </li>
  );
}

export default function SubscribeIndexPage() {
  const [plans, setPlans] = useState<PublicPlanPayload[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [signedInEmail, setSignedInEmail] = useState('');
  const [checkoutTier, setCheckoutTier] = useState<string | null>(null);
  const [expandedTier, setExpandedTier] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(1);

  useEffect(() => {
    setLoggedIn(isCustomerLoggedIn());
    setSignedInEmail(getCustomerUserEmail());
    const load = async () => {
      try {
        const res = await fetch('/api/public/plans', { cache: 'no-store' });
        const json = await res.json();
        if (!json.success) throw new Error(json.message || 'Failed to load plans');
        const next = (json.data || []) as PublicPlanPayload[];
        setPlans(next);
        const recIdx = next.length >= 2 ? Math.min(1, next.length - 1) : 0;
        setActiveIdx(recIdx);
        requestAnimationFrame(() => {
          const tier = next[recIdx]?.tier;
          if (!tier) return;
          document.getElementById(`plan-card-${tier}`)?.scrollIntoView({
            inline: 'center',
            block: 'nearest',
          });
        });
      } catch (e: any) {
        setError(e?.message || 'Could not load plans');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const recommendedTier =
    plans.length >= 3 ? plans[1]?.tier : plans.length === 2 ? plans[1]?.tier : undefined;
  const steps = loggedIn ? STEPS_UPGRADE : STEPS_NEW;

  const startUpgrade = async (tier: string) => {
    setError('');
    setCheckoutTier(tier);
    try {
      const url = await startCustomerCheckout({
        planTier: tier,
        useTrial: true,
        source: 'web_logged_in_upgrade',
      });
      window.location.href = url;
    } catch (e: any) {
      setError(e?.message || 'Could not start checkout');
      setCheckoutTier(null);
    }
  };

  return (
    <main className="subscribe-page">
      <style dangerouslySetInnerHTML={{ __html: SUBSCRIBE_CSS }} />

      <div className="subscribe-frame">
        <header className="subscribe-hero">
          <div className="subscribe-hero__top">
            <div className="subscribe-hero__brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/assets/logot-transparent.png"
                alt=""
                width={30}
                height={30}
                className="subscribe-hero__mark"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = '/assets/new-icon.png';
                }}
              />
              <div>
                <p className="subscribe-hero__kicker">TidyFlow plans</p>
                <span className="subscribe-hero__brand-name">Pricing</span>
              </div>
            </div>
            {!loggedIn ? (
              <Link href="/login" className="subscribe-link">
                Sign in
              </Link>
            ) : (
              <Link href="/account/billing" className="subscribe-link">
                ← Billing
              </Link>
            )}
          </div>

          <div className="subscribe-hero__copy">
            <h1>{loggedIn ? 'Upgrade your plan' : 'Simple plans for cleaning teams'}</h1>
            <p className="subscribe-hero__sub">
              {loggedIn
                ? `Signed in${signedInEmail ? ` as ${signedInEmail}` : ''}. Compare allowances side by side, then continue to Stripe.`
                : '14-day free trial · no card required. Compare every limit and feature across Startup, Standard, and Premium.'}
            </p>
          </div>

          <div className="subscribe-steps desktop-only">
            <div className="subscribe-steps__line" />
            <div
              className="subscribe-steps__grid"
              style={{ gridTemplateColumns: loggedIn ? 'repeat(3, 1fr)' : 'repeat(4, 1fr)' }}
            >
              {steps.map((step, i) => {
                const isActive = i === 0;
                return (
                  <div key={step} className="subscribe-steps__item">
                    <div className={`subscribe-steps__num${isActive ? ' is-active' : ''}`}>{i + 1}</div>
                    <div className={`subscribe-steps__label${isActive ? ' is-active' : ''}`}>{step}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </header>

        {error ? <p className="subscribe-error">{error}</p> : null}

        {!loading && plans.length > 1 ? (
          <div className="plan-dots mobile-only" aria-hidden>
            {plans.map((p, i) => (
              <button
                key={p.tier}
                type="button"
                className={`plan-dot${i === activeIdx ? ' is-active' : ''}${p.tier === recommendedTier ? ' is-rec' : ''}`}
                onClick={() => {
                  setActiveIdx(i);
                  document.getElementById(`plan-card-${p.tier}`)?.scrollIntoView({
                    behavior: 'smooth',
                    inline: 'center',
                    block: 'nearest',
                  });
                }}
                aria-label={p.label}
              />
            ))}
          </div>
        ) : null}

        <div
          className="plans-rail"
          onScroll={(e) => {
            const el = e.currentTarget;
            const card = el.querySelector('.plan-card') as HTMLElement | null;
            if (!card) return;
            const gap = 12;
            const idx = Math.round(el.scrollLeft / (card.offsetWidth + gap));
            if (idx !== activeIdx && idx >= 0 && idx < plans.length) setActiveIdx(idx);
          }}
        >
          {loading &&
            [0, 1, 2].map((i) => (
              <div key={i} className="plan-card plan-card--skeleton">
                <div className="skeleton-shimmer" style={{ width: '40%', height: 12, borderRadius: 4, marginBottom: 10 }} />
                <div className="skeleton-shimmer" style={{ width: '55%', height: 36, borderRadius: 8, marginBottom: 14 }} />
                <div className="skeleton-shimmer" style={{ width: '100%', height: 88, borderRadius: 14, marginBottom: 12 }} />
                <div className="skeleton-shimmer" style={{ width: '100%', height: 160, borderRadius: 12 }} />
              </div>
            ))}

          {!loading &&
            plans.map((plan) => {
              const slug = String(plan.tier || '').toLowerCase();
              const recommended = plan.tier === recommendedTier;
              const scope = getPublicPlanScopeItems(plan);
              const highlights = getPublicPlanHighlightLimits(plan);
              const allLimits = scope.filter((s) => s.kind === 'limit');
              const features = scope.filter((s) => s.kind === 'feature');
              const includedFeatures = features.filter((f) => f.included);
              const hasTrial = typeof plan.trialDays === 'number' && plan.trialDays > 0;
              const isExpanded = expandedTier === plan.tier;
              const blurb = getPublicPlanBlurb(plan.tier);

              const ctaStyle: CSSProperties = {
                marginTop: 'auto',
                display: 'block',
                width: '100%',
                textAlign: 'center',
                textDecoration: 'none',
                border: 'none',
                borderRadius: 14,
                padding: '13px 14px',
                fontWeight: 800,
                fontSize: 14,
                cursor: 'pointer',
                boxSizing: 'border-box',
                background: recommended
                  ? `linear-gradient(90deg, ${T.amber}, ${T.amberDeep})`
                  : `linear-gradient(135deg, ${T.navyDeep}, ${T.navyMid || T.navy})`,
                color: recommended ? T.navyDeep : '#fff',
                boxShadow: recommended
                  ? '0 12px 28px rgba(217,119,6,0.25)'
                  : '0 12px 26px rgba(11,30,54,0.16)',
              };

              return (
                <article
                  key={plan.tier}
                  id={`plan-card-${plan.tier}`}
                  className={`plan-card${recommended ? ' is-recommended' : ''}`}
                >
                  {recommended ? <div className="plan-card__badge">Most popular</div> : null}

                  <div className={`plan-card__header${recommended ? ' is-recommended' : ''}`}>
                    <p className="plan-card__label">{plan.label}</p>
                    <p className="plan-card__price">
                      <span className="plan-card__currency">$</span>
                      {Number(plan.monthlyPrice || 0).toFixed(0)}
                      <span className="plan-card__period">/mo</span>
                    </p>
                    <p className="plan-card__blurb">{blurb}</p>
                    {hasTrial ? (
                      <p className="plan-card__trial">
                        <span />
                        {plan.trialDays}-day free trial
                      </p>
                    ) : null}
                  </div>

                  <div className="plan-card__body">
                    <div className="plan-metrics" aria-label={`${plan.label} key limits`}>
                      {highlights.map((item) => (
                        <div key={item.id} className="plan-metric">
                          <span className="plan-metric__value">{item.value}</span>
                          <span className="plan-metric__label">{item.label.replace(' / month', '')}</span>
                        </div>
                      ))}
                    </div>

                    {/* Mobile: compact chips + optional expand */}
                    <div className="mobile-only plan-mobile-extra">
                      <div className="plan-chips" aria-label="Included features">
                        {includedFeatures.slice(0, 5).map((item) => (
                          <span key={item.id} className="plan-chip">
                            {item.label}
                          </span>
                        ))}
                        {includedFeatures.length > 5 ? (
                          <span className="plan-chip plan-chip--more">+{includedFeatures.length - 5}</span>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        className="plan-details-toggle"
                        onClick={() => setExpandedTier(isExpanded ? null : plan.tier)}
                      >
                        {isExpanded ? 'Hide full details' : 'See all allowances & features'}
                      </button>

                      <div className={`plan-details${isExpanded ? ' is-open' : ''}`}>
                        <p className="plan-section">Allowances</p>
                        <ul className="plan-list">
                          {allLimits.map((item) => (
                            <ScopeRow key={item.id} item={item} />
                          ))}
                        </ul>
                        <div className="plan-divider" />
                        <p className="plan-section">Features</p>
                        <ul className="plan-list">
                          {features.map((item) => (
                            <ScopeRow key={item.id} item={item} />
                          ))}
                        </ul>
                      </div>
                    </div>

                    {/* Desktop: always show full comparison */}
                    <div className="desktop-only plan-desktop-full">
                      <p className="plan-section">Monthly allowances</p>
                      <ul className="plan-list">
                        {allLimits.map((item) => (
                          <ScopeRow key={item.id} item={item} />
                        ))}
                      </ul>
                      <div className="plan-divider" />
                      <p className="plan-section">Features included</p>
                      <ul className="plan-list">
                        {features.map((item) => (
                          <ScopeRow key={item.id} item={item} />
                        ))}
                      </ul>
                    </div>

                    {loggedIn === false ? (
                      <Link href={`/subscribe/${slug}`} className="interactive-btn" style={ctaStyle}>
                        {hasTrial ? `Start ${plan.trialDays}-day trial` : `Continue with ${plan.label}`}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className="interactive-btn"
                        disabled={loggedIn !== true || !!checkoutTier}
                        onClick={() => void startUpgrade(plan.tier)}
                        style={{ ...ctaStyle, cursor: checkoutTier ? 'wait' : 'pointer' }}
                      >
                        {loggedIn !== true
                          ? 'Checking account…'
                          : checkoutTier === plan.tier
                            ? 'Opening Stripe…'
                            : hasTrial
                              ? `Upgrade with ${plan.trialDays}-day trial`
                              : `Upgrade to ${plan.label}`}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
        </div>

        <footer className="subscribe-foot">
          <div className="subscribe-guarantee">
            <div className="subscribe-guarantee__icon">✓</div>
            <div>
              <p className="subscribe-guarantee__title">Free trial · No card required · Cancel anytime</p>
              <p className="subscribe-guarantee__text desktop-only">
                {loggedIn
                  ? 'Payment is completed on Stripe. Cancel anytime from your customer dashboard.'
                  : 'Start without a card. Add payment later if you want to keep the plan after the trial.'}
              </p>
            </div>
          </div>
        </footer>
      </div>
    </main>
  );
}

const SUBSCRIBE_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,500;9..40,700;9..40,800&family=Sora:wght@600;700;800&display=swap');

  @keyframes shimmer {
    0% { background-position: -200% 0; }
    100% { background-position: 200% 0; }
  }
  .subscribe-page {
    min-height: 100vh;
    min-height: 100dvh;
    background:
      radial-gradient(1100px 480px at 8% -12%, rgba(245,158,11,0.18) 0%, transparent 52%),
      radial-gradient(900px 420px at 92% 8%, rgba(11,30,54,0.1) 0%, transparent 48%),
      linear-gradient(180deg, #F8F4EC 0%, ${T.canvas} 40%, #EFE9DF 100%);
    font-family: "DM Sans", ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
    padding: 12px 12px 18px;
    box-sizing: border-box;
    color: ${T.ink};
  }
  .subscribe-frame {
    max-width: 1180px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .subscribe-hero__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
  }
  .subscribe-hero__brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }
  .subscribe-hero__mark {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    object-fit: contain;
    background: #fff;
    box-shadow: 0 6px 16px rgba(11,30,54,0.08);
  }
  .subscribe-hero__kicker {
    margin: 0;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.3px;
    text-transform: uppercase;
    color: ${T.amberDeep};
  }
  .subscribe-hero__brand-name {
    font-family: Sora, "DM Sans", sans-serif;
    font-size: 15px;
    font-weight: 800;
    color: ${T.navyDeep};
    letter-spacing: -0.02em;
  }
  .subscribe-hero__copy h1 {
    margin: 0;
    font-family: Sora, "DM Sans", sans-serif;
    font-size: clamp(26px, 4.2vw, 40px);
    font-weight: 800;
    letter-spacing: -0.035em;
    line-height: 1.08;
    color: ${T.navyDeep};
    max-width: 16ch;
  }
  .subscribe-hero__sub {
    margin: 8px 0 0;
    max-width: 560px;
    color: ${T.inkMid};
    font-size: 14px;
    line-height: 1.5;
  }
  .subscribe-link {
    color: ${T.navy};
    font-weight: 800;
    font-size: 13px;
    text-decoration: none;
    padding: 9px 14px;
    border-radius: 999px;
    background: rgba(255,255,255,0.82);
    border: 1px solid ${T.border};
    box-shadow: 0 4px 12px rgba(11,30,54,0.04);
  }
  .subscribe-steps {
    position: relative;
    margin-top: 18px;
    max-width: 720px;
  }
  .subscribe-steps__line {
    position: absolute;
    top: 15px;
    left: 10%;
    right: 10%;
    height: 2px;
    background: ${T.border};
  }
  .subscribe-steps__grid {
    display: grid;
    gap: 10px;
    position: relative;
    z-index: 1;
  }
  .subscribe-steps__item { text-align: center; }
  .subscribe-steps__num {
    width: 30px;
    height: 30px;
    border-radius: 99px;
    margin: 0 auto 8px;
    display: grid;
    place-items: center;
    font-size: 12px;
    font-weight: 800;
    background: #fff;
    color: ${T.inkMid};
    border: 2px solid ${T.border};
  }
  .subscribe-steps__num.is-active {
    background: ${T.navyDeep};
    color: #fff;
    border-color: ${T.amber};
  }
  .subscribe-steps__label {
    font-size: 12px;
    font-weight: 700;
    color: ${T.inkMid};
  }
  .subscribe-steps__label.is-active { color: ${T.navyDeep}; }
  .subscribe-error {
    text-align: center;
    color: #dc2626;
    font-weight: 600;
    margin: 0;
    font-size: 13px;
  }
  .skeleton-shimmer {
    background: linear-gradient(90deg, #F3EFE9 25%, #EBE5DB 50%, #F3EFE9 75%);
    background-size: 200% 100%;
    animation: shimmer 1.6s infinite linear;
  }
  .plan-dots {
    display: flex;
    justify-content: center;
    gap: 8px;
    padding: 0;
  }
  .plan-dot {
    width: 8px;
    height: 8px;
    border-radius: 99px;
    border: none;
    padding: 0;
    background: #D8D0C4;
    cursor: pointer;
    transition: width 0.2s ease, background 0.2s ease;
  }
  .plan-dot.is-active { width: 22px; background: ${T.navyDeep}; }
  .plan-dot.is-rec.is-active { background: ${T.amberDeep}; }
  .plans-rail {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(290px, calc(100vw - 44px));
    gap: 12px;
    overflow-x: auto;
    padding: 4px 2px 8px;
    scroll-snap-type: x mandatory;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
  }
  .plans-rail::-webkit-scrollbar { display: none; }
  .plan-card {
    scroll-snap-align: center;
    background: #fff;
    border-radius: 24px;
    border: 1px solid rgba(230,224,214,0.95);
    box-shadow:
      0 1px 0 rgba(255,255,255,0.8) inset,
      0 18px 40px rgba(11,30,54,0.08);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    position: relative;
    min-height: 100%;
    transition: transform 0.22s ease, box-shadow 0.22s ease, border-color 0.22s ease;
  }
  .plan-card.is-recommended {
    border: 2px solid ${T.amber};
    box-shadow:
      0 1px 0 rgba(255,255,255,0.12) inset,
      0 24px 50px rgba(11,30,54,0.14);
    transform: translateY(-2px);
  }
  .plan-card__badge {
    position: absolute;
    top: 14px;
    right: 14px;
    background: linear-gradient(135deg, ${T.amber}, ${T.amberDeep});
    color: ${T.navyDeep};
    font-size: 9px;
    font-weight: 900;
    letter-spacing: 0.75px;
    text-transform: uppercase;
    padding: 5px 11px;
    border-radius: 999px;
    z-index: 2;
    box-shadow: 0 8px 18px rgba(217,119,6,0.28);
  }
  .plan-card__header {
    padding: 18px 18px 14px;
    background:
      linear-gradient(160deg, #FFFEFB 0%, #F6F1E8 100%);
    color: ${T.ink};
    border-bottom: 1px solid rgba(230,224,214,0.8);
  }
  .plan-card__header.is-recommended {
    background:
      radial-gradient(420px 160px at 100% 0%, rgba(245,158,11,0.22), transparent 55%),
      linear-gradient(145deg, ${T.navyDeep} 0%, #0f2744 55%, ${T.navyMid} 100%);
    color: #fff;
    border-bottom: none;
  }
  .plan-card__label {
    margin: 0 0 4px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 1.25px;
    text-transform: uppercase;
    color: ${T.amberDeep};
  }
  .plan-card__header.is-recommended .plan-card__label { color: ${T.amber}; }
  .plan-card__price {
    margin: 0;
    font-family: Sora, "DM Sans", sans-serif;
    font-size: 42px;
    font-weight: 800;
    letter-spacing: -1.4px;
    display: flex;
    align-items: baseline;
    gap: 2px;
    line-height: 1;
  }
  .plan-card__currency { font-size: 18px; font-weight: 700; transform: translateY(-5px); }
  .plan-card__period {
    font-family: "DM Sans", sans-serif;
    font-size: 13px;
    font-weight: 600;
    margin-left: 4px;
    opacity: 0.72;
  }
  .plan-card__blurb {
    margin: 10px 0 0;
    font-size: 13px;
    line-height: 1.4;
    color: ${T.inkMid};
    max-width: 30ch;
  }
  .plan-card__header.is-recommended .plan-card__blurb { color: rgba(255,255,255,0.78); }
  .plan-card__trial {
    margin: 12px 0 0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: ${T.amberSoft};
    color: ${T.amberDeep};
    border-radius: 999px;
    padding: 5px 11px;
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.25px;
  }
  .plan-card__header.is-recommended .plan-card__trial {
    background: rgba(245,158,11,0.18);
    color: ${T.amber};
  }
  .plan-card__trial span {
    width: 5px;
    height: 5px;
    border-radius: 99px;
    background: currentColor;
  }
  .plan-card__body {
    padding: 14px 16px 16px;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .plan-metrics {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .plan-metric {
    background: linear-gradient(180deg, #FBF8F2, #F3EEE6);
    border: 1px solid ${T.border};
    border-radius: 14px;
    padding: 11px 11px 10px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .plan-metric__value {
    font-family: Sora, "DM Sans", sans-serif;
    font-size: 20px;
    font-weight: 800;
    letter-spacing: -0.45px;
    color: ${T.navyDeep};
    line-height: 1.1;
  }
  .plan-metric__label {
    font-size: 10.5px;
    font-weight: 700;
    color: ${T.inkMid};
  }
  .plan-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .plan-chip {
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    padding: 4px 9px;
    font-size: 10.5px;
    font-weight: 700;
    color: ${T.navy};
    background: #FFF;
    border: 1px solid ${T.border};
  }
  .plan-chip--more {
    background: ${T.amberSoft};
    border-color: transparent;
    color: ${T.amberDeep};
  }
  .plan-mobile-extra {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .plan-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .plan-list li {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 12.5px;
    color: ${T.inkMid};
    font-weight: 500;
  }
  .plan-list strong {
    color: ${T.navy};
    font-size: 12.5px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .plan-details { display: none; }
  .plan-details.is-open { display: block; }
  .plan-details-toggle {
    align-self: flex-start;
    margin: 0;
    border: none;
    background: transparent;
    color: ${T.amberDeep};
    font-weight: 800;
    font-size: 12px;
    padding: 0;
    cursor: pointer;
  }
  .plan-section {
    margin: 0 0 8px;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.15px;
    text-transform: uppercase;
    color: ${T.amberDeep};
  }
  .plan-divider {
    margin: 12px 0 10px;
    border-top: 1px dashed ${T.border};
  }
  .subscribe-foot { margin-top: 2px; }
  .subscribe-guarantee {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    background: rgba(255,255,255,0.88);
    border: 1px solid ${T.border};
    border-radius: 16px;
    padding: 12px 14px;
    box-shadow: 0 8px 22px rgba(11,30,54,0.04);
  }
  .subscribe-guarantee__icon {
    width: 32px;
    height: 32px;
    border-radius: 10px;
    background: ${T.amberSoft};
    display: grid;
    place-items: center;
    color: ${T.amberDeep};
    font-size: 13px;
    font-weight: 800;
    flex-shrink: 0;
  }
  .subscribe-guarantee__title {
    margin: 0;
    color: ${T.navy};
    font-weight: 800;
    font-size: 13px;
  }
  .subscribe-guarantee__text {
    margin: 3px 0 0;
    color: ${T.inkMid};
    font-size: 12.5px;
    line-height: 1.45;
  }
  .desktop-only { display: none; }
  .mobile-only { display: flex; }
  .interactive-btn { transition: transform 0.15s ease, filter 0.15s ease; }
  .interactive-btn:active { transform: translateY(1px); }

  @media (min-width: 980px) {
    .subscribe-page {
      padding: 22px 24px 28px;
      overflow: auto;
    }
    .subscribe-frame {
      width: 100%;
      gap: 18px;
    }
    .subscribe-hero__copy h1 {
      max-width: none;
      font-size: 40px;
    }
    .subscribe-hero__sub { font-size: 15px; max-width: 620px; }
    .plans-rail {
      grid-auto-flow: unset;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      grid-auto-columns: unset;
      overflow: visible;
      padding: 6px 2px 4px;
      gap: 18px;
      align-items: stretch;
    }
    .plan-card {
      scroll-snap-align: unset;
      min-height: 100%;
    }
    .plan-card.is-recommended {
      transform: translateY(-10px) scale(1.02);
      z-index: 2;
    }
    .plan-card:hover {
      transform: translateY(-6px);
      border-color: ${T.amber};
      box-shadow: 0 28px 56px rgba(11,30,54,0.12);
    }
    .plan-card.is-recommended:hover {
      transform: translateY(-12px) scale(1.02);
    }
    .plan-card__header { padding: 22px 20px 16px; }
    .plan-card__body {
      padding: 16px 18px 18px;
      gap: 14px;
    }
    .plan-card__price { font-size: 46px; }
    .plan-metrics { gap: 10px; }
    .plan-metric { padding: 12px; }
    .plan-metric__value { font-size: 22px; }
    .plan-list { gap: 9px; }
    .plan-list li { font-size: 13px; }
    .desktop-only { display: block; }
    .mobile-only { display: none !important; }
    .interactive-btn:hover {
      filter: brightness(1.05);
      transform: translateY(-1px);
    }
  }

  @media (min-width: 980px) and (max-height: 900px) {
    .subscribe-steps { display: none; }
    .plan-card__blurb { font-size: 12px; }
  }
`;
