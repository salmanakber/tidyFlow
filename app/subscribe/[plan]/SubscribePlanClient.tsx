'use client';

import { FormEvent, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { normalizePublicPlanSlug, planSlugToTier } from '@/lib/app-store-links';
import {
  getPublicPlanScopeItems,
  SUBSCRIBE_THEME as T,
  type PublicPlanPayload,
} from '@/lib/public-plan-scope';
import { evaluatePassword } from '@/lib/password-policy';
import GoogleSignInButton from '@/components/GoogleSignInButton';
import { getCustomerUserEmail, storeCustomerSession } from '@/lib/customer-account';
import { isCustomerLoggedIn, startCustomerCheckout } from '@/lib/customer-checkout';

export default function PublicSubscribePlanPage() {
  const params = useParams<{ plan: string }>();
  const searchParams = useSearchParams();
  const slug = normalizePublicPlanSlug(params?.plan);
  const tier = slug ? planSlugToTier(slug) : null;

  const [plan, setPlan] = useState<PublicPlanPayload | null>(null);
  const [loadingPlan, setLoadingPlan] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [useTrial, setUseTrial] = useState(true);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    companyName: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [signedInEmail, setSignedInEmail] = useState('');
  const autoCheckoutRef = useRef(false);

  const canceled = searchParams.get('canceled') === '1';
  const passwordCheck = useMemo(() => evaluatePassword(form.password), [form.password]);
  const passwordsMatch =
    form.confirmPassword.length > 0 && form.password === form.confirmPassword;
  const passwordReady = passwordCheck.valid && passwordsMatch;

  useEffect(() => {
    setLoggedIn(isCustomerLoggedIn());
    setSignedInEmail(getCustomerUserEmail());
  }, []);

  useEffect(() => {
    if (!tier) {
      setLoadingPlan(false);
      return;
    }
    const load = async () => {
      try {
        const res = await fetch(`/api/public/plans/${tier}`, { cache: 'no-store' });
        const json = await res.json();
        if (!json.success) throw new Error(json.message || 'Plan not found');
        setPlan(json.data);
        if (json.data?.trialDays === 0) setUseTrial(false);
      } catch (e: any) {
        setError(e?.message || 'Could not load this plan');
      } finally {
        setLoadingPlan(false);
      }
    };
    void load();
  }, [tier]);

  const continueLoggedInCheckout = async (trial = useTrial) => {
    if (!tier) return;
    setError('');
    setSubmitting(true);
    try {
      const url = await startCustomerCheckout({
        planTier: tier,
        useTrial: trial,
        source: 'web_logged_in_upgrade',
      });
      window.location.href = url;
    } catch (err: any) {
      setError(err?.message || 'Could not start checkout');
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!loggedIn || !tier || loadingPlan || !plan || canceled) return;
    if (autoCheckoutRef.current) return;
    autoCheckoutRef.current = true;
    void continueLoggedInCheckout(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, tier, loadingPlan, plan, canceled]);

  const scope = useMemo(() => (plan ? getPublicPlanScopeItems(plan) : []), [plan]);
  const limits = scope.filter((s) => s.kind === 'limit' && s.included).slice(0, 4);
  const featureLabels = scope
    .filter((s) => s.kind === 'feature' && s.included)
    .slice(0, 5)
    .map((s) => s.label);

  const submitSignup = async (opts: { skipCard?: boolean } = {}) => {
    if (!tier) return;
    setError('');
    if (!passwordCheck.valid) {
      setError(passwordCheck.message || 'Please choose a stronger password');
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    const skipCard = !!opts.skipCard;
    if (skipCard && (!useTrial || !(plan?.trialDays && plan.trialDays > 0))) {
      setError('Free trial is required to skip adding a card.');
      return;
    }
    setSubmitting(true);
    try {
      const { confirmPassword: _confirm, ...accountFields } = form;
      const res = await fetch('/api/public/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...accountFields,
          planTier: tier,
          useTrial: skipCard ? true : useTrial,
          skipCard,
        }),
      });
      const json = await res.json();
      if (!json.success || !json.data?.url) {
        const suffix =
          json.loginUrl
            ? ` Sign in at ${json.loginUrl === '/account/signin' || json.loginUrl === '/account/login' ? 'the customer dashboard' : json.loginUrl} to finish checkout.`
            : '';
        throw new Error((json.message || 'Could not start checkout') + suffix);
      }
      if (json.data.token && json.data.email) {
        try {
          storeCustomerSession(json.data.token, { email: json.data.email, role: 'OWNER' }, true);
          sessionStorage.setItem('tidyflow_subscribe_email', json.data.email);
        } catch {
          // ignore
        }
      }
      window.location.href = json.data.url;
    } catch (err: any) {
      setError(err?.message || 'Something went wrong');
      setSubmitting(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if ((plan?.trialDays ?? 0) > 0 && useTrial) {
      await submitSignup({ skipCard: true });
      return;
    }
    await submitSignup();
  };

  if (!slug || !tier) {
    return (
      <main style={shell}>
        <div style={{ ...card, maxWidth: 420, padding: 28, textAlign: 'center' }}>
          <h1 style={{ margin: '0 0 10px', color: T.navy, fontSize: 22, fontWeight: 800 }}>Plan not found</h1>
          <p style={{ color: T.inkMid, marginBottom: 18, fontSize: 14 }}>
            Use /subscribe/startup, /subscribe/standard, or /subscribe/premium.
          </p>
          <Link href="/subscribe" style={primaryBtn}>
            View all plans
          </Link>
        </div>
      </main>
    );
  }

  const trialDays = plan?.trialDays ?? 0;
  const hasTrial = trialDays > 0;

  return (
    <main style={shell}>
      <style dangerouslySetInnerHTML={{ __html: `
        .sp-shell {
          width: 100%;
          max-width: 980px;
        }
        .sp-card {
          display: grid;
          grid-template-columns: 1fr;
          background: #fff;
          border: 1px solid ${T.border || '#E6E0D6'};
          border-radius: 22px;
          overflow: hidden;
          box-shadow: 0 24px 60px rgba(11,30,54,0.10);
        }
        .sp-plan {
          background: linear-gradient(160deg, ${T.navyDeep} 0%, ${T.navyMid || T.navy} 100%);
          color: #fff;
          padding: 18px 18px 16px;
        }
        .sp-form {
          padding: 18px 18px 20px;
        }
        .sp-form-scroll {
          display: grid;
          gap: 10px;
        }
        .sp-split {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }
        .sp-input {
          width: 100%;
          box-sizing: border-box;
          border: 1px solid ${T.border || '#E6E0D6'};
          border-radius: 10px;
          padding: 10px 12px;
          font-size: 14px;
          color: ${T.navy};
          outline: none;
          background: #fff;
        }
        .sp-input:focus {
          border-color: ${T.amberDeep};
          box-shadow: 0 0 0 3px ${T.amberSoft};
        }
        .sp-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .sp-chip {
          font-size: 11px;
          font-weight: 700;
          padding: 5px 9px;
          border-radius: 999px;
          background: rgba(255,255,255,0.12);
          border: 1px solid rgba(255,255,255,0.18);
          color: rgba(255,255,255,0.92);
        }
        .sp-limits {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          margin-top: 12px;
        }
        .sp-limit {
          background: rgba(255,255,255,0.08);
          border: 1px solid rgba(255,255,255,0.12);
          border-radius: 12px;
          padding: 10px 11px;
        }
        .sp-mobile-top {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 8px;
        }
        @media (min-width: 860px) {
          .sp-card {
            grid-template-columns: 0.92fr 1.18fr;
            min-height: min(640px, calc(100vh - 48px));
          }
          .sp-plan {
            padding: 28px 26px;
            display: flex;
            flex-direction: column;
          }
          .sp-form {
            padding: 26px 28px;
            display: flex;
            flex-direction: column;
            justify-content: center;
          }
          .sp-form-scroll { gap: 11px; }
          .sp-mobile-top { display: none; }
        }
        @media (max-width: 859px) {
          .sp-plan .sp-desktop-only { display: none; }
        }
      `}} />

      <div className="sp-shell">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10 }}>
          <Link href="/subscribe" style={{ color: T.navy, fontWeight: 800, fontSize: 13, textDecoration: 'none' }}>
            ← All plans
          </Link>
          <p style={{ margin: 0, fontSize: 13, color: T.inkMid }}>
            Already have an account?{' '}
            <Link href="/login" style={{ color: T.navy, fontWeight: 800, textDecoration: 'none' }}>
              Sign in
            </Link>
          </p>
        </div>

        {canceled ? (
          <div
            style={{
              marginBottom: 12,
              background: T.amberSoft,
              border: `1px solid ${T.amber}`,
              color: T.navyDeep,
              borderRadius: 12,
              padding: '10px 14px',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            Checkout was canceled. Continue whenever you are ready.
          </div>
        ) : null}

        <div className="sp-card">
          <aside className="sp-plan">
            {loadingPlan ? (
              <p style={{ margin: 0, opacity: 0.75, fontSize: 14 }}>Loading plan…</p>
            ) : plan ? (
              <>
                <div className="sp-mobile-top">
                  <div>
                    <p style={{ margin: 0, color: T.amber, fontSize: 10, fontWeight: 800, letterSpacing: 1.1 }}>
                      {plan.label.toUpperCase()} PLAN
                    </p>
                    <p style={{ margin: '4px 0 0', fontSize: 28, fontWeight: 800, letterSpacing: -0.8 }}>
                      ${Number(plan.monthlyPrice || 0).toFixed(0)}
                      <span style={{ fontSize: 13, fontWeight: 600, opacity: 0.65 }}> /mo</span>
                    </p>
                  </div>
                  {hasTrial ? (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        color: T.navyDeep,
                        background: T.amber,
                        borderRadius: 999,
                        padding: '6px 10px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {trialDays}-day trial
                    </span>
                  ) : null}
                </div>

                <div className="sp-desktop-only">
                  <p style={{ margin: 0, color: T.amber, fontSize: 11, fontWeight: 800, letterSpacing: 1.2 }}>
                    {plan.label.toUpperCase()} PLAN
                  </p>
                  <h1 style={{ margin: '10px 0 0', fontSize: 34, fontWeight: 800, letterSpacing: -1, lineHeight: 1.1 }}>
                    Start free with {plan.label}
                  </h1>
                  <p style={{ margin: '10px 0 0', fontSize: 32, fontWeight: 800, letterSpacing: -1 }}>
                    ${Number(plan.monthlyPrice || 0).toFixed(0)}
                    <span style={{ fontSize: 14, fontWeight: 600, opacity: 0.6 }}> / month</span>
                  </p>
                  {hasTrial ? (
                    <p
                      style={{
                        margin: '14px 0 0',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        background: 'rgba(245,158,11,0.18)',
                        color: T.amber,
                        borderRadius: 999,
                        padding: '5px 11px',
                        fontSize: 11,
                        fontWeight: 800,
                      }}
                    >
                      {trialDays}-day free trial · no card to start
                    </p>
                  ) : null}

                  <div className="sp-limits">
                    {limits.map((item) => (
                      <div key={item.id} className="sp-limit">
                        <p style={{ margin: 0, fontSize: 11, opacity: 0.7, fontWeight: 600 }}>{item.label}</p>
                        <p style={{ margin: '4px 0 0', fontSize: 16, fontWeight: 800 }}>{item.value}</p>
                      </div>
                    ))}
                  </div>

                  {featureLabels.length ? (
                    <div style={{ marginTop: 'auto', paddingTop: 18 }}>
                      <p style={{ margin: '0 0 8px', fontSize: 11, fontWeight: 800, letterSpacing: 1, color: T.amber }}>
                        INCLUDED
                      </p>
                      <div className="sp-chips">
                        {featureLabels.map((label) => (
                          <span key={label} className="sp-chip">
                            {label}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <p style={{ margin: 0, color: '#FECACA', fontWeight: 700 }}>{error || 'Plan unavailable'}</p>
            )}
          </aside>

          <section className="sp-form">
            {loggedIn === null ? (
              <p style={{ margin: 0, color: T.inkMid, fontSize: 14 }}>Checking your account…</p>
            ) : loggedIn ? (
              <div style={{ display: 'grid', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 22, color: T.navy, fontWeight: 800 }}>Upgrade your plan</h2>
                <p style={{ margin: 0, color: T.inkMid, fontSize: 13, lineHeight: 1.45 }}>
                  Signed in as <strong style={{ color: T.navy }}>{signedInEmail || 'your account'}</strong>. Continue to Stripe — no new account.
                </p>
                {hasTrial && (
                  <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, color: T.navy }}>
                    <input
                      type="checkbox"
                      checked={useTrial}
                      onChange={(e) => setUseTrial(e.target.checked)}
                      style={{ marginTop: 2, accentColor: T.amberDeep }}
                    />
                    <span>
                      Include a {trialDays}-day free trial
                    </span>
                  </label>
                )}
                {error ? <p style={{ margin: 0, color: T.rose, fontSize: 13, fontWeight: 700 }}>{error}</p> : null}
                <button
                  type="button"
                  disabled={submitting || !plan}
                  onClick={() => void continueLoggedInCheckout(useTrial)}
                  style={{ ...primaryBtn, opacity: submitting || !plan ? 0.7 : 1 }}
                >
                  {submitting ? 'Opening Stripe…' : `Continue to Stripe`}
                </button>
                <Link href="/account/billing" style={{ textAlign: 'center', color: T.navy, fontWeight: 800, fontSize: 13, textDecoration: 'none' }}>
                  ← Back to dashboard
                </Link>
              </div>
            ) : (
              <div className="sp-form-scroll">
                <div>
                  <h2 style={{ margin: 0, fontSize: 22, color: T.navy, fontWeight: 800, letterSpacing: -0.3 }}>
                    Create your account
                  </h2>
                  <p style={{ margin: '6px 0 0', color: T.inkMid, fontSize: 13 }}>
                    Same email for web and the mobile app.
                  </p>
                </div>

                <GoogleSignInButton
                  portal="customer"
                  plan={slug || undefined}
                  useTrial={useTrial}
                  companyName={form.companyName}
                  next="/account/billing"
                  label="Continue with Google"
                />

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: T.inkFaint, fontSize: 12 }}>
                  <span style={{ flex: 1, height: 1, background: T.border || '#E6E0D6' }} />
                  or email
                  <span style={{ flex: 1, height: 1, background: T.border || '#E6E0D6' }} />
                </div>

                <form onSubmit={onSubmit} style={{ display: 'grid', gap: 10 }}>
                  <div className="sp-split">
                    <Field
                      label="First name"
                      value={form.firstName}
                      onChange={(v) => setForm((s) => ({ ...s, firstName: v }))}
                      autoComplete="given-name"
                    />
                    <Field
                      label="Last name"
                      value={form.lastName}
                      onChange={(v) => setForm((s) => ({ ...s, lastName: v }))}
                      autoComplete="family-name"
                    />
                  </div>
                  <Field
                    label="Company"
                    required
                    value={form.companyName}
                    onChange={(v) => setForm((s) => ({ ...s, companyName: v }))}
                    autoComplete="organization"
                  />
                  <Field
                    label="Work email"
                    type="email"
                    required
                    value={form.email}
                    onChange={(v) => setForm((s) => ({ ...s, email: v }))}
                    autoComplete="email"
                  />
                  <div className="sp-split">
                    <Field
                      label="Password"
                      type="password"
                      required
                      value={form.password}
                      onChange={(v) => setForm((s) => ({ ...s, password: v }))}
                      autoComplete="new-password"
                    />
                    <Field
                      label="Confirm"
                      type="password"
                      required
                      value={form.confirmPassword}
                      onChange={(v) => setForm((s) => ({ ...s, confirmPassword: v }))}
                      autoComplete="new-password"
                      hint={
                        form.confirmPassword
                          ? passwordsMatch
                            ? 'Match'
                            : 'No match'
                          : undefined
                      }
                      hintTone={form.confirmPassword ? (passwordsMatch ? 'ok' : 'error') : undefined}
                    />
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: T.inkMid }}>Password strength</span>
                      <span style={{ fontSize: 11, fontWeight: 800, color: passwordCheck.valid ? '#15803D' : T.amberDeep }}>
                        {passwordCheck.valid ? 'Strong' : form.password ? `${passwordCheck.score}/5` : '—'}
                      </span>
                    </div>
                    <div style={{ height: 5, borderRadius: 999, background: '#EDE8DF', overflow: 'hidden' }}>
                      <div
                        style={{
                          height: '100%',
                          width: `${(passwordCheck.score / 5) * 100}%`,
                          background: passwordCheck.valid
                            ? '#22C55E'
                            : passwordCheck.score >= 3
                              ? T.amber
                              : T.rose,
                          transition: 'width 0.2s ease',
                        }}
                      />
                    </div>
                  </div>

                  {hasTrial ? (
                    <label
                      style={{
                        display: 'flex',
                        gap: 10,
                        alignItems: 'flex-start',
                        background: T.amberSoft,
                        border: `1px solid rgba(217,119,6,0.2)`,
                        borderRadius: 10,
                        padding: '10px 12px',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={useTrial}
                        onChange={(e) => setUseTrial(e.target.checked)}
                        style={{ marginTop: 2, accentColor: T.amberDeep }}
                      />
                      <span style={{ fontSize: 13, color: T.navy, lineHeight: 1.35 }}>
                        <strong>{trialDays}-day free trial</strong>
                        <span style={{ color: T.inkMid }}> · no card required</span>
                      </span>
                    </label>
                  ) : null}

                  {error ? (
                    <p style={{ margin: 0, color: T.rose, fontSize: 13, fontWeight: 700 }}>
                      {error}{' '}
                      <Link href="/login" style={{ color: T.navy, textDecoration: 'underline' }}>
                        Sign in
                      </Link>
                    </p>
                  ) : null}

                  <button
                    type="submit"
                    disabled={submitting || !plan || !passwordReady}
                    style={{
                      ...primaryBtn,
                      opacity: submitting || !plan || !passwordReady ? 0.7 : 1,
                      pointerEvents: submitting || !plan || !passwordReady ? 'none' : 'auto',
                    }}
                  >
                    {submitting
                      ? 'Starting…'
                      : hasTrial && useTrial
                        ? `Start ${trialDays}-day free trial`
                        : 'Continue to payment'}
                  </button>

                  {hasTrial && useTrial ? (
                    <button
                      type="button"
                      disabled={submitting || !plan || !passwordReady}
                      onClick={() => void submitSignup()}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: T.inkMid,
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      Or continue with payment details →
                    </button>
                  ) : null}
                </form>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  required,
  hint,
  hintTone,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  hint?: string;
  hintTone?: 'ok' | 'error';
  autoComplete?: string;
}) {
  return (
    <label style={{ display: 'grid', gap: 4 }}>
      <span style={{ fontSize: 11, fontWeight: 800, color: T.navy }}>{label}</span>
      <input
        type={type}
        required={required}
        value={value}
        autoComplete={autoComplete}
        className="sp-input"
        onChange={(e) => onChange(e.target.value)}
      />
      {hint ? (
        <span
          style={{
            fontSize: 11,
            fontWeight: hintTone ? 700 : 500,
            color: hintTone === 'ok' ? '#15803D' : hintTone === 'error' ? T.rose : T.inkFaint,
          }}
        >
          {hint}
        </span>
      ) : null}
    </label>
  );
}

const shell: CSSProperties = {
  minHeight: '100vh',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: `radial-gradient(900px 360px at 50% 0%, ${T.amberSoft} 0%, transparent 55%), #FCFAF7`,
  fontFamily: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif',
  padding: '16px 14px',
  boxSizing: 'border-box',
};

const card: CSSProperties = {
  background: '#FFF',
  border: `1px solid ${T.border || '#E6E0D6'}`,
  borderRadius: 22,
  boxShadow: '0 24px 60px rgba(11,30,54,0.10)',
};

const primaryBtn: CSSProperties = {
  display: 'inline-block',
  textAlign: 'center',
  textDecoration: 'none',
  background: `linear-gradient(90deg, ${T.amber}, ${T.amberDeep})`,
  color: T.navyDeep,
  border: 'none',
  borderRadius: 12,
  padding: '12px 16px',
  fontWeight: 800,
  fontSize: 14,
  cursor: 'pointer',
  width: '100%',
  boxShadow: '0 8px 20px rgba(217,119,6,0.18)',
  boxSizing: 'border-box',
};
