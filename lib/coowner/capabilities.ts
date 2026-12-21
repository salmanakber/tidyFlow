import { ALL_CAPABILITIES, HIGH_RISK_CAPABILITIES, type CapabilityKey } from './roles';
import type { PermissionMode } from './types';

export type CapabilityGroup =
  | 'View company data'
  | 'Jobs and schedule'
  | 'Staff'
  | 'Customers'
  | 'Money'
  | 'Records'
  | 'Supplies'
  | 'Properties'
  | 'Background work'
  | 'Teamwork';

export type CapabilityMeta = {
  key: CapabilityKey;
  group: CapabilityGroup;
  label: string;
  explanation: string;
  highRisk: boolean;
};

export const CAPABILITY_CATALOG: CapabilityMeta[] = [
  { key: 'jobs.read', group: 'View company data', label: 'View jobs and the schedule', explanation: 'Read today’s jobs, statuses and open work.', highRisk: false },
  { key: 'cleaners.read', group: 'View company data', label: 'View staff status', explanation: 'Who is on shift, late, or free.', highRisk: false },
  { key: 'clients.read', group: 'View company data', label: 'View customer information', explanation: 'Customer names, properties and notes for this company.', highRisk: false },
  { key: 'bookings.read', group: 'View company data', label: 'View live bookings', explanation: 'Incoming booking requests from the public booking page.', highRisk: false },
  { key: 'issues.read', group: 'View company data', label: 'View open issues', explanation: 'Delayed jobs, missing photos, complaints and low supplies.', highRisk: false },
  { key: 'reports.read', group: 'View company data', label: 'View reports and briefings', explanation: 'Revenue summaries, invoices and the cached daily briefing.', highRisk: false },
  { key: 'supplies.read', group: 'View company data', label: 'View supplies and stock', explanation: 'Current quantities, minimums and low-stock items.', highRisk: false },
  { key: 'scheduling.assign', group: 'Jobs and schedule', label: 'Assign and reassign jobs', explanation: 'Put a cleaner on a job or move work to someone else.', highRisk: false },
  { key: 'jobs.write', group: 'Jobs and schedule', label: 'Update and reschedule jobs', explanation: 'Change a job title, notes, schedule or status.', highRisk: false },
  { key: 'tasks.write', group: 'Jobs and schedule', label: 'Create and update tasks', explanation: 'Draft jobs, checklists and follow-up tasks.', highRisk: false },
  { key: 'issues.write', group: 'Jobs and schedule', label: 'Update issues', explanation: 'Move an issue forward or mark it resolved.', highRisk: false },
  { key: 'messaging.cleaners', group: 'Staff', label: 'Message cleaners and staff', explanation: 'Reminders, questions and follow-ups to the crew.', highRisk: false },
  { key: 'clients.write', group: 'Customers', label: 'Update customer records', explanation: 'Change customer contact details and notes.', highRisk: false },
  { key: 'bookings.write', group: 'Customers', label: 'Manage live bookings', explanation: 'Approve, reject or cancel a booking request.', highRisk: false },
  { key: 'messaging.clients', group: 'Customers', label: 'Create and send customer messages', explanation: 'Updates and apologies to customers. Ask first unless you allow auto.', highRisk: false },
  { key: 'invoicing.draft', group: 'Money', label: 'Create invoices', explanation: 'Prepare invoices for your review.', highRisk: false },
  { key: 'invoicing.send', group: 'Money', label: 'Send invoices and manage refunds', explanation: 'Money leaves the business. Always needs your approval.', highRisk: true },
  { key: 'payroll.write', group: 'Money', label: 'Payroll and financial operations', explanation: 'Always your decision.', highRisk: true },
  { key: 'pricing.write', group: 'Money', label: 'Pricing changes', explanation: 'Always your decision.', highRisk: true },
  { key: 'records.delete', group: 'Records', label: 'Delete records', explanation: 'Cannot be undone. Always needs your approval.', highRisk: true },
  { key: 'supplies.write', group: 'Supplies', label: 'Update supply quantities', explanation: 'Change stock levels, minimums and supply names.', highRisk: false },
  { key: 'properties.write', group: 'Properties', label: 'Update properties', explanation: 'Change a property address, postcode, notes or site contact.', highRisk: false },
  { key: 'background.execute', group: 'Background work', label: 'Work in the background', explanation: 'Let this agent act on scheduled work while you are away. Off means it can still watch and report.', highRisk: false },
  { key: 'agents.request', group: 'Teamwork', label: 'Ask another agent for information', explanation: 'Request facts from another department. The other agent still uses its own permissions.', highRisk: false },
  { key: 'agents.delegate', group: 'Teamwork', label: 'Delegate work to another agent', explanation: 'Hand a task to another department. The receiving agent cannot gain extra permission.', highRisk: false },
  { key: 'integrations.access', group: 'Teamwork', label: 'Use connected integrations', explanation: 'Read or act through connected services. Off by default.', highRisk: false },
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
