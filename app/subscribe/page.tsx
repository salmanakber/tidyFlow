'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  getPublicPlanBlurb,
  getPublicPlanScopeItems,
  SUBSCRIBE_THEME as T,
  type PublicPlanPayload,
  type ScopeItem,
} from '@/lib/public-plan-scope';
import { getCustomerUserEmail } from '@/lib/customer-account';
import { isCustomerLoggedIn, startCustomerCheckout } from '@/lib/customer-checkout';

const STEPS_NEW = ['Choose plan', 'Start free trial', 'Download app', 'Sign in'];
const STEPS_UPGRADE = ['Choose plan', 'Stripe checkout', 'Plan upgraded'];

function formatMoney(n: number) {
  return `$${Number(n || 0).toFixed(0)}`;
}

export default function SubscribeIndexPage() {
  const [plans, setPlans] = useState<PublicPlanPayload[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [signedInEmail, setSignedInEmail] = useState('');
  const [checkoutTier, setCheckoutTier] = useState<string | null>(null);
  const [mobileTier, setMobileTier] = useState<string>('');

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
        const preferred =
          next.find((p) => p.tier === 'STANDARD')?.tier ||
          next[Math.min(1, Math.max(0, next.length - 1))]?.tier ||
          next[0]?.tier ||
          '';
        setMobileTier(preferred);
      } catch (e: any) {
        setError(e?.message || 'Could not load plans');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const recommendedTier =
    plans.length >= 3 ? plans[1]?.tier : plans.length === 2 ? plans[1]?.tier : plans[0]?.tier;

  const steps = loggedIn ? STEPS_UPGRADE : STEPS_NEW;

  const comparisonRows = useMemo(() => {
    if (!plans.length) return [] as Array<{ id: string; label: string; kind: ScopeItem['kind']; cells: ScopeItem[] }>;
    const byId = new Map<string, { label: string; kind: ScopeItem['kind']; cells: ScopeItem[] }>();
    for (const plan of plans) {
      for (const item of getPublicPlanScopeItems(plan)) {
        const row = byId.get(item.id) || { label: item.label, kind: item.kind, cells: [] };
        row.cells.push(item);
        byId.set(item.id, row);
      }
    }
    return Array.from(byId.entries()).map(([id, row]) => ({ id, ...row }));
  }, [plans]);

  const limitRows = comparisonRows.filter((r) => r.kind === 'limit');
  const featureRows = comparisonRows.filter((r) => r.kind === 'feature');

  const mobilePlan = plans.find((p) => p.tier === mobileTier) || plans[0];
  const mobileScope = mobilePlan ? getPublicPlanScopeItems(mobilePlan) : [];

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

  const ctaLabel = (plan: PublicPlanPayload) => {
    const hasTrial = typeof plan.trialDays === 'number' && plan.trialDays > 0;
    if (loggedIn) {
      if (checkoutTier === plan.tier) return 'Opening Stripe…';
      return hasTrial ? `Upgrade · ${plan.trialDays}-day trial` : `Upgrade to ${plan.label}`;
    }
    return hasTrial ? `Start ${plan.trialDays}-day trial` : `Continue with ${plan.label}`;
  };

  const onCta = (plan: PublicPlanPayload) => {
    if (loggedIn) void startUpgrade(plan.tier);
  };

  return (
    <main className="sp">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      <section className="sp-hero">
        <div className="sp-hero__glow" aria-hidden />
        <div className="sp-hero__mesh" aria-hidden />
        <div className="sp-hero__inner">
          <div className="sp-top">
            <div className="sp-brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/assets/logot-transparent.png"
                alt=""
                width={36}
                height={36}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = '/assets/new-icon.png';
                }}
              />
              <div>
                <p className="sp-kicker">TidyFlow</p>
                <p className="sp-brand-sub">Operations pricing</p>
              </div>
            </div>
            {!loggedIn ? (
              <Link href="/login" className="sp-ghost">
                Sign in
              </Link>
            ) : (
              <Link href="/account/billing" className="sp-ghost">
                ← Billing
              </Link>
            )}
          </div>

          <h1>{loggedIn ? 'Upgrade your plan' : 'Pick the plan that fits your crew'}</h1>
          <p className="sp-lead">
            {loggedIn
              ? `Signed in${signedInEmail ? ` as ${signedInEmail}` : ''}. Compare every limit side by side, then checkout on Stripe.`
              : '14-day free trial · no card required. See cleaners, properties, AI, invoicing, and messaging in one view.'}
          </p>

          <div className="sp-steps desktop-only">
            {steps.map((step, i) => (
              <div key={step} className={`sp-step${i === 0 ? ' is-on' : ''}`}>
                <span>{i + 1}</span>
                {step}
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="sp-shell">
        {error ? <p className="sp-error">{error}</p> : null}

        {loading ? (
          <div className="sp-loading">
            <div className="sp-skel" />
            <div className="sp-skel" />
            <div className="sp-skel" />
          </div>
        ) : null}

        {/* ========== DESKTOP: headers + full comparison matrix ========== */}
        {!loading && plans.length > 0 ? (
          <div className="sp-desk desktop-only">
            <div className="sp-heads" style={{ gridTemplateColumns: `repeat(${plans.length}, minmax(0, 1fr))` }}>
              {plans.map((plan) => {
                const rec = plan.tier === recommendedTier;
                const hasTrial = typeof plan.trialDays === 'number' && plan.trialDays > 0;
                return (
                  <article key={plan.tier} className={`sp-head${rec ? ' is-rec' : ''}`}>
                    {rec ? <div className="sp-pill">Most popular</div> : <div className="sp-pill sp-pill--ghost" />}
                    <p className="sp-name">{plan.label}</p>
                    <p className="sp-price">
                      {formatMoney(plan.monthlyPrice)}
                      <span>/mo</span>
                    </p>
                    <p className="sp-blurb">{getPublicPlanBlurb(plan.tier)}</p>
                    {hasTrial ? <p className="sp-trial">{plan.trialDays}-day free trial</p> : null}

                    {loggedIn === false ? (
                      <Link href={`/subscribe/${String(plan.tier).toLowerCase()}`} className={`sp-cta${rec ? ' is-rec' : ''}`}>
                        {ctaLabel(plan)}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className={`sp-cta${rec ? ' is-rec' : ''}`}
                        disabled={loggedIn !== true || !!checkoutTier}
                        onClick={() => onCta(plan)}
                      >
                        {loggedIn !== true ? 'Checking…' : ctaLabel(plan)}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>

            <div className="sp-matrix">
              <ComparisonBlock title="Team & capacity" rows={limitRows.slice(0, 4)} plans={plans} recommendedTier={recommendedTier} />
              <ComparisonBlock title="Monthly allowances" rows={limitRows.slice(4)} plans={plans} recommendedTier={recommendedTier} />
              <ComparisonBlock title="Features" rows={featureRows} plans={plans} recommendedTier={recommendedTier} />
            </div>
          </div>
        ) : null}

        {/* ========== MOBILE: tabbed single plan ========== */}
        {!loading && mobilePlan ? (
          <div className="sp-mob mobile-only">
            <div className="sp-tabs" role="tablist" aria-label="Plans">
              {plans.map((p) => (
                <button
                  key={p.tier}
                  type="button"
                  role="tab"
                  aria-selected={p.tier === mobilePlan.tier}
                  className={`sp-tab${p.tier === mobilePlan.tier ? ' is-on' : ''}${p.tier === recommendedTier ? ' is-rec' : ''}`}
                  onClick={() => setMobileTier(p.tier)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <article className={`sp-mcard${mobilePlan.tier === recommendedTier ? ' is-rec' : ''}`}>
              {mobilePlan.tier === recommendedTier ? <div className="sp-pill">Most popular</div> : null}
              <p className="sp-name">{mobilePlan.label}</p>
              <p className="sp-price">
                {formatMoney(mobilePlan.monthlyPrice)}
                <span>/mo</span>
              </p>
              <p className="sp-blurb">{getPublicPlanBlurb(mobilePlan.tier)}</p>
              {typeof mobilePlan.trialDays === 'number' && mobilePlan.trialDays > 0 ? (
                <p className="sp-trial">{mobilePlan.trialDays}-day free trial</p>
              ) : null}

              <div className="sp-mgrid">
                {mobileScope
                  .filter((s) => s.kind === 'limit' && ['properties', 'cleaners', 'managers', 'aiAgents', 'aiWorkforceCredits', 'aiWorkforceLiveMinutes'].includes(s.id))
                  .map((s) => (
                    <div key={s.id} className="sp-mstat">
                      <strong>{s.value}</strong>
                      <span>{s.label.replace(' / month', '')}</span>
                    </div>
                  ))}
              </div>

              <ul className="sp-mlist">
                {mobileScope
                  .filter((s) => s.kind === 'feature')
                  .map((s) => (
                    <li key={s.id} className={s.included ? '' : 'is-off'}>
                      <i aria-hidden>{s.included ? '✓' : '–'}</i>
                      {s.label}
                    </li>
                  ))}
              </ul>

              {loggedIn === false ? (
                <Link
                  href={`/subscribe/${String(mobilePlan.tier).toLowerCase()}`}
                  className={`sp-cta${mobilePlan.tier === recommendedTier ? ' is-rec' : ''}`}
                >
                  {ctaLabel(mobilePlan)}
                </Link>
              ) : (
                <button
                  type="button"
                  className={`sp-cta${mobilePlan.tier === recommendedTier ? ' is-rec' : ''}`}
                  disabled={loggedIn !== true || !!checkoutTier}
                  onClick={() => onCta(mobilePlan)}
                >
                  {loggedIn !== true ? 'Checking…' : ctaLabel(mobilePlan)}
                </button>
              )}
            </article>
          </div>
        ) : null}

        <p className="sp-foot">Free trial · No card required · Cancel anytime</p>
      </div>
    </main>
  );
}

function ComparisonBlock({
  title,
  rows,
  plans,
  recommendedTier,
}: {
  title: string;
  rows: Array<{ id: string; label: string; kind: ScopeItem['kind']; cells: ScopeItem[] }>;
  plans: PublicPlanPayload[];
  recommendedTier?: string;
}) {
  if (!rows.length) return null;
  return (
    <div className="sp-block">
      <div className="sp-block__title">{title}</div>
      <div className="sp-table" style={{ gridTemplateColumns: `minmax(160px, 1.1fr) repeat(${plans.length}, minmax(0, 1fr))` }}>
        {rows.map((row) => (
          <div key={row.id} className="sp-row">
            <div className="sp-row__label">{row.label}</div>
            {plans.map((plan, idx) => {
              const cell = row.cells[idx];
              const rec = plan.tier === recommendedTier;
              if (!cell) return <div key={plan.tier} className={`sp-cell${rec ? ' is-rec' : ''}`}>—</div>;
              return (
                <div key={plan.tier} className={`sp-cell${rec ? ' is-rec' : ''}${cell.included ? '' : ' is-off'}`}>
                  {row.kind === 'limit' ? (
                    <strong>{cell.included ? cell.value : '—'}</strong>
                  ) : cell.included ? (
                    <span className="sp-yes">Included</span>
                  ) : (
                    <span className="sp-no">—</span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,500;9..40,700;9..40,800&family=Sora:wght@600;700;800&display=swap');

  .sp {
    min-height: 100vh;
    min-height: 100dvh;
    background: ${T.canvas};
    color: ${T.ink};
    font-family: "DM Sans", ui-sans-serif, system-ui, sans-serif;
  }
  .sp-hero {
    position: relative;
    overflow: hidden;
    background: linear-gradient(155deg, ${T.navyDeep} 0%, ${T.navy} 48%, ${T.navyMid} 100%);
    color: #fff;
    padding: 18px 16px 28px;
  }
  .sp-hero__glow {
    position: absolute;
    width: 320px;
    height: 320px;
    top: -120px;
    right: -80px;
    border-radius: 50%;
    background: rgba(245,158,11,0.28);
    filter: blur(48px);
    pointer-events: none;
  }
  .sp-hero__mesh {
    position: absolute;
    inset: 0;
    opacity: 0.16;
    background-image:
      linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px);
    background-size: 28px 28px;
    mask-image: radial-gradient(ellipse at 25% 15%, #000 15%, transparent 70%);
    pointer-events: none;
  }
  .sp-hero__inner {
    position: relative;
    z-index: 1;
    max-width: 1120px;
    margin: 0 auto;
  }
  .sp-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 18px;
  }
  .sp-brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .sp-brand img {
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: rgba(255,255,255,0.1);
    border: 1px solid rgba(245,158,11,0.35);
    object-fit: contain;
    padding: 4px;
    box-sizing: border-box;
  }
  .sp-kicker {
    margin: 0;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: ${T.amber};
  }
  .sp-brand-sub {
    margin: 2px 0 0;
    font-size: 13px;
    font-weight: 700;
    color: rgba(255,255,255,0.78);
  }
  .sp-ghost {
    color: #fff;
    text-decoration: none;
    font-weight: 800;
    font-size: 13px;
    padding: 9px 14px;
    border-radius: 999px;
    border: 1px solid rgba(255,255,255,0.22);
    background: rgba(255,255,255,0.08);
  }
  .sp-hero h1 {
    margin: 0;
    font-family: Sora, "DM Sans", sans-serif;
    font-size: clamp(28px, 5vw, 44px);
    font-weight: 800;
    letter-spacing: -0.035em;
    line-height: 1.08;
    max-width: 14ch;
  }
  .sp-lead {
    margin: 10px 0 0;
    max-width: 52ch;
    font-size: 14.5px;
    line-height: 1.5;
    color: rgba(255,255,255,0.76);
  }
  .sp-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 18px;
  }
  .sp-step {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 12px;
    border-radius: 999px;
    background: rgba(255,255,255,0.06);
    border: 1px solid rgba(255,255,255,0.12);
    font-size: 12px;
    font-weight: 700;
    color: rgba(255,255,255,0.7);
  }
  .sp-step span {
    width: 20px;
    height: 20px;
    border-radius: 99px;
    display: grid;
    place-items: center;
    font-size: 11px;
    font-weight: 800;
    background: rgba(255,255,255,0.12);
  }
  .sp-step.is-on {
    background: rgba(245,158,11,0.16);
    border-color: rgba(245,158,11,0.4);
    color: #fff;
  }
  .sp-step.is-on span {
    background: ${T.amber};
    color: ${T.navyDeep};
  }

  .sp-shell {
    max-width: 1120px;
    margin: -18px auto 0;
    padding: 0 14px 28px;
    position: relative;
    z-index: 2;
  }
  .sp-error {
    background: #FEF2F2;
    border: 1px solid #FECACA;
    color: #991B1B;
    border-radius: 12px;
    padding: 10px 12px;
    font-size: 13px;
    font-weight: 600;
    margin: 0 0 12px;
  }
  .sp-loading {
    display: grid;
    gap: 12px;
    grid-template-columns: 1fr;
  }
  .sp-skel {
    height: 160px;
    border-radius: 18px;
    background: linear-gradient(90deg, #ebe5db 25%, #f5f0e8 50%, #ebe5db 75%);
    background-size: 200% 100%;
    animation: spShimmer 1.4s infinite linear;
  }
  @keyframes spShimmer {
    0% { background-position: 200% 0; }
    100% { background-position: -200% 0; }
  }

  .sp-heads {
    display: grid;
    gap: 14px;
    margin-bottom: 16px;
  }
  .sp-head, .sp-mcard {
    background: #fff;
    border: 1px solid ${T.border};
    border-radius: 22px;
    padding: 18px 18px 16px;
    box-shadow: 0 18px 40px rgba(11,30,54,0.08);
    position: relative;
  }
  .sp-head.is-rec, .sp-mcard.is-rec {
    border: 2px solid ${T.amber};
    box-shadow: 0 22px 48px rgba(11,30,54,0.14);
    background:
      linear-gradient(180deg, #fff 0%, #FFFCF7 100%);
  }
  .sp-pill {
    display: inline-flex;
    align-items: center;
    min-height: 22px;
    padding: 3px 10px;
    border-radius: 999px;
    background: linear-gradient(135deg, ${T.amber}, ${T.amberDeep});
    color: ${T.navyDeep};
    font-size: 10px;
    font-weight: 900;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    margin-bottom: 10px;
  }
  .sp-pill--ghost {
    visibility: hidden;
    background: transparent;
  }
  .sp-name {
    margin: 0;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: ${T.amberDeep};
  }
  .sp-price {
    margin: 6px 0 0;
    font-family: Sora, "DM Sans", sans-serif;
    font-size: 44px;
    font-weight: 800;
    letter-spacing: -0.04em;
    color: ${T.navyDeep};
    line-height: 1;
  }
  .sp-price span {
    font-family: "DM Sans", sans-serif;
    font-size: 14px;
    font-weight: 700;
    margin-left: 4px;
    color: ${T.inkMid};
  }
  .sp-blurb {
    margin: 10px 0 0;
    font-size: 13px;
    line-height: 1.4;
    color: ${T.inkMid};
    min-height: 2.8em;
  }
  .sp-trial {
    margin: 10px 0 0;
    display: inline-flex;
    padding: 5px 10px;
    border-radius: 999px;
    background: ${T.amberSoft};
    color: ${T.amberDeep};
    font-size: 11px;
    font-weight: 800;
  }
  .sp-cta {
    margin-top: 14px;
    display: block;
    width: 100%;
    text-align: center;
    text-decoration: none;
    border: none;
    border-radius: 14px;
    padding: 13px 14px;
    font-weight: 800;
    font-size: 14px;
    cursor: pointer;
    box-sizing: border-box;
    background: linear-gradient(135deg, ${T.navyDeep}, ${T.navyMid});
    color: #fff;
    box-shadow: 0 12px 24px rgba(11,30,54,0.18);
  }
  .sp-cta.is-rec {
    background: linear-gradient(90deg, ${T.amber}, ${T.amberDeep});
    color: ${T.navyDeep};
    box-shadow: 0 12px 26px rgba(217,119,6,0.28);
  }
  .sp-cta:disabled { opacity: 0.7; cursor: wait; }

  .sp-matrix {
    background: #fff;
    border: 1px solid ${T.border};
    border-radius: 22px;
    overflow: hidden;
    box-shadow: 0 18px 40px rgba(11,30,54,0.06);
  }
  .sp-block + .sp-block { border-top: 1px solid ${T.border}; }
  .sp-block__title {
    padding: 12px 18px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: ${T.amberDeep};
    background: #FBF8F2;
    border-bottom: 1px solid ${T.border};
  }
  .sp-row {
    display: contents;
  }
  .sp-table {
    display: grid;
  }
  .sp-row__label, .sp-cell {
    padding: 12px 16px;
    border-bottom: 1px solid #F0EBE3;
    font-size: 13px;
    display: flex;
    align-items: center;
  }
  .sp-row__label {
    font-weight: 700;
    color: ${T.inkMid};
    background: #FFFEFB;
  }
  .sp-cell {
    justify-content: center;
    text-align: center;
    color: ${T.navyDeep};
    font-weight: 700;
  }
  .sp-cell.is-rec {
    background: rgba(245,158,11,0.06);
  }
  .sp-cell.is-off { color: ${T.inkFaint}; font-weight: 600; }
  .sp-cell strong {
    font-family: Sora, "DM Sans", sans-serif;
    font-size: 15px;
    letter-spacing: -0.02em;
  }
  .sp-yes {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 76px;
    padding: 4px 10px;
    border-radius: 999px;
    background: ${T.amberSoft};
    color: ${T.amberDeep};
    font-size: 11px;
    font-weight: 800;
  }
  .sp-no { color: ${T.inkFaint}; }

  .sp-mob { display: none; }
  .sp-tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
    padding: 6px;
    background: #fff;
    border: 1px solid ${T.border};
    border-radius: 16px;
    margin-bottom: 12px;
    box-shadow: 0 10px 24px rgba(11,30,54,0.05);
  }
  .sp-tab {
    border: none;
    background: transparent;
    border-radius: 12px;
    padding: 10px 8px;
    font-weight: 800;
    font-size: 13px;
    color: ${T.inkMid};
    cursor: pointer;
  }
  .sp-tab.is-on {
    background: ${T.navyDeep};
    color: #fff;
  }
  .sp-tab.is-on.is-rec {
    background: linear-gradient(90deg, ${T.amber}, ${T.amberDeep});
    color: ${T.navyDeep};
  }
  .sp-mgrid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 14px;
  }
  .sp-mstat {
    background: #F8F4EC;
    border: 1px solid ${T.border};
    border-radius: 14px;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .sp-mstat strong {
    font-family: Sora, "DM Sans", sans-serif;
    font-size: 20px;
    color: ${T.navyDeep};
  }
  .sp-mstat span {
    font-size: 11px;
    font-weight: 700;
    color: ${T.inkMid};
  }
  .sp-mlist {
    list-style: none;
    margin: 14px 0 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .sp-mlist li {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
    color: ${T.inkMid};
  }
  .sp-mlist li.is-off { opacity: 0.45; text-decoration: line-through; }
  .sp-mlist i {
    width: 20px;
    height: 20px;
    border-radius: 99px;
    display: grid;
    place-items: center;
    font-style: normal;
    font-size: 11px;
    font-weight: 800;
    background: ${T.amberSoft};
    color: ${T.amberDeep};
    flex-shrink: 0;
  }
  .sp-mlist li.is-off i {
    background: #EEEAE3;
    color: ${T.inkFaint};
  }

  .sp-foot {
    margin: 16px 0 0;
    text-align: center;
    font-size: 12px;
    font-weight: 700;
    color: ${T.inkMid};
  }

  .desktop-only { display: block; }
  .mobile-only { display: none; }

  @media (max-width: 900px) {
    .desktop-only { display: none !important; }
    .mobile-only { display: block; }
    .sp-mob { display: block; }
    .sp-hero { padding-bottom: 34px; }
    .sp-hero h1 { max-width: none; font-size: 30px; }
    .sp-shell { margin-top: -22px; }
    .sp-loading { grid-template-columns: 1fr; }
  }

  @media (min-width: 901px) {
    .sp-loading { grid-template-columns: repeat(3, 1fr); }
    .sp-head:hover { transform: translateY(-3px); transition: transform 0.15s ease; }
  }
`;
