'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import {
  getPublicPlanScopeItems,
  SUBSCRIBE_THEME as T,
  type PublicPlanPayload,
} from '@/lib/public-plan-scope';
import { getCustomerUserEmail } from '@/lib/customer-account';
import { isCustomerLoggedIn, startCustomerCheckout } from '@/lib/customer-checkout';

const STEPS_NEW = ['Choose plan', 'Start free trial', 'Download app', 'Sign in'];
const STEPS_UPGRADE = ['Choose plan', 'Stripe checkout', 'Plan upgraded'];

function CheckIcon({ dimmed }: { dimmed?: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden style={{ flexShrink: 0, opacity: dimmed ? 0.35 : 1 }}>
      <circle cx="10" cy="10" r="9" fill={dimmed ? '#E6E0D6' : T.amberSoft} />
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
    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden style={{ flexShrink: 0, opacity: 0.45 }}>
      <circle cx="10" cy="10" r="9" fill="#F1EEE8" />
      <path d="M7 7L13 13M13 7L7 13" stroke={T.inkFaint} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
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

  useEffect(() => {
    setLoggedIn(isCustomerLoggedIn());
    setSignedInEmail(getCustomerUserEmail());
    const load = async () => {
      try {
        const res = await fetch('/api/public/plans', { cache: 'no-store' });
        const json = await res.json();
        if (!json.success) throw new Error(json.message || 'Failed to load plans');
        setPlans(json.data || []);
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
          <div className="subscribe-hero__badge">
            <span className="subscribe-hero__dot" />
            <span>TidyFlow Plans</span>
          </div>
          <div className="subscribe-hero__row">
            <div>
              <h1>{loggedIn ? 'Upgrade your plan' : 'Choose your plan'}</h1>
              <p>
                {loggedIn
                  ? `Signed in${signedInEmail ? ` as ${signedInEmail}` : ''}. Pick a plan to continue checkout.`
                  : 'Free trial · no card required. Most teams start with Startup.'}
              </p>
            </div>
            <div className="subscribe-hero__actions">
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

        <div className="plans-rail">
          {loading &&
            [0, 1, 2].map((i) => (
              <div key={i} className="plan-card plan-card--skeleton">
                <div className="skeleton-shimmer" style={{ width: '42%', height: 12, borderRadius: 4, marginBottom: 10 }} />
                <div className="skeleton-shimmer" style={{ width: '58%', height: 28, borderRadius: 6, marginBottom: 14 }} />
                <div className="skeleton-shimmer" style={{ width: '100%', height: 40, borderRadius: 10 }} />
              </div>
            ))}

          {!loading &&
            plans.map((plan) => {
              const slug = String(plan.tier || '').toLowerCase();
              const recommended = plan.tier === recommendedTier;
              const scope = getPublicPlanScopeItems(plan);
              const limits = scope.filter((s) => s.kind === 'limit');
              const features = scope.filter((s) => s.kind === 'feature');
              const hasTrial = typeof plan.trialDays === 'number' && plan.trialDays > 0;
              const isExpanded = expandedTier === plan.tier;

              const ctaStyle: CSSProperties = {
                marginTop: 'auto',
                display: 'block',
                width: '100%',
                textAlign: 'center',
                textDecoration: 'none',
                border: 'none',
                borderRadius: 12,
                padding: '12px 14px',
                fontWeight: 800,
                fontSize: 13,
                cursor: 'pointer',
                boxSizing: 'border-box',
                background: recommended
                  ? `linear-gradient(90deg, ${T.amber}, ${T.amberDeep})`
                  : `linear-gradient(135deg, ${T.navyDeep}, ${T.navyMid || T.navy})`,
                color: recommended ? T.navyDeep : '#fff',
                boxShadow: recommended
                  ? '0 8px 20px rgba(217,119,6,0.18)'
                  : '0 8px 18px rgba(11,30,54,0.12)',
              };

              return (
                <article key={plan.tier} className={`plan-card${recommended ? ' is-recommended' : ''}`}>
                  {recommended ? <div className="plan-card__badge">Most popular</div> : null}

                  <div className={`plan-card__header${recommended ? ' is-recommended' : ''}`}>
                    <p className="plan-card__label">{plan.label}</p>
                    <p className="plan-card__price">
                      <span className="plan-card__currency">$</span>
                      {Number(plan.monthlyPrice || 0).toFixed(0)}
                      <span className="plan-card__period">/mo</span>
                    </p>
                    {hasTrial ? (
                      <p className="plan-card__trial">
                        <span />
                        {plan.trialDays}-day free trial
                      </p>
                    ) : null}
                  </div>

                  <div className="plan-card__body">
                    <ul className="plan-list">
                      {limits.slice(0, 3).map((item) => (
                        <li key={item.id}>
                          <CheckIcon />
                          <span style={{ flex: 1, color: T.ink }}>{item.label}</span>
                          <strong>{item.value}</strong>
                        </li>
                      ))}
                    </ul>

                    <button
                      type="button"
                      className="mobile-only plan-details-toggle"
                      onClick={() => setExpandedTier(isExpanded ? null : plan.tier)}
                    >
                      {isExpanded ? 'Hide details ▲' : 'See full details ▼'}
                    </button>

                    <div className={`plan-details${isExpanded ? ' is-open' : ''}`}>
                      {limits.length > 3 ? <p className="plan-section">Monthly allowances</p> : null}
                      <ul className="plan-list">
                        {limits.slice(3).map((item) => (
                          <li key={item.id} style={{ opacity: item.included ? 1 : 0.6 }}>
                            {item.included ? <CheckIcon /> : <CrossIcon />}
                            <span
                              style={{
                                flex: 1,
                                textDecoration: item.included ? 'none' : 'line-through',
                                color: item.included ? T.ink : T.inkFaint,
                              }}
                            >
                              {item.label}
                            </span>
                            <strong style={{ color: item.included ? T.navy : T.inkFaint }}>
                              {item.included ? item.value : '—'}
                            </strong>
                          </li>
                        ))}
                      </ul>

                      <div className="plan-divider" />
                      <p className="plan-section">Features included</p>
                      <ul className="plan-list" style={{ marginBottom: 12 }}>
                        {features.map((item) => (
                          <li key={item.id} style={{ opacity: item.included ? 1 : 0.5 }}>
                            {item.included ? <CheckIcon /> : <CrossIcon />}
                            <span style={{ flex: 1, color: item.included ? T.inkMid : T.inkFaint }}>
                              {item.label}
                            </span>
                          </li>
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
              <p className="subscribe-guarantee__text">
                {loggedIn
                  ? 'Payment is completed on Stripe. Cancel anytime from your customer dashboard.'
                  : 'Start your free trial without a card. Add payment later if you want to keep your plan after the trial.'}
              </p>
            </div>
          </div>
        </footer>
      </div>
    </main>
  );
}

const SUBSCRIBE_CSS = `
  @keyframes shimmer {
    0% { background-position: -200% 0; }
    100% { background-position: 200% 0; }
  }
  .subscribe-page {
    min-height: 100vh;
    min-height: 100dvh;
    background:
      radial-gradient(1000px 420px at 50% -8%, ${T.amberSoft} 0%, transparent 55%),
      radial-gradient(700px 360px at 100% 100%, rgba(11,30,54,0.06), transparent 50%),
      ${T.canvas};
    font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
    padding: 16px 12px 28px;
    box-sizing: border-box;
    color: ${T.ink};
  }
  .subscribe-frame {
    max-width: 1120px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .subscribe-hero__badge {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    background: ${T.amberSoft};
    border: 1px solid ${T.border};
    border-radius: 999px;
    padding: 5px 12px;
    margin-bottom: 10px;
    color: ${T.amberDeep};
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.4px;
    text-transform: uppercase;
  }
  .subscribe-hero__dot {
    width: 6px;
    height: 6px;
    border-radius: 99px;
    background: ${T.amberDeep};
  }
  .subscribe-hero__row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
  }
  .subscribe-hero h1 {
    margin: 0;
    font-size: clamp(26px, 5vw, 38px);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.12;
    color: ${T.navy};
  }
  .subscribe-hero p {
    margin: 8px 0 0;
    max-width: 520px;
    color: ${T.inkMid};
    font-size: 14px;
    line-height: 1.5;
  }
  .subscribe-link {
    color: ${T.navy};
    font-weight: 800;
    font-size: 13px;
    text-decoration: none;
  }
  .subscribe-steps {
    position: relative;
    margin-top: 18px;
    max-width: 680px;
  }
  .subscribe-steps__line {
    position: absolute;
    top: 15px;
    left: 12%;
    right: 12%;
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
  }
  .skeleton-shimmer {
    background: linear-gradient(90deg, #F3EFE9 25%, #EBE5DB 50%, #F3EFE9 75%);
    background-size: 200% 100%;
    animation: shimmer 1.6s infinite linear;
  }
  .plans-rail {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(260px, 86vw);
    gap: 12px;
    overflow-x: auto;
    padding: 4px 2px 10px;
    scroll-snap-type: x mandatory;
    -webkit-overflow-scrolling: touch;
  }
  .plan-card {
    scroll-snap-align: start;
    background: #fff;
    border-radius: 20px;
    border: 1px solid ${T.border};
    box-shadow: 0 10px 28px rgba(11,30,54,0.06);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    position: relative;
    min-height: 100%;
    transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
  }
  .plan-card.is-recommended {
    border: 2.5px solid ${T.amber};
    box-shadow: 0 16px 36px rgba(11,30,54,0.1);
  }
  .plan-card__badge {
    position: absolute;
    top: 12px;
    right: 12px;
    background: linear-gradient(135deg, ${T.amber}, ${T.amberDeep});
    color: ${T.navyDeep};
    font-size: 9px;
    font-weight: 900;
    letter-spacing: 0.8px;
    text-transform: uppercase;
    padding: 4px 10px;
    border-radius: 999px;
    z-index: 2;
  }
  .plan-card__header {
    padding: 18px 16px 14px;
    background: linear-gradient(180deg, #FAF7F2, #F3EFE7);
    color: ${T.ink};
  }
  .plan-card__header.is-recommended {
    background: linear-gradient(145deg, ${T.navyDeep}, ${T.navyMid});
    color: #fff;
  }
  .plan-card__label {
    margin: 0 0 4px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 1.1px;
    text-transform: uppercase;
    color: ${T.amberDeep};
  }
  .plan-card__header.is-recommended .plan-card__label { color: ${T.amber}; }
  .plan-card__price {
    margin: 0;
    font-size: 34px;
    font-weight: 800;
    letter-spacing: -1px;
    display: flex;
    align-items: baseline;
    gap: 2px;
  }
  .plan-card__currency { font-size: 18px; font-weight: 700; transform: translateY(-3px); }
  .plan-card__period {
    font-size: 12px;
    font-weight: 600;
    margin-left: 2px;
    opacity: 0.7;
  }
  .plan-card__trial {
    margin: 10px 0 0;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: ${T.amberSoft};
    color: ${T.amberDeep};
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.3px;
  }
  .plan-card__header.is-recommended .plan-card__trial {
    background: rgba(245,158,11,0.16);
    color: ${T.amber};
  }
  .plan-card__trial span {
    width: 4px;
    height: 4px;
    border-radius: 99px;
    background: currentColor;
  }
  .plan-card__body {
    padding: 14px 16px 16px;
    flex: 1;
    display: flex;
    flex-direction: column;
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
    gap: 8px;
    font-size: 12.5px;
    color: ${T.inkMid};
    font-weight: 500;
  }
  .plan-list strong {
    color: ${T.navy};
    font-size: 12.5px;
    font-weight: 700;
  }
  .plan-details { display: none; }
  .plan-details.is-open { display: block; }
  .plan-details-toggle {
    align-self: flex-start;
    margin: 10px 0;
    border: none;
    background: transparent;
    color: ${T.amberDeep};
    font-weight: 800;
    font-size: 12px;
    padding: 0;
    cursor: pointer;
  }
  .plan-section {
    margin: 8px 0;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.1px;
    text-transform: uppercase;
    color: ${T.amberDeep};
  }
  .plan-divider {
    margin: 12px 0 8px;
    border-top: 1px dashed ${T.border};
  }
  .subscribe-foot { margin-top: 2px; }
  .subscribe-guarantee {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    background: #fff;
    border: 1px solid ${T.border};
    border-radius: 16px;
    padding: 14px 16px;
    box-shadow: 0 4px 18px rgba(11,30,54,0.03);
  }
  .subscribe-guarantee__icon {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    background: ${T.amberSoft};
    display: grid;
    place-items: center;
    color: ${T.amberDeep};
    font-size: 14px;
    font-weight: 800;
    flex-shrink: 0;
  }
  .subscribe-guarantee__title {
    margin: 0 0 3px;
    color: ${T.navy};
    font-weight: 800;
    font-size: 13px;
  }
  .subscribe-guarantee__text {
    margin: 0;
    color: ${T.inkMid};
    font-size: 12.5px;
    line-height: 1.45;
  }
  .desktop-only { display: none; }
  .mobile-only { display: block; }
  .interactive-btn { transition: transform 0.15s ease, filter 0.15s ease; }
  .interactive-btn:active { transform: translateY(0); }

  @media (min-width: 900px) {
    .subscribe-page {
      height: 100vh;
      height: 100dvh;
      overflow: hidden;
      padding: 20px 18px;
      display: flex;
      align-items: center;
    }
    .subscribe-frame {
      width: 100%;
      max-height: calc(100dvh - 40px);
      gap: 12px;
    }
    .plans-rail {
      grid-auto-flow: unset;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      grid-auto-columns: unset;
      overflow: visible;
      padding: 0;
      gap: 16px;
      flex: 1;
      min-height: 0;
    }
    .plan-card { min-height: 0; }
    .plan-card:hover {
      transform: translateY(-4px);
      border-color: ${T.amber};
      box-shadow: 0 20px 40px rgba(11,30,54,0.1);
    }
    .plan-card__header { padding: 22px 20px 16px; }
    .plan-card__body { padding: 16px 20px 18px; overflow: auto; }
    .plan-card__price { font-size: 40px; }
    .plan-details { display: block !important; }
    .desktop-only { display: block; }
    .mobile-only { display: none !important; }
    .interactive-btn:hover {
      filter: brightness(1.05);
      transform: translateY(-1px);
    }
  }

  @media (min-width: 900px) and (max-height: 820px) {
    .subscribe-steps { display: none; }
    .plan-details { display: none !important; }
    .plan-card__body { padding-top: 12px; }
  }
`;
