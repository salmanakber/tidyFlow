'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import {
  getPublicPlanScopeItems,
  type PublicPlanPayload,
} from '@/lib/public-plan-scope';
import { getCustomerUserEmail } from '@/lib/customer-account';
import { isCustomerLoggedIn, startCustomerCheckout } from '@/lib/customer-checkout';
import { AUTH, AuthLink } from '@/components/auth/AuthScreen';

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
    <main className="plans-screen">
      <style dangerouslySetInnerHTML={{ __html: `
        .plans-screen {
          min-height: 100vh;
          min-height: 100dvh;
          background: ${AUTH.bg};
          color: ${AUTH.ink};
          font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
        }
        .plans-top {
          background: ${AUTH.panel};
          border-bottom: 1px solid ${AUTH.line};
        }
        .plans-top-inner {
          max-width: 1100px;
          margin: 0 auto;
          padding: 14px 16px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .plans-brand {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }
        .plans-brand i {
          width: 10px;
          height: 10px;
          background: ${AUTH.accent};
          font-style: normal;
        }
        .plans-hero {
          max-width: 1100px;
          margin: 0 auto;
          padding: 28px 16px 18px;
          border-bottom: 1px solid ${AUTH.line};
          background: ${AUTH.panelAlt};
        }
        .plans-hero h1 {
          margin: 10px 0 0;
          font-size: clamp(28px, 6vw, 44px);
          font-weight: 900;
          letter-spacing: -0.04em;
          line-height: 1.05;
        }
        .plans-hero p {
          margin: 12px 0 0;
          max-width: 540px;
          color: ${AUTH.inkMid};
          font-size: 15px;
          line-height: 1.5;
        }
        .plans-grid {
          max-width: 1100px;
          margin: 0 auto;
          padding: 0 16px 40px;
          display: grid;
          grid-template-columns: 1fr;
          gap: 1px;
          background: ${AUTH.line};
          border: 1px solid ${AUTH.line};
          border-top: none;
        }
        .plan-card {
          background: ${AUTH.panel};
          display: flex;
          flex-direction: column;
          min-height: 100%;
        }
        .plan-card.is-rec { outline: 2px solid ${AUTH.accent}; outline-offset: -2px; z-index: 1; }
        .plan-head {
          padding: 20px 18px 16px;
          border-bottom: 1px solid ${AUTH.line};
          background: ${AUTH.panel};
        }
        .plan-card.is-rec .plan-head {
          background: ${AUTH.ink};
          color: #fff;
          border-bottom-color: ${AUTH.ink};
        }
        .plan-body { padding: 16px 18px 18px; display: flex; flex-direction: column; flex: 1; }
        .plan-details { display: none; }
        .plan-details.is-open { display: block; }
        .mobile-only { display: block; }
        .desktop-only { display: none; }
        @media (min-width: 860px) {
          .plans-hero { padding: 40px 24px 28px; }
          .plans-grid {
            grid-template-columns: repeat(3, 1fr);
            padding: 0 24px 56px;
          }
          .plan-details { display: block !important; }
          .mobile-only { display: none !important; }
          .desktop-only { display: block; }
        }
      `}} />

      <header className="plans-top">
        <div className="plans-top-inner">
          <div className="plans-brand">
            <i />
            TidyFlow
          </div>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', fontSize: 13, color: AUTH.inkMid }}>
            {loggedIn ? (
              <AuthLink href="/account/billing">Billing dashboard</AuthLink>
            ) : (
              <>
                <AuthLink href="/login">Sign in</AuthLink>
                <AuthLink href="/subscribe/startup">Start free trial</AuthLink>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="plans-hero">
        <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: '0.16em', textTransform: 'uppercase', color: AUTH.accent }}>
          Plans
        </p>
        <h1>{loggedIn ? 'Upgrade your plan' : 'Choose your plan'}</h1>
        <p>
          {loggedIn
            ? `Signed in${signedInEmail ? ` as ${signedInEmail}` : ''}. Pick a plan to continue checkout.`
            : 'Free trial · no card required. Most teams start with Startup.'}
        </p>
      </section>

      {error ? (
        <p style={{ maxWidth: 1100, margin: '12px auto 0', padding: '0 16px', color: AUTH.danger, fontWeight: 700 }}>
          {error}
        </p>
      ) : null}

      <div className="plans-grid">
        {loading &&
          [0, 1, 2].map((i) => (
            <div key={i} className="plan-card" style={{ minHeight: 280, padding: 20, color: AUTH.inkFaint }}>
              Loading…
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
              borderRadius: 0,
              padding: '13px 16px',
              fontWeight: 800,
              fontSize: 14,
              cursor: 'pointer',
              boxSizing: 'border-box',
              background: recommended ? AUTH.accent : AUTH.ink,
              color: recommended ? AUTH.ink : '#fff',
            };

            return (
              <article key={plan.tier} className={`plan-card${recommended ? ' is-rec' : ''}`}>
                <div className="plan-head">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                    <p
                      style={{
                        margin: 0,
                        fontSize: 11,
                        fontWeight: 800,
                        letterSpacing: '0.12em',
                        textTransform: 'uppercase',
                        color: recommended ? AUTH.accent : AUTH.accent,
                      }}
                    >
                      {plan.label}
                    </p>
                    {recommended ? (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 900,
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          background: AUTH.accent,
                          color: AUTH.ink,
                          padding: '4px 8px',
                        }}
                      >
                        Popular
                      </span>
                    ) : null}
                  </div>
                  <p style={{ margin: '10px 0 0', fontSize: 36, fontWeight: 900, letterSpacing: '-0.04em' }}>
                    ${Number(plan.monthlyPrice || 0).toFixed(0)}
                    <span style={{ fontSize: 13, fontWeight: 600, opacity: recommended ? 0.7 : 0.55 }}> /mo</span>
                  </p>
                  {hasTrial ? (
                    <p
                      style={{
                        margin: '10px 0 0',
                        fontSize: 12,
                        fontWeight: 800,
                        color: recommended ? AUTH.accent : AUTH.accentInk,
                      }}
                    >
                      {plan.trialDays}-day free trial
                    </p>
                  ) : null}
                </div>

                <div className="plan-body">
                  <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
                    {limits.slice(0, 3).map((item) => (
                      <li key={item.id} style={{ display: 'flex', gap: 8, fontSize: 13, color: AUTH.inkMid, fontWeight: 600 }}>
                        <span style={{ color: AUTH.accent, fontWeight: 900 }}>✓</span>
                        <span style={{ flex: 1 }}>{item.label}</span>
                        <strong style={{ color: AUTH.ink }}>{item.value}</strong>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="button"
                    className="mobile-only"
                    onClick={() => setExpandedTier(isExpanded ? null : plan.tier)}
                    style={{
                      alignSelf: 'flex-start',
                      margin: '12px 0',
                      border: 'none',
                      background: 'transparent',
                      color: AUTH.accent,
                      fontWeight: 800,
                      fontSize: 13,
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    {isExpanded ? 'Hide details' : 'See full details'}
                  </button>

                  <div className={`plan-details${isExpanded ? ' is-open' : ''}`}>
                    <div style={{ height: 1, background: AUTH.line, margin: '12px 0' }} />
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8, marginBottom: 14 }}>
                      {features.map((item) => (
                        <li
                          key={item.id}
                          style={{
                            display: 'flex',
                            gap: 8,
                            fontSize: 13,
                            color: item.included ? AUTH.inkMid : AUTH.inkFaint,
                            fontWeight: 600,
                          }}
                        >
                          <span>{item.included ? '✓' : '—'}</span>
                          {item.label}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {loggedIn === false ? (
                    <Link href={`/subscribe/${slug}`} style={ctaStyle}>
                      {hasTrial ? `Start ${plan.trialDays}-day trial` : `Continue with ${plan.label}`}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={loggedIn !== true || !!checkoutTier}
                      onClick={() => void startUpgrade(plan.tier)}
                      style={{ ...ctaStyle, cursor: checkoutTier ? 'wait' : 'pointer' }}
                    >
                      {checkoutTier === plan.tier
                        ? 'Opening Stripe…'
                        : hasTrial
                          ? `Upgrade with trial`
                          : `Upgrade to ${plan.label}`}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
      </div>

      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '0 16px 40px' }}>
        <div
          style={{
            border: `1px solid ${AUTH.line}`,
            background: AUTH.panel,
            padding: '16px 18px',
            display: 'flex',
            gap: 14,
            alignItems: 'flex-start',
          }}
        >
          <div style={{ width: 4, alignSelf: 'stretch', background: AUTH.accent, flexShrink: 0 }} />
          <div>
            <p style={{ margin: 0, fontWeight: 800, color: AUTH.ink, fontSize: 14 }}>
              Free trial · No card required · Cancel anytime
            </p>
            <p style={{ margin: '6px 0 0', color: AUTH.inkMid, fontSize: 13, lineHeight: 1.5 }}>
              {loggedIn
                ? 'Payment is completed on Stripe. Cancel anytime from your billing dashboard.'
                : 'Start free without a card. Add payment later if you want to keep your plan after the trial.'}
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
