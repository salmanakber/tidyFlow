'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';

type Status = 'connected' | 'error';

function inferResult(search: string): { provider: string; status: Status; message: string } {
  const params = new URLSearchParams(search);
  const providerParam = (params.get('provider') || '').toLowerCase();
  const statusParam = (params.get('status') || '').toLowerCase();
  const error = params.get('error') || '';

  const flags: Array<[string, string | null]> = [
    ['gusto', params.get('gusto')],
    ['xero', params.get('xero')],
    ['google_calendar', params.get('gcal')],
    ['quickbooks', params.get('connected') === '1' ? 'connected' : params.get('error')],
  ];

  let provider = providerParam;
  let status: Status = statusParam === 'error' || Boolean(error) ? 'error' : 'connected';
  let message = error;

  for (const [name, value] of flags) {
    if (!value) continue;
    if (!provider) provider = name;
    if (value === 'error' || (name === 'quickbooks' && value !== 'connected')) {
      status = 'error';
      if (value !== 'error' && value !== 'connected') message = value;
    } else if (value === 'connected') {
      status = 'connected';
    }
  }

  if (!provider) provider = 'integration';
  return { provider, status, message };
}

function labelFor(provider: string) {
  switch (provider) {
    case 'gusto':
      return 'Gusto';
    case 'xero':
      return 'Xero';
    case 'google_calendar':
      return 'Google Calendar';
    case 'quickbooks':
      return 'QuickBooks';
    default:
      return 'this integration';
  }
}

export default function IntegrationAppReturnPage() {
  const [ready, setReady] = useState(false);
  const [result, setResult] = useState({ provider: 'integration', status: 'connected' as Status, message: '' });

  const deepLink = useMemo(() => {
    const q = new URLSearchParams({
      provider: result.provider,
      status: result.status,
    });
    if (result.message) q.set('error', result.message);
    return `tidyflow://integrations?${q.toString()}`;
  }, [result]);

  useEffect(() => {
    const next = inferResult(window.location.search);
    setResult(next);
    setReady(true);
    const q = new URLSearchParams({
      provider: next.provider,
      status: next.status,
    });
    if (next.message) q.set('error', next.message);
    const href = `tidyflow://integrations?${q.toString()}`;
    const timer = window.setTimeout(() => {
      window.location.href = href;
    }, 350);
    return () => window.clearTimeout(timer);
  }, []);

  const ok = result.status === 'connected';
  const name = labelFor(result.provider);

  return (
    <main style={page}>
      <div style={card}>
        <div style={{ ...hero, background: ok ? 'linear-gradient(145deg, #10203F, #263A61)' : 'linear-gradient(145deg, #3F1D1D, #7F1D1D)' }}>
          <div style={{ ...badge, borderColor: ok ? 'rgba(253,184,19,0.4)' : 'rgba(254,202,202,0.4)', color: ok ? '#FDB813' : '#FECACA' }}>
            {ok ? '✓' : '!'}
          </div>
          <h1 style={title}>{ok ? `${name} connected` : `Could not connect ${name}`}</h1>
          <p style={sub}>
            {ok
              ? 'Returning you to the TidyFlow app so you can keep working.'
              : result.message || 'The connection did not finish. Open TidyFlow and try again.'}
          </p>
        </div>
        <div style={{ padding: 22 }}>
          <a href={deepLink} style={primaryBtn}>
            {ready ? 'Open TidyFlow' : 'Opening TidyFlow…'}
          </a>
          <p style={hint}>If the app does not open, tap the button above.</p>
        </div>
      </div>
    </main>
  );
}

const page: CSSProperties = {
  minHeight: '100vh',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  background: 'radial-gradient(900px 380px at 50% -10%, rgba(253,184,19,0.22), transparent 55%), linear-gradient(180deg, #10203F, #263A61 55%, #F6F8FB)',
  fontFamily: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif',
};

const card: CSSProperties = {
  maxWidth: 420,
  width: '100%',
  background: '#fff',
  borderRadius: 22,
  overflow: 'hidden',
  border: '1px solid #E6ECF4',
  boxShadow: '0 24px 50px rgba(6,21,37,0.28)',
};

const hero: CSSProperties = {
  padding: '30px 24px 24px',
  textAlign: 'center',
  color: '#fff',
};

const badge: CSSProperties = {
  width: 64,
  height: 64,
  borderRadius: 999,
  margin: '0 auto 14px',
  background: 'rgba(255,255,255,0.08)',
  border: '1px solid rgba(253,184,19,0.4)',
  display: 'grid',
  placeItems: 'center',
  fontSize: 28,
  fontWeight: 800,
};

const title: CSSProperties = { margin: '0 0 8px', fontSize: 24, letterSpacing: -0.4 };
const sub: CSSProperties = { margin: 0, color: 'rgba(255,255,255,0.74)', fontSize: 14, lineHeight: 1.5 };
const hint: CSSProperties = { margin: '12px 0 0', textAlign: 'center', color: '#64748B', fontSize: 12.5 };
const primaryBtn: CSSProperties = {
  display: 'block',
  textAlign: 'center',
  textDecoration: 'none',
  background: 'linear-gradient(90deg, #FDB813, #E0A000)',
  color: '#1A2947',
  borderRadius: 12,
  padding: '14px 16px',
  fontWeight: 800,
  fontSize: 15,
};
