/** Shared display helpers for public pricing / subscribe pages. */

export type PublicPlanPayload = {
  tier: string;
  label: string;
  monthlyPrice: number;
  currency?: string;
  trialDays?: number;
  limits?: {
    cleaners?: number;
    properties?: number;
    managers?: number;
    aiRequestsPerMonth?: number;
    invoicesPerMonth?: number;
    photoVerificationsPerMonth?: number;
    pdfGenerationsPerMonth?: number;
    maxAiAgents?: number;
    aiWorkforceCredits?: number;
    aiWorkforceLiveMinutes?: number;
  };
  scope?: {
    maxCleaners?: number;
    maxProperties?: number;
    maxManagers?: number;
    aiRequestsPerMonth?: number;
    maxInvoicesPerMonth?: number;
    maxPhotoVerificationsPerMonth?: number;
    maxPdfGenerationsPerMonth?: number;
    maxAiAgents?: number;
    aiWorkforceCredits?: number;
    aiWorkforceLiveMinutes?: number;
  };
  features?: {
    aiPhotoAnalysis?: boolean;
    aiInsights?: boolean;
    aiAssignment?: boolean;
    aiTaskSuggestions?: boolean;
    aiSupplyForecast?: boolean;
    invoicesEnabled?: boolean;
    aiInvoiceAssist?: boolean;
    googleSheetsEnabled?: boolean;
    quickbooksEnabled?: boolean;
    whatsappEnabled?: boolean;
    twilioSmsEnabled?: boolean;
    aiWorkforceEnabled?: boolean;
  };
};

export type ScopeItem = {
  id: string;
  label: string;
  value?: string;
  included: boolean;
  kind: 'limit' | 'feature';
};

function formatLimit(n: number | undefined | null): string {
  if (n == null || Number.isNaN(Number(n))) return '—';
  const v = Number(n);
  if (v >= 99999) return 'Unlimited';
  if (v >= 999) return 'Unlimited';
  return String(v);
}

function formatCount(n: number | undefined | null): string {
  if (n == null || Number.isNaN(Number(n))) return '—';
  const v = Number(n);
  if (v <= 0) return '—';
  return v.toLocaleString('en-US');
}

function lim(plan: PublicPlanPayload, key: keyof NonNullable<PublicPlanPayload['limits']>, scopeKey?: keyof NonNullable<PublicPlanPayload['scope']>) {
  const fromLimits = plan.limits?.[key];
  if (fromLimits != null) return Number(fromLimits);
  if (scopeKey && plan.scope?.[scopeKey] != null) return Number(plan.scope[scopeKey]);
  return undefined;
}

