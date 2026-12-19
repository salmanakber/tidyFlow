import { ALL_CAPABILITIES, HIGH_RISK_CAPABILITIES, type CapabilityKey } from './roles';
import type { PermissionMode } from './types';

export type CapabilityGroup =
  | 'Scheduling'
  | 'Cleaners'
  | 'Tasks'
  | 'Clients & bookings'
  | 'Invoicing'
  | 'Reports'
  | 'Supplies'
  | 'Properties'
  | 'Company data';

export type CapabilityMeta = {
  key: CapabilityKey;
  group: CapabilityGroup;
  label: string;
  explanation: string;
  highRisk: boolean;
};

export const CAPABILITY_CATALOG: CapabilityMeta[] = [
  { key: 'jobs.read', group: 'Scheduling', label: 'See jobs and the day’s schedule', explanation: 'Read today’s jobs, statuses and open work.', highRisk: false },
  { key: 'scheduling.assign', group: 'Scheduling', label: 'Assign and reassign cleaners', explanation: 'Put a cleaner on a job or move a late job.', highRisk: false },
  { key: 'cleaners.read', group: 'Cleaners', label: 'See cleaner status', explanation: 'Who is on shift, late, or free.', highRisk: false },
  { key: 'messaging.cleaners', group: 'Cleaners', label: 'Message cleaners', explanation: 'Reminders, questions and follow-ups to staff.', highRisk: false },
  { key: 'tasks.write', group: 'Tasks', label: 'Create and update tasks', explanation: 'Draft jobs, checklists and follow-up tasks.', highRisk: false },
  { key: 'issues.read', group: 'Tasks', label: 'See open issues', explanation: 'Delayed jobs, missing photos, complaints and low supplies.', highRisk: false },
  { key: 'clients.read', group: 'Clients & bookings', label: 'See customers', explanation: 'Customer names, properties and notes for this company.', highRisk: false },
  { key: 'bookings.read', group: 'Clients & bookings', label: 'See live bookings', explanation: 'Incoming booking requests from the public booking page.', highRisk: false },
  { key: 'messaging.clients', group: 'Clients & bookings', label: 'Message clients', explanation: 'Updates and apologies to customers.', highRisk: false },
  { key: 'invoicing.draft', group: 'Invoicing', label: 'Draft invoices', explanation: 'Prepare invoices for your review.', highRisk: false },
  { key: 'invoicing.send', group: 'Invoicing', label: 'Send invoices and refunds', explanation: 'Money leaves the business. Always needs your approval.', highRisk: true },
  { key: 'payroll.write', group: 'Invoicing', label: 'Payroll changes', explanation: 'Always your decision.', highRisk: true },
  { key: 'pricing.write', group: 'Invoicing', label: 'Pricing changes', explanation: 'Always your decision.', highRisk: true },
  { key: 'records.delete', group: 'Tasks', label: 'Delete records', explanation: 'Cannot be undone. Always needs your approval.', highRisk: true },
  { key: 'reports.read', group: 'Reports', label: 'Read reports and briefings', explanation: 'Revenue summaries and the cached daily briefing.', highRisk: false },
  { key: 'supplies.read', group: 'Supplies', label: 'See supplies and stock', explanation: 'Current quantities, minimums and low-stock items.', highRisk: false },
  { key: 'supplies.write', group: 'Supplies', label: 'Update supply quantities', explanation: 'Change stock levels, minimums and supply names.', highRisk: false },
  { key: 'jobs.write', group: 'Company data', label: 'Update jobs', explanation: 'Change a job title, notes, schedule or status.', highRisk: false },
  { key: 'clients.write', group: 'Company data', label: 'Update customers', explanation: 'Change customer contact details and notes.', highRisk: false },
  { key: 'bookings.write', group: 'Company data', label: 'Update live bookings', explanation: 'Approve, reject or cancel a booking request.', highRisk: false },
  { key: 'issues.write', group: 'Company data', label: 'Update issues', explanation: 'Move an issue forward or mark it resolved.', highRisk: false },
  { key: 'properties.write', group: 'Properties', label: 'Update properties', explanation: 'Change a property address, postcode, notes or site contact.', highRisk: false },
];

export function isHighRiskCapability(capability: string): boolean {
  return HIGH_RISK_CAPABILITIES.includes(capability as CapabilityKey);
}

export function normalizePermissionMode(capability: string, mode: unknown): PermissionMode {
  const next = String(mode || 'ask');
  if (next !== 'off' && next !== 'ask' && next !== 'auto') return 'ask';
  if (isHighRiskCapability(capability) && next === 'auto') return 'ask';
  if (!ALL_CAPABILITIES.includes(capability as CapabilityKey)) return 'off';
  return next;
}

export function parsePalette(value: unknown): [string, string, string] {
  const fallback: [string, string, string] = ['#0EA880', '#34D399', '#38BDF8'];
  if (!Array.isArray(value) || value.length < 3) return fallback;
  const hex = value.slice(0, 3).map((item) => String(item || ''));
  if (hex.some((item) => !/^#[0-9A-Fa-f]{6}$/.test(item))) return fallback;
  return [hex[0], hex[1], hex[2]];
}

export const ROLE_LABELS: Record<string, string> = {
  dispatcher: 'Job manager',
  operations: 'Operations',
  insights: 'Company insight',
  finance: 'Finance & billing',
  customer_care: 'Customer care',
  hr: 'Hiring & HR',
  custom: 'Custom',
};

export const ROLE_PURPOSES: Record<string, string> = {
  dispatcher: 'Assigns jobs only. Does not touch money or client messages.',
  operations: 'Runs today’s jobs, crew, issues, supplies, customers, properties and live bookings.',
  insights: 'Read-only view of the whole company.',
  finance: 'Invoices, revenue and customers ready to bill.',
  customer_care: 'Customers, live bookings, complaints and follow-ups.',
  hr: 'Crew status, late starts and staffing questions.',
  custom: 'You pick the capabilities.',
};

export const PRESET_COPY: Record<string, { title: string; body: string }> = {
  cautious: { title: 'Cautious', body: 'Suggests everything and waits for your approval.' },
  balanced: { title: 'Balanced', body: 'Handles routine work. Asks for money and client messages.' },
  trusted: { title: 'Trusted', body: 'Runs daily operations itself. Always asks for high-risk actions.' },
  custom: { title: 'Custom', body: 'You set each capability yourself.' },
};

export const PALETTE_CHOICES: [string, string, string][] = [
  ['#0EA880', '#34D399', '#38BDF8'],
  ['#F59E0B', '#FBBF24', '#FDBA74'],
  ['#3B82F6', '#60A5FA', '#93C5FD'],
  ['#A855F7', '#C084FC', '#E9D5FF'],
  ['#EF4444', '#F87171', '#FECACA'],
];
