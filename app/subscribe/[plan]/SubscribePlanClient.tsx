'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { normalizePublicPlanSlug, planSlugToTier } from '@/lib/app-store-links';
import {
  getPublicPlanScopeItems,
  type PublicPlanPayload,
} from '@/lib/public-plan-scope';
import { evaluatePassword } from '@/lib/password-policy';
import GoogleSignInButton from '@/components/GoogleSignInButton';
import { getCustomerUserEmail, storeCustomerSession } from '@/lib/customer-account';
import { isCustomerLoggedIn, startCustomerCheckout } from '@/lib/customer-checkout';
import {
  AuthDivider,
  AuthError,
  AuthLink,
  AuthScreen,
  AUTH,
  authAccentBtn,
  authGhostBtn,
  authInputStyle,
  authLabelStyle,
  authPrimaryBtn,
} from '@/components/auth/AuthScreen';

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
    .slice(0, 4)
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
        throw new Error(json.message || 'Could not start checkout');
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
      <AuthScreen
        brandEyebrow="Plans"
        brandTitle="Plan not found"
        brandBody="Use /subscribe/startup, /subscribe/standard, or /subscribe/premium."
        formTitle="Choose a plan"
        topLeft={<AuthLink href="/subscribe">All plans</AuthLink>}
      >
        <Link href="/subscribe" style={authPrimaryBtn}>
          View all plans
        </Link>
      </AuthScreen>
    );
  }

  const trialDays = plan?.trialDays ?? 0;
  const hasTrial = trialDays > 0;
  const price = Number(plan?.monthlyPrice || 0).toFixed(0);

  return (
    <AuthScreen
      brandEyebrow={loadingPlan ? 'Loading plan' : `${plan?.label || ''} plan`}
      brandTitle={
        loggedIn ? (
          <>Continue with {plan?.label || 'this'} plan</>
        ) : (
          <>
            Start free
            <br />
            with {plan?.label || 'TidyFlow'}
          </>
        )
      }
      brandBody={
        loggedIn
          ? `Signed in${signedInEmail ? ` as ${signedInEmail}` : ''}. Continue checkout for this company — no new account.`
          : 'Create your account and start without a card. Same email works on web and the mobile app.'
      }
      brandFooter={
        plan ? (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <span style={{ fontSize: 40, fontWeight: 900, letterSpacing: '-0.04em', color: AUTH.ink }}>
                ${price}
              </span>
              <span style={{ fontSize: 14, color: AUTH.inkMid, fontWeight: 600 }}>/ month</span>
            </div>
            {hasTrial ? (
              <p
                style={{
                  margin: '12px 0 0',
                  display: 'inline-block',
                  padding: '8px 12px',
                  background: AUTH.accentSoft,
                  color: AUTH.accentInk,
                  fontSize: 12,
                  fontWeight: 800,
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                }}
              >
                {trialDays}-day free trial · no card to start
              </p>
            ) : null}
            <div className="auth-stat-row">
              {limits.map((item) => (
                <div key={item.id} className="auth-stat">
                  <span>{item.label}</span>
                  <strong>{item.value}</strong>
                </div>
              ))}
            </div>
            {featureLabels.length ? (
              <ul className="auth-checklist" style={{ marginTop: 20 }}>
                {featureLabels.map((label) => (
                  <li key={label}>
                    <i>✓</i>
                    {label}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null
      }
      formTitle={loggedIn ? 'Upgrade plan' : 'Create your account'}
      formSubtitle={
        canceled
          ? 'Checkout was canceled. Continue whenever you are ready.'
          : loggedIn
            ? 'No second account — this continues Stripe for your company.'
            : 'Already have an account? Sign in first.'
      }
      topLeft={<AuthLink href="/subscribe">All plans</AuthLink>}
      topRight={
        loggedIn ? (
          <AuthLink href="/account/billing">Billing dashboard</AuthLink>
        ) : (
          <>
            Already have an account? <AuthLink href="/login">Sign in</AuthLink>
          </>
        )
      }
    >
      {loggedIn === null ? (
        <p style={{ margin: 0, color: AUTH.inkMid, fontSize: 14 }}>Checking your account…</p>
      ) : loggedIn ? (
        <>
          <AuthError>{error}</AuthError>
          {hasTrial ? (
            <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14, color: AUTH.ink }}>
              <input
                type="checkbox"
                checked={useTrial}
                onChange={(e) => setUseTrial(e.target.checked)}
                style={{ marginTop: 3, accentColor: AUTH.accent }}
              />
              Include a {trialDays}-day free trial
            </label>
          ) : null}
          <button
            type="button"
            disabled={submitting || !plan}
            onClick={() => void continueLoggedInCheckout(useTrial)}
            style={{ ...authAccentBtn, opacity: submitting || !plan ? 0.7 : 1 }}
          >
            {submitting ? 'Opening Stripe…' : 'Continue to Stripe'}
          </button>
          <Link href="/account/billing" style={{ ...authGhostBtn, width: '100%' }}>
            Back to billing
          </Link>
        </>
      ) : (
        <>
          <AuthError>
            {error ? (
              <>
                {error}{' '}
                <Link href="/login" style={{ color: AUTH.ink, fontWeight: 800 }}>
                  Sign in
                </Link>
              </>
            ) : null}
          </AuthError>

          <GoogleSignInButton
            portal="customer"
            plan={slug || undefined}
            useTrial={useTrial}
            companyName={form.companyName}
            next="/account/billing"
            label="Continue with Google"
          />
          <AuthDivider label="or email" />

          <form onSubmit={onSubmit} style={{ display: 'grid', gap: 12 }}>
            <div className="auth-field-grid">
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
            <div className="auth-field-grid">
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
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ ...authLabelStyle, marginBottom: 0 }}>Password strength</span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    color: passwordCheck.valid ? AUTH.ok : AUTH.accent,
                  }}
                >
                  {passwordCheck.valid ? 'Strong' : form.password ? `${passwordCheck.score}/5` : '—'}
                </span>
              </div>
              <div style={{ height: 4, background: AUTH.line }}>
                <div
                  style={{
                    height: '100%',
                    width: `${(passwordCheck.score / 5) * 100}%`,
                    background: passwordCheck.valid
                      ? AUTH.ok
                      : passwordCheck.score >= 3
                        ? AUTH.accent
                        : AUTH.danger,
                  }}
                />
              </div>
              {form.confirmPassword && !passwordsMatch ? (
                <p style={{ margin: '6px 0 0', fontSize: 12, color: AUTH.danger, fontWeight: 700 }}>
                  Passwords do not match
                </p>
              ) : null}
            </div>

            {hasTrial ? (
              <label
                style={{
                  display: 'flex',
                  gap: 10,
                  alignItems: 'flex-start',
                  padding: '12px 14px',
                  border: `1px solid ${AUTH.line}`,
                  background: AUTH.accentSoft,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={useTrial}
                  onChange={(e) => setUseTrial(e.target.checked)}
                  style={{ marginTop: 2, accentColor: AUTH.accent }}
                />
                <span style={{ fontSize: 13, color: AUTH.ink, lineHeight: 1.4 }}>
                  <strong>{trialDays}-day free trial</strong>
                  <span style={{ color: AUTH.inkMid }}> · no card required</span>
                </span>
              </label>
            ) : null}

            <button
              type="submit"
              disabled={submitting || !plan || !passwordReady}
              style={{
                ...authAccentBtn,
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
                  color: AUTH.inkMid,
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                  padding: 0,
                  textAlign: 'left',
                }}
              >
                Or continue with payment details →
              </button>
            ) : null}
          </form>
        </>
      )}
    </AuthScreen>
  );
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  required,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  autoComplete?: string;
}) {
  return (
    <label style={{ display: 'grid', gap: 0 }}>
      <span style={authLabelStyle}>{label}</span>
      <input
        type={type}
        required={required}
        value={value}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        style={authInputStyle}
      />
    </label>
  );
}
