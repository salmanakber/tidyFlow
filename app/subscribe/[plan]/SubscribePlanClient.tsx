'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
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
import AuthSplitShell, {
  AuthLink,
  authAlertError,
  authFieldLabel,
  authInputClass,
  authPrimaryBtn,
} from '@/components/auth/AuthSplitShell';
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
  const limits = scope.filter(
    (s) => s.kind === 'limit' && s.included && ['properties', 'cleaners', 'aiAgents', 'aiWorkforceCredits', 'aiWorkforceLiveMinutes'].includes(s.id)
  );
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
      <AuthSplitShell
        kicker="TIDYFLOW PLANS"
        title="Plan not found"
        subtitle="Use /subscribe/startup, /subscribe/standard, or /subscribe/premium."
        formTitle="Choose a plan"
        formSubtitle="Pick Startup to start a free trial in one step."
        topLeft={<AuthLink href="/subscribe">← All plans</AuthLink>}
      >
        <Link href="/subscribe" style={{ ...authPrimaryBtn, textDecoration: 'none', textAlign: 'center' }}>
          View all plans
        </Link>
      </AuthSplitShell>
    );
  }

  const trialDays = plan?.trialDays ?? 0;
  const hasTrial = trialDays > 0;
  const planLabel = plan?.label || slug;

  return (
    <AuthSplitShell
      kicker={`${String(planLabel).toUpperCase()} PLAN`}
      title={loadingPlan ? 'Loading plan…' : `Start free with ${planLabel}`}
      subtitle={
        plan
          ? hasTrial
            ? `${trialDays}-day free trial · no card required to start. Same login for web and mobile.`
            : `$${Number(plan.monthlyPrice || 0).toFixed(0)}/month. Same login for web and mobile.`
          : 'Preparing your plan…'
      }
      highlights={limits.map((item) => ({ label: item.label, value: item.value }))}
      panelExtra={
        plan ? (
          <div className="auth-split__desktop-only" style={{ display: 'grid', gap: 12, marginTop: 4 }}>
            <p style={{ margin: 0, fontSize: 34, fontWeight: 800, letterSpacing: -1 }}>
              ${Number(plan.monthlyPrice || 0).toFixed(0)}
              <span style={{ fontSize: 14, fontWeight: 600, opacity: 0.65 }}> / month</span>
            </p>
            {hasTrial ? (
              <span
                style={{
                  width: 'fit-content',
                  fontSize: 11,
                  fontWeight: 800,
                  color: T.amber,
                  background: 'rgba(245,158,11,0.18)',
                  borderRadius: 999,
                  padding: '5px 11px',
                }}
              >
                {trialDays}-day free trial · no card to start
              </span>
            ) : null}
            {featureLabels.length ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                {featureLabels.map((label) => (
                  <span
                    key={label}
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '5px 9px',
                      borderRadius: 999,
                      background: 'rgba(255,255,255,0.12)',
                      border: '1px solid rgba(255,255,255,0.18)',
                      color: 'rgba(255,255,255,0.92)',
                    }}
                  >
                    {label}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null
      }
      topLeft={<AuthLink href="/subscribe">← All plans</AuthLink>}
      topRight={
        <span>
          Already have an account? <AuthLink href="/login">Sign in</AuthLink>
        </span>
      }
      formTitle={loggedIn ? 'Upgrade your plan' : 'Create your account'}
      formSubtitle={
        loggedIn
          ? `Signed in as ${signedInEmail || 'your account'}. Continue to Stripe — no new account.`
          : 'Same email for web and the mobile app.'
      }
    >
      {canceled ? (
        <div
          style={{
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

      {plan ? (
        <div
          className="auth-split__mobile-only"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '10px 12px',
            borderRadius: 12,
            background: `linear-gradient(135deg, ${T.navyDeep}, ${T.navyMid})`,
            color: '#fff',
          }}
        >
          <div>
            <p style={{ margin: 0, fontSize: 11, fontWeight: 800, color: T.amber, letterSpacing: 0.8 }}>
              {plan.label.toUpperCase()}
            </p>
            <p style={{ margin: '2px 0 0', fontSize: 22, fontWeight: 800 }}>
              ${Number(plan.monthlyPrice || 0).toFixed(0)}
              <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.7 }}> /mo</span>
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
      ) : null}

      {loggedIn === null ? (
        <p style={{ margin: 0, color: T.inkMid, fontSize: 14 }}>Checking your account…</p>
      ) : loggedIn ? (
        <div style={{ display: 'grid', gap: 12 }}>
          {hasTrial && (
            <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, color: T.navy }}>
              <input
                type="checkbox"
                checked={useTrial}
                onChange={(e) => setUseTrial(e.target.checked)}
                style={{ marginTop: 2, accentColor: T.amberDeep }}
              />
              <span>Include a {trialDays}-day free trial</span>
            </label>
          )}
          {error ? <p style={{ ...authAlertError, margin: 0 }}>{error}</p> : null}
          <button
            type="button"
            disabled={submitting || !plan}
            onClick={() => void continueLoggedInCheckout(useTrial)}
            style={{ ...authPrimaryBtn, opacity: submitting || !plan ? 0.7 : 1 }}
          >
            {submitting ? 'Opening Stripe…' : 'Continue to Stripe'}
          </button>
          <Link
            href="/account/billing"
            style={{ textAlign: 'center', color: T.navy, fontWeight: 800, fontSize: 13, textDecoration: 'none' }}
          >
            ← Back to dashboard
          </Link>
        </div>
      ) : (
        <>
          <GoogleSignInButton
            portal="customer"
            plan={slug || undefined}
            useTrial={useTrial}
            companyName={form.companyName}
            next="/account/billing"
            label="Continue with Google"
          />

          <div className="auth-split__divider">
            <span />
            or email
            <span />
          </div>

          <form onSubmit={onSubmit} style={{ display: 'grid', gap: 10 }}>
            <div className="auth-split__split">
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
            <div className="auth-split__split">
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
                hint={form.confirmPassword ? (passwordsMatch ? 'Match' : 'No match') : undefined}
                hintTone={form.confirmPassword ? (passwordsMatch ? 'ok' : 'error') : undefined}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: T.inkMid }}>Password strength</span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    color: passwordCheck.valid ? '#15803D' : T.amberDeep,
                  }}
                >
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
                  border: '1px solid rgba(217,119,6,0.2)',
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
                ...authPrimaryBtn,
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
        </>
      )}
    </AuthSplitShell>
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
      <span style={authFieldLabel}>{label}</span>
      <input
        type={type}
        required={required}
        value={value}
        autoComplete={autoComplete}
        className={authInputClass}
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