/** Full plan scope for marketing / subscribe UI. */
export function getPublicPlanScopeItems(plan: PublicPlanPayload): ScopeItem[] {
  const f = plan.features || {};
  const properties = lim(plan, 'properties', 'maxProperties');
  const cleaners = lim(plan, 'cleaners', 'maxCleaners');
  const managers = lim(plan, 'managers', 'maxManagers');
  const aiRequests = lim(plan, 'aiRequestsPerMonth', 'aiRequestsPerMonth');
  const invoices = lim(plan, 'invoicesPerMonth', 'maxInvoicesPerMonth');
  const photos = lim(plan, 'photoVerificationsPerMonth', 'maxPhotoVerificationsPerMonth');
  const pdfs = lim(plan, 'pdfGenerationsPerMonth', 'maxPdfGenerationsPerMonth');
  const maxAiAgents = lim(plan, 'maxAiAgents', 'maxAiAgents');
  const aiWorkforceCredits = lim(plan, 'aiWorkforceCredits', 'aiWorkforceCredits');
  const aiWorkforceLiveMinutes = lim(plan, 'aiWorkforceLiveMinutes', 'aiWorkforceLiveMinutes');

  return [
    { id: 'properties', label: 'Properties', value: formatLimit(properties), included: true, kind: 'limit' },
    { id: 'cleaners', label: 'Cleaners', value: formatLimit(cleaners), included: true, kind: 'limit' },
    { id: 'managers', label: 'Managers', value: formatLimit(managers), included: true, kind: 'limit' },
    {
      id: 'aiAgents',
      label: 'AI Workforce agents',
      value: formatCount(maxAiAgents),
      included: !!f.aiWorkforceEnabled && Number(maxAiAgents || 0) > 0,
      kind: 'limit',
    },
    { id: 'aiRequests', label: 'AI requests / month', value: formatLimit(aiRequests), included: true, kind: 'limit' },
    {
      id: 'aiWorkforceCredits',
      label: 'AI Workforce credits / agent',
      value: formatCount(aiWorkforceCredits),
      included: !!f.aiWorkforceEnabled && Number(aiWorkforceCredits || 0) > 0,
      kind: 'limit',
    },
    {
      id: 'aiWorkforceLiveMinutes',
      label: 'Live call and meeting minutes / month',
      value: formatCount(aiWorkforceLiveMinutes),
      included: !!f.aiWorkforceEnabled && Number(aiWorkforceLiveMinutes || 0) > 0,
      kind: 'limit',
    },
    {
      id: 'invoices',
      label: 'Client invoices / month',
      value: formatLimit(invoices),
      included: !!f.invoicesEnabled,
      kind: 'limit',
    },
    {
      id: 'photos',
      label: 'Photo verifications / month',
      value: formatLimit(photos),
      included: !!f.aiPhotoAnalysis,
      kind: 'limit',
    },
    {
      id: 'pdfs',
      label: 'PDF reports / month',
      value: formatLimit(pdfs),
      included: true,
      kind: 'limit',
    },
    { id: 'aiWorkforce', label: 'AI Workforce agents', included: !!f.aiWorkforceEnabled, kind: 'feature' },
    { id: 'aiPhoto', label: 'AI photo analysis', included: !!f.aiPhotoAnalysis, kind: 'feature' },
    { id: 'aiInsights', label: 'AI insights', included: !!f.aiInsights, kind: 'feature' },
    { id: 'aiAssign', label: 'AI assignment', included: !!f.aiAssignment, kind: 'feature' },
    { id: 'aiTasks', label: 'AI task suggestions', included: !!f.aiTaskSuggestions, kind: 'feature' },
    { id: 'aiSupply', label: 'AI supply forecast', included: !!f.aiSupplyForecast, kind: 'feature' },
    { id: 'invoicesFeat', label: 'Client invoicing', included: !!f.invoicesEnabled, kind: 'feature' },
    { id: 'aiInvoice', label: 'AI invoice assist', included: !!f.aiInvoiceAssist, kind: 'feature' },
    { id: 'sheets', label: 'Google Sheets sync', included: !!f.googleSheetsEnabled, kind: 'feature' },
    { id: 'qb', label: 'QuickBooks integration', included: !!f.quickbooksEnabled, kind: 'feature' },
    { id: 'sms', label: 'SMS messaging', included: !!f.twilioSmsEnabled, kind: 'feature' },
    { id: 'whatsapp', label: 'WhatsApp messaging', included: !!f.whatsappEnabled, kind: 'feature' },
  ];
}

/** Short marketing line per tier for subscribe cards. */
export function getPublicPlanBlurb(tier: string): string {
  const t = String(tier || '').toUpperCase();
  if (t === 'STARTUP') return 'Solo operators & small crews getting organised.';
  if (t === 'STANDARD') return 'Growing teams that need AI insights & accounting sync.';
  if (t === 'PREMIUM') return 'Scale without limits — messaging, AI, and unlimited seats.';
  return 'Everything you need to run cleaning ops.';
}

/** Highlight metrics shown in the compact card grid. */
export function getPublicPlanHighlightLimits(plan: PublicPlanPayload): ScopeItem[] {
  return getPublicPlanScopeItems(plan).filter(
    (s) => s.kind === 'limit' && ['properties', 'cleaners', 'managers', 'aiAgents', 'aiWorkforceCredits', 'aiWorkforceLiveMinutes'].includes(s.id)
  );
}

export const SUBSCRIBE_THEME = {
  navy: '#0B1E36',
  navyDeep: '#061525',
  navyMid: '#132A45',
  amber: '#F59E0B',
  amberDeep: '#D97706',
  amberSoft: '#FEF3C7',
  amberGlow: 'rgba(245, 158, 11, 0.18)',
  canvas: '#F7F4EE',
  surface: '#FFFFFF',
  ink: '#0B1E36',
  inkMid: '#4A5D73',
  inkFaint: '#8A9BB0',
  border: '#E6E0D6',
  rose: '#E11D48',
  emerald: '#059669',
} as const;
