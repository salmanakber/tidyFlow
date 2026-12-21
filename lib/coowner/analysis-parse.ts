import { looksLikePromptInjection } from './untrusted';

export type AnalysisFinding = {
  kind: string;
  severity: 'low' | 'medium' | 'high';
  title: string;
  reason: string;
  entityType?: string;
  entityId?: number;
  role?: string;
  recommendation?: string;
};

const ALLOWED_KINDS = new Set([
  'risk',
  'opportunity',
  'missing_information',
  'unusual_pattern',
  'failed_action',
  'process_improvement',
  'customer_risk',
  'staffing_risk',
  'finance_risk',
]);

const ALLOWED_ROLES = new Set(['dispatcher', 'operations', 'finance', 'customer_care', 'hr', 'insights', 'custom']);

export function extractJsonObject(text: string): unknown {
  const raw = String(text || '').trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const source = fenced ? fenced[1].trim() : raw;
  const start = source.indexOf('{');
  const end = source.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(source.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function parseAnalysisFindings(text: string): AnalysisFinding[] {
  const parsed = extractJsonObject(text);
  if (!parsed || typeof parsed !== 'object') return [];
  const rows = Array.isArray((parsed as { findings?: unknown }).findings)
    ? ((parsed as { findings: unknown[] }).findings)
    : [];
  const findings: AnalysisFinding[] = [];
  for (const row of rows.slice(0, 8)) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const kind = String(item.kind || '');
    const title = String(item.title || '').trim().slice(0, 160);
    const reason = String(item.reason || '').trim().slice(0, 500);
    if (!ALLOWED_KINDS.has(kind) || !title || !reason) continue;
    if (looksLikePromptInjection(`${title} ${reason} ${item.recommendation || ''}`)) continue;
    if (item.tool || item.args || item.execute) continue;
    const severity = item.severity === 'high' || item.severity === 'low' ? item.severity : 'medium';
    const entityId = Number(item.entityId);
    const role = String(item.role || '');
    findings.push({
      kind,
      severity,
      title,
      reason,
      entityType: item.entityType ? String(item.entityType).slice(0, 40) : undefined,
      entityId: Number.isInteger(entityId) && entityId > 0 ? entityId : undefined,
      role: ALLOWED_ROLES.has(role) ? role : undefined,
      recommendation: item.recommendation ? String(item.recommendation).slice(0, 280) : undefined,
    });
  }
  return findings;
}

export function analysisDedupeKey(finding: AnalysisFinding, dateKey: string): string {
  const entity = finding.entityType && finding.entityId ? `${finding.entityType}:${finding.entityId}` : finding.title.toLowerCase().replace(/\s+/g, '-').slice(0, 40);
  return `analysis:${finding.kind}:${entity}:${dateKey}`;
}
