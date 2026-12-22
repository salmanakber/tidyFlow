export type NeedsYouApproval = {
  id: number;
  createdAt?: string | Date | null;
  action?: { riskTier?: string | null } | null;
};

export type NeedsYouAttention = {
  id: number;
  severity?: string | null;
  createdAt?: string | Date | null;
};

export type NeedsYouItem =
  | { kind: 'approval'; id: number; score: number; row: NeedsYouApproval }
  | { kind: 'attention'; id: number; score: number; row: NeedsYouAttention };

function timeScore(value?: string | Date | null): number {
  const time = value ? new Date(value).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}

export function needsYouScore(item: NeedsYouItem): number {
  if (item.kind === 'approval') {
    const risk = String(item.row.action?.riskTier || 'medium').toLowerCase();
    const riskScore = risk === 'high' ? 40 : risk === 'low' ? 10 : 25;
    return 100 + riskScore;
  }
  const severity = String(item.row.severity || 'medium').toLowerCase();
  return severity === 'high' ? 80 : severity === 'low' ? 20 : 50;
}

export function rankNeedsYou(approvals: NeedsYouApproval[], attention: NeedsYouAttention[]): NeedsYouItem[] {
  const items: NeedsYouItem[] = [
    ...approvals.map((row) => ({ kind: 'approval' as const, id: row.id, score: 0, row })),
    ...attention.map((row) => ({ kind: 'attention' as const, id: row.id, score: 0, row })),
  ].map((item) => ({ ...item, score: needsYouScore(item) }));
  return items.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aTime = a.kind === 'approval' ? timeScore(a.row.createdAt) : timeScore(a.row.createdAt);
    const bTime = b.kind === 'approval' ? timeScore(b.row.createdAt) : timeScore(b.row.createdAt);
    return bTime - aTime;
  });
}

export function latestNeedsYou(approvals: NeedsYouApproval[], attention: NeedsYouAttention[], limit = 3) {
  const ranked = rankNeedsYou(approvals, attention);
  return {
    count: ranked.length,
    items: ranked.slice(0, Math.max(0, limit)),
  };
}

export function pageParams(search: URLSearchParams, fallbackSize = 10) {
  const page = Math.max(1, Number(search.get('page') || 1) || 1);
  const pageSize = Math.min(40, Math.max(1, Number(search.get('pageSize') || search.get('limit') || fallbackSize) || fallbackSize));
  return { page, pageSize, skip: (page - 1) * pageSize, wantsPage: search.has('page') || search.has('pageSize') || search.has('limit') };
}
