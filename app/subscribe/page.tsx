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
import { BrandLink } from '@/components/auth/BrandFullscreen';

function CheckIcon({ dimmed }: { dimmed?: boolean }) {
  return (
    <span
      aria-hidden
      style={{
        width: 18,
        height: 18,
        flexShrink: 0,
        display: 'grid',
        placeItems: 'center',
        background: dimmed ? T.border : T.amber,
        color: dimmed ? T.inkFaint : T.navyDeep,
        fontSize: 11,
        fontWeight: 900,
      }}
    >
      ✓
    </span>
  );
}

function CrossIcon() {
  return (
    <span
      aria-hidden
      style={{
        width: 18,
        height: 18,
        flexShrink: 0,
        display: 'grid',
        placeItems: 'center',
        background: '#F1EEE8',
        color: T.inkFaint,
        fontSize: 11,
        fontWeight: 900,
      }}
    >
      ×
    </span>
  );
}

function TidyFlowWordmark({ light }: { light?: boolean }) {
  return (
    <div className="tf-plans-logo">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/assets/logot-transparent.png"
        alt=""
        onError={(e) => {
          (e.target as HTMLImageElement).src = '/assets/new-icon.png';
        }}
      />
      <p className="tf-plans-wordmark" style={light ? { color: '#fff' } : undefined}>
        Tidy<span>Flow</span>
      </p>
    </div>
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
    <main className="tf-plans">
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .tf-plans {
          min-height: 100vh;
          min-height: 100dvh;
          background: ${T.canvas};
          font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
          color: ${T.ink};
          display: flex;
          flex-direction: column;
        }
        .tf-plans-bar {
          background: linear-gradient(165deg, ${T.navyDeep} 0%, ${T.navy} 55%, ${T.navyMid} 100%);
          border-bottom: 3px solid ${T.amber};
          padding: 14px 18px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
        }
        .tf-plans-logo {
          display: flex;
          align-items: center;
          gap: 12px;
        }
        .tf-plans-logo img {
          width: 40px;
          height: 40px;
          object-fit: contain;
          background: rgba(255,255,255,0.08);
          border: 1px solid rgba(245,158,11,0.35);
          padding: 4px;
        }
        .tf-plans-wordmark {
          margin: 0;
          font-size: 17px;
          font-weight: 900;
          letter-spacing: -0.02em;
          color: ${T.ink};
        }
        .tf-plans-wordmark span { color: ${T.amber}; }
        .tf-plans-bar .tf-plans-wordmark { color: #fff; }
        .tf-plans-bar-nav {
          display: flex;
          align-items: center;
          gap: 14px;
          flex-wrap: wrap;
          font-size: 13px;
          color: rgba(255,255,255,0.75);
        }
        .tf-fs-link-light {
          color: ${T.amber};
          font-weight: 800;
          text-decoration: none;
        }
        .tf-fs-link {
          color: ${T.navy};
          font-weight: 800;
          text-decoration: none;
          border-bottom: 1px solid ${T.amber};
        }
        .tf-plans-hero {
          padding: 32px 18px 28px;
          text-align: center;
          border-bottom: 1px solid ${T.border};
          background: #fff;
        }
        .tf-plans-hero h1 {
          margin: 0;
          font-size: clamp(28px, 5.5vw, 42px);
          font-weight: 900;
          letter-spacing: -0.03em;
          color: ${T.navy};
        }
        .tf-plans-hero p {
          margin: 12px auto 0;
          max-width: 560px;
          font-size: 15px;
          line-height: 1.55;
          color: ${T.inkMid};
        }
        .tf-plans-body {
          flex: 1;
          padding: 0;
          width: 100%;
        }
        .tf-plans-grid-wrap {
          display: grid;
          grid-template-columns: 1fr;
          gap: 1px;
          background: ${T.border};
          border-top: 1px solid ${T.border};
          border-bottom: 1px solid ${T.border};
        }
        .tf-plan-card {
          background: #fff;
          display: flex;
          flex-direction: column;
          min-height: 280px;
        }
        .tf-plan-card.is-recommended {
          outline: 3px solid ${T.amber};
          outline-offset: -3px;
          z-index: 1;
          position: relative;
        }
        .tf-plan-head {
          padding: 22px 20px 18px;
          border-bottom: 1px solid ${T.border};
        }
        .tf-plan-head.is-navy {
          background: linear-gradient(165deg, ${T.navyDeep}, ${T.navy});
          color: #fff;
          border-bottom-color: ${T.amber};
        }
        .tf-plan-body {
          padding: 18px 20px 22px;
          flex: 1;
          display: flex;
          flex-direction: column;
        }
        .tf-plan-details { display: none; }
        .tf-plan-details.is-open { display: block; }
        .tf-plans-foot {
          padding: 20px 18px 32px;
          max-width: 720px;
          margin: 0 auto;
          width: 100%;
          box-sizing: border-box;
        }
        .tf-plans-guarantee {
          display: flex;
          gap: 14px;
          align-items: flex-start;
          padding: 16px 18px;
          border: 1px solid ${T.border};
          background: #fff;
        }
        .tf-plans-guarantee-icon {
          width: 36px;
          height: 36px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          background: ${T.amberSoft};
          color: ${T.amberDeep};
          font-weight: 900;
        }
        .tf-plan-cta {
          margin-top: auto;
          display: block;
          width: 100%;
          text-align: center;
          text-decoration: none;
          border: none;
          border-radius: 0;
          padding: 14px 16px;
          font-weight: 800;
          font-size: 14px;
          cursor: pointer;
          box-sizing: border-box;
        }
        .tf-plan-cta-primary {
          background: ${T.amberDeep};
          color: #fff;
        }
        .tf-plan-cta-navy {
          background: ${T.navy};
          color: #fff;
        }
        .tf-plan-badge {
          display: inline-block;
          margin-bottom: 10px;
          padding: 4px 10px;
          font-size: 10px;
          font-weight: 900;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          background: ${T.amber};
          color: ${T.navyDeep};
        }
        .skeleton-shimmer {
          background: linear-gradient(90deg, #F3EFE9 25%, #EBE5DB 50%, #F3EFE9 75%);
          background-size: 200% 100%;
          animation: tf-shimmer 1.6s infinite linear;
        }
        @keyframes tf-shimmer {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
        .desktop-only { display: none; }
        .mobile-only { display: block; }
        @media (min-width: 768px) {
          .tf-plans-bar { padding: 16px 28px; }
          .tf-plans-hero { padding: 44px 28px 36px; }
          .tf-plans-grid-wrap {
            grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
          }
          .tf-plan-head { padding: 28px 24px 22px; }
          .tf-plan-body { padding: 22px 24px 26px; }
          .tf-plan-details { display: block !important; }
          .desktop-only { display: block; }
          .mobile-only { display: none !important; }
        }
      `,
        }}
      />

      <header className="tf-plans-bar">
        <Link href="/subscribe" style={{ textDecoration: 'none' }}>
          <TidyFlowWordmark light />
        </Link>
        <nav className="tf-plans-bar-nav" aria-label="Account">
          {loggedIn ? (
            <>
              <span>{signedInEmail ? signedInEmail : 'Signed in'}</span>
              <BrandLink href="/account/billing" light>
                Billing dashboard
              </BrandLink>
            </>
          ) : (
            <>
              <BrandLink href="/login" light>
                Sign in
              </BrandLink>
              <BrandLink href="/subscribe/startup" light>
                Start free trial
              </BrandLink>
            </>
          )}
        </nav>
      </header>

      <section className="tf-plans-hero">
        <p
          style={{
            margin: '0 0 10px',
            fontSize: 11,
            fontWeight: 800,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: T.amberDeep,
          }}
        >
          TidyFlow plans
        </p>
        <h1>{loggedIn ? 'Upgrade your TidyFlow plan' : 'Choose your plan'}</h1>
        <p>
          {loggedIn
            ? `Signed in${signedInEmail ? ` as ${signedInEmail}` : ''}. Pick a plan to continue checkout.`
            : 'Free trial · no card required. Most teams start with Startup.'}
        </p>
        {!loggedIn ? (
          <p className="mobile-only" style={{ margin: '12px 0 0', fontSize: 14, color: T.inkMid }}>
            Already have an account? <BrandLink href="/login">Sign in</BrandLink>
          </p>
        ) : null}
      </section>

      <div className="tf-plans-body">
        {error ? (
          <p style={{ textAlign: 'center', color: '#dc2626', padding: '16px 18px', fontWeight: 600, margin: 0 }}>
            {error}
          </p>
        ) : null}

        <div className="tf-plans-grid-wrap">
          {loading &&
            [0, 1, 2].map((i) => (
              <div key={i} className="tf-plan-card">
                <div className="tf-plan-head">
                  <div className="skeleton-shimmer" style={{ width: '40%', height: 14, marginBottom: 12 }} />
                  <div className="skeleton-shimmer" style={{ width: '55%', height: 32, marginBottom: 10 }} />
                  <div className="skeleton-shimmer" style={{ width: '45%', height: 14 }} />
                </div>
                <div className="tf-plan-body">
                  <div className="skeleton-shimmer" style={{ width: '100%', height: 16, marginBottom: 10 }} />
                  <div className="skeleton-shimmer" style={{ width: '100%', height: 44 }} />
                </div>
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
              const ctaClass = recommended ? 'tf-plan-cta tf-plan-cta-primary' : 'tf-plan-cta tf-plan-cta-navy';

              return (
                <article
                  key={plan.tier}
                  className={`tf-plan-card${recommended ? ' is-recommended' : ''}`}
                >
                  <div className={`tf-plan-head${recommended ? ' is-navy' : ''}`}>
                    {recommended ? <span className="tf-plan-badge">Recommended</span> : null}
                    <p
                      style={{
                        margin: '0 0 6px',
                        fontSize: 11,
                        fontWeight: 800,
                        letterSpacing: '0.12em',
                        textTransform: 'uppercase',
                        color: recommended ? T.amber : T.amberDeep,
                      }}
                    >
                      {plan.label}
                    </p>
                    <p
                      style={{
                        margin: 0,
                        fontWeight: 900,
                        fontSize: 'clamp(32px, 4vw, 40px)',
                        letterSpacing: -1.2,
                        display: 'flex',
                        alignItems: 'baseline',
                        gap: 4,
                        color: recommended ? '#fff' : T.ink,
                      }}
                    >
                      <span style={{ fontSize: 20, fontWeight: 700 }}>$</span>
                      {Number(plan.monthlyPrice || 0).toFixed(0)}
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          color: recommended ? 'rgba(255,255,255,0.65)' : T.inkMid,
                          marginLeft: 2,
                        }}
                      >
                        / month
                      </span>
                    </p>
                    {hasTrial ? (
                      <p
                        style={{
                          margin: '12px 0 0',
                          display: 'inline-block',
                          background: recommended ? 'rgba(245,158,11,0.2)' : T.amberSoft,
                          color: recommended ? T.amber : T.amberDeep,
                          padding: '5px 10px',
                          fontSize: 11,
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          letterSpacing: 0.4,
                          border: recommended ? `1px solid ${T.amber}` : `1px solid ${T.border}`,
                        }}
                      >
                        {plan.trialDays}-day free trial
                      </p>
                    ) : null}
                  </div>

                  <div className="tf-plan-body">
                    <ul style={{ ...listStyle, marginBottom: 12 }}>
                      {limits.slice(0, 3).map((item) => (
                        <li key={item.id} style={rowStyle}>
                          <CheckIcon />
                          <span style={{ flex: 1, color: T.ink }}>{item.label}</span>
                          <strong style={{ color: T.navy, fontSize: 13, fontWeight: 700 }}>{item.value}</strong>
                        </li>
                      ))}
                    </ul>

                    <button
                      type="button"
                      className="mobile-only"
                      onClick={() => setExpandedTier(isExpanded ? null : plan.tier)}
                      style={{
                        alignSelf: 'flex-start',
                        marginBottom: 12,
                        border: 'none',
                        background: 'transparent',
                        color: T.amberDeep,
                        fontWeight: 800,
                        fontSize: 13,
                        padding: 0,
                        cursor: 'pointer',
                      }}
                    >
                      {isExpanded ? 'Hide details ▲' : 'See full details ▼'}
                    </button>

                    <div className={`tf-plan-details${isExpanded ? ' is-open' : ''}`}>
                      {limits.length > 3 && <p style={sectionLabel}>Monthly allowances</p>}
                      <ul style={listStyle}>
                        {limits.slice(3).map((item) => (
                          <li
                            key={item.id}
                            style={{
                              ...rowStyle,
                              opacity: item.included ? 1 : 0.6,
                            }}
                          >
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
                            <strong
                              style={{
                                color: item.included ? T.navy : T.inkFaint,
                                fontSize: 13,
                                fontWeight: 700,
                              }}
                            >
                              {item.included ? item.value : '—'}
                            </strong>
                          </li>
                        ))}
                      </ul>

                      <div style={{ margin: '14px 0 10px', borderTop: `1px solid ${T.border}` }} />
                      <p style={sectionLabel}>Features included</p>
                      <ul style={{ ...listStyle, marginBottom: 16 }}>
                        {features.map((item) => (
                          <li
                            key={item.id}
                            style={{
                              ...rowStyle,
                              opacity: item.included ? 1 : 0.5,
                            }}
                          >
                            {item.included ? <CheckIcon /> : <CrossIcon />}
                            <span style={{ flex: 1, color: item.included ? T.inkMid : T.inkFaint }}>
                              {item.label}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {loggedIn === false ? (
                      <Link href={`/subscribe/${slug}`} className={ctaClass}>
                        {hasTrial ? `Start ${plan.trialDays}-day trial` : `Continue with ${plan.label}`}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled={loggedIn !== true || !!checkoutTier}
                        onClick={() => void startUpgrade(plan.tier)}
                        className={ctaClass}
                        style={{
                          cursor: checkoutTier ? 'wait' : 'pointer',
                          opacity: loggedIn !== true || checkoutTier ? 0.75 : 1,
                        }}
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

        <div className="tf-plans-foot">
          <div className="tf-plans-guarantee">
            <div className="tf-plans-guarantee-icon">✓</div>
            <div>
              <p style={{ margin: '0 0 4px', color: T.navy, fontWeight: 800, fontSize: 14 }}>
                Free trial · No card required · Cancel anytime
              </p>
              <p style={{ margin: 0, color: T.inkMid, fontSize: 13, lineHeight: 1.5 }}>
                {loggedIn
                  ? 'Payment is completed on Stripe. Cancel anytime from your customer dashboard.'
                  : 'Start your free trial without a card. You can add payment later if you want to keep your plan after the trial.'}
              </p>
            </div>
          </div>

          {loggedIn ? (
            <p style={{ marginTop: 20, textAlign: 'center', fontSize: 14 }}>
              <BrandLink href="/account/billing">← Back to dashboard</BrandLink>
            </p>
          ) : null}
        </div>
      </div>
    </main>
  );
}

const sectionLabel: CSSProperties = {
  margin: '6px 0 10px',
  fontSize: 10,
  fontWeight: 800,
  letterSpacing: 1.1,
  textTransform: 'uppercase',
  color: T.amberDeep,
};

const listStyle: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'grid',
  gap: 10,
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  fontSize: 13,
  color: T.inkMid,
  fontWeight: 500,
};