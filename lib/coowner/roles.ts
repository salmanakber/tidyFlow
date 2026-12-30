import { planAllowsAiWorkforce } from './flags';
import type { CoownerPreset, CoownerRole, PermissionMode } from './types';

export { planAllowsAiWorkforce };

export type CapabilityKey =
  | 'jobs.read'
  | 'cleaners.read'
  | 'clients.read'
  | 'bookings.read'
  | 'reports.read'
  | 'issues.read'
  | 'scheduling.assign'
  | 'tasks.write'
  | 'messaging.cleaners'
  | 'messaging.clients'
  | 'invoicing.draft'
  | 'invoicing.send'
  | 'payroll.write'
  | 'records.delete'
  | 'pricing.write'
  | 'supplies.read'
  | 'supplies.write'
  | 'jobs.write'
  | 'clients.write'
  | 'bookings.write'
  | 'issues.write'
  | 'properties.write'
  | 'background.execute'
  | 'agents.delegate'
  | 'agents.request'
  | 'integrations.access';

export type RoleTemplate = {
  role: CoownerRole;
  label: string;
  purpose: string;
  allowedTools: string[];
  defaultCapabilities: Record<CapabilityKey, PermissionMode>;
  starterChips: string[];
};

const JOB_READ = ['get_todays_overview', 'list_jobs', 'get_job_details', 'list_cleaners_and_status'];
const WORKSPACE_READ = [
  ...JOB_READ,
  'list_clients',
  'get_client_details',
  'list_booking_requests',
  'get_booking_details',
  'list_properties',
  'search_workspace',
  'list_open_issues',
  'get_revenue_summary',
  'get_business_summary',
  'get_workspace_snapshot',
];
const OPS_WRITE = [
  'assign_cleaner',
  'recommend_cleaners',
  'create_task',
  'send_message_to_cleaner',
  'list_supplies',
  'update_supply',
  'update_job',
  'update_issue',
];
const DATA_WRITE = ['update_client', 'update_booking', 'update_job', 'update_issue', 'update_property', 'list_supplies', 'update_supply'];
const HIGH_RISK_TOOLS = [
  'draft_invoice',
  'send_invoice',
  'issue_refund',
  'change_payroll',
  'delete_record',
  'change_pricing',
];

export const ALL_CAPABILITIES: CapabilityKey[] = [
  'jobs.read',
  'cleaners.read',
  'clients.read',
  'bookings.read',
  'reports.read',
  'issues.read',
  'scheduling.assign',
  'tasks.write',
  'messaging.cleaners',
  'messaging.clients',
  'invoicing.draft',
  'invoicing.send',
  'payroll.write',
  'records.delete',
  'pricing.write',
  'supplies.read',
  'supplies.write',
  'jobs.write',
  'clients.write',
  'bookings.write',
  'issues.write',
  'properties.write',
  'background.execute',
  'agents.delegate',
  'agents.request',
  'integrations.access',
];

function modes(
  fill: PermissionMode,
  overrides: Partial<Record<CapabilityKey, PermissionMode>> = {}
): Record<CapabilityKey, PermissionMode> {
  const next = {} as Record<CapabilityKey, PermissionMode>;
  for (const key of ALL_CAPABILITIES) next[key] = fill;
  return { ...next, ...overrides };
}

export const ROLE_TEMPLATES: Record<CoownerRole, RoleTemplate> = {
  dispatcher: {
    role: 'dispatcher',
    label: 'Job manager',
    purpose: 'Starts on jobs and assignment. The owner can assign any other company control.',
    allowedTools: [
      ...JOB_READ,
      'list_properties',
      'search_workspace',
      'list_open_issues',
      'get_business_summary',
      'assign_cleaner',
      'recommend_cleaners',
    ],
    defaultCapabilities: modes('off', {
      'jobs.read': 'auto',
      'cleaners.read': 'auto',
      'issues.read': 'auto',
      'reports.read': 'auto',
      'scheduling.assign': 'auto',
      'jobs.write': 'ask',
      'background.execute': 'auto',
      'agents.request': 'auto',
      'agents.delegate': 'ask',
    }),
    starterChips: ["Fill tomorrow's open jobs", 'Who is free for the next job?', 'Which jobs are unassigned?'],
  },
  operations: {
    role: 'operations',
    label: 'Operations',
    purpose: 'Runs the day: jobs, cleaners, issues, supplies, customers and live bookings.',
    allowedTools: [...WORKSPACE_READ, ...OPS_WRITE, 'list_supplies', 'update_supply', 'update_job', 'update_issue', 'update_property'],
    defaultCapabilities: modes('off', {
      'jobs.read': 'auto',
      'cleaners.read': 'auto',
      'clients.read': 'auto',
      'bookings.read': 'auto',
      'reports.read': 'auto',
      'issues.read': 'auto',
      'scheduling.assign': 'ask',
      'tasks.write': 'ask',
      'messaging.cleaners': 'ask',
      'supplies.read': 'auto',
      'supplies.write': 'ask',
      'jobs.write': 'ask',
      'issues.write': 'ask',
      'properties.write': 'ask',
      'background.execute': 'auto',
      'agents.request': 'auto',
      'agents.delegate': 'ask',
    }),
    starterChips: [
      'What happened today?',
      'Who is running late?',
      'Any new live bookings?',
      'Update the low supplies',
    ],
  },
  insights: {
    role: 'insights',
    label: 'Company insight',
    purpose: 'Read-only analyst for jobs, customers, bookings, revenue and issues.',
    allowedTools: [...WORKSPACE_READ],
    defaultCapabilities: modes('off', {
      'jobs.read': 'auto',
      'cleaners.read': 'auto',
      'clients.read': 'auto',
      'bookings.read': 'auto',
      'reports.read': 'auto',
      'issues.read': 'auto',
      'supplies.read': 'auto',
      'background.execute': 'auto',
      'agents.request': 'auto',
    }),
    starterChips: ['How is the business doing?', 'Which customers need attention?', 'What bookings came in?'],
  },
  finance: {
    role: 'finance',
    label: 'Finance & billing',
    purpose: 'Watches invoices, revenue and customers who are ready to bill.',
    allowedTools: [
      'get_todays_overview',
      'list_jobs',
      'get_job_details',
      'list_clients',
      'get_client_details',
      'list_booking_requests',
      'get_revenue_summary',
      'list_open_issues',
      'get_business_summary',
      'get_workspace_snapshot',
      'search_workspace',
      'create_invoice',
      'send_client_invoice',
      ...HIGH_RISK_TOOLS.filter((t) => t !== 'delete_record'),
    ],
    defaultCapabilities: modes('off', {
      'jobs.read': 'auto',
      'clients.read': 'auto',
      'bookings.read': 'auto',
      'reports.read': 'auto',
      'issues.read': 'auto',
      'invoicing.draft': 'ask',
      'invoicing.send': 'ask',
      'payroll.write': 'ask',
      'pricing.write': 'ask',
      'background.execute': 'auto',
      'agents.request': 'auto',
      'agents.delegate': 'ask',
    }),
    starterChips: ['Which jobs are ready to bill?', 'What is overdue?'],
  },
  customer_care: {
    role: 'customer_care',
    label: 'Customer care',
    purpose: 'Knows customers, live bookings, complaints and missing photos.',
    allowedTools: [
      'get_todays_overview',
      'list_jobs',
      'get_job_details',
      'list_clients',
      'get_client_details',
      'list_booking_requests',
      'get_booking_details',
      'list_properties',
      'search_workspace',
      'list_open_issues',
      'get_business_summary',
      'send_message_to_cleaner',
    ],
    defaultCapabilities: modes('off', {
      'jobs.read': 'auto',
      'clients.read': 'auto',
      'bookings.read': 'auto',
      'issues.read': 'auto',
      'messaging.cleaners': 'ask',
      'messaging.clients': 'ask',
      'clients.write': 'ask',
      'bookings.write': 'ask',
      'issues.write': 'ask',
      'background.execute': 'auto',
      'agents.request': 'auto',
      'agents.delegate': 'ask',
    }),
    starterChips: ['Any client complaints?', 'Any pending bookings?', 'Which jobs are missing photos?'],
  },
  hr: {
    role: 'hr',
    label: 'Hiring & HR',
    purpose: 'Watches the crew: who is on shift, late, or free.',
    allowedTools: [
      'list_cleaners_and_status',
      'list_jobs',
      'get_todays_overview',
      'get_business_summary',
      'search_workspace',
      'send_message_to_cleaner',
    ],
    defaultCapabilities: modes('off', {
      'cleaners.read': 'auto',
      'jobs.read': 'auto',
      'messaging.cleaners': 'ask',
      'background.execute': 'auto',
      'agents.request': 'auto',
      'agents.delegate': 'ask',
    }),
    starterChips: ['Who is on shift today?', 'Who is running late?'],
  },
  custom: {
    role: 'custom',
    label: 'Custom',
    purpose: 'You choose what this agent can see and do.',
    allowedTools: [...WORKSPACE_READ, ...OPS_WRITE, ...DATA_WRITE, ...HIGH_RISK_TOOLS, 'create_invoice', 'send_client_invoice'],
    defaultCapabilities: modes('ask', {
      'jobs.read': 'auto',
      'cleaners.read': 'auto',
      'clients.read': 'auto',
      'bookings.read': 'auto',
      'reports.read': 'auto',
      'issues.read': 'auto',
      'supplies.read': 'auto',
      'background.execute': 'ask',
      'agents.request': 'auto',
      'agents.delegate': 'ask',
    }),
    starterChips: ['What can you do for me?'],
  },
};

export function hasAssignedRole(role: string): boolean {
  return Boolean(role) && role in ROLE_TEMPLATES;
}

export function getRoleTemplate(role: string): RoleTemplate {
  if (role in ROLE_TEMPLATES) return ROLE_TEMPLATES[role as CoownerRole];
  return ROLE_TEMPLATES.custom;
}

export function toolAllowedForRole(role: string, toolName: string): boolean {
  if (!hasAssignedRole(role)) return false;
  return ROLE_TEMPLATES[role as CoownerRole].allowedTools.includes(toolName);
}

export function capabilitiesForPreset(
  role: string,
  preset: CoownerPreset | string
): Record<CapabilityKey, PermissionMode> {
  const template = getRoleTemplate(role);
  const base = { ...template.defaultCapabilities };

  if (preset === 'cautious') {
    for (const key of ALL_CAPABILITIES) {
      if (base[key] !== 'off') base[key] = key.endsWith('.read') ? 'auto' : 'ask';
    }
  } else if (preset === 'balanced') {
    if (base['scheduling.assign'] !== 'off') base['scheduling.assign'] = 'auto';
    if (base['tasks.write'] !== 'off') base['tasks.write'] = 'auto';
    if (base['supplies.write'] !== 'off') base['supplies.write'] = 'auto';
    if (base['jobs.write'] !== 'off') base['jobs.write'] = 'auto';
    if (base['issues.write'] !== 'off') base['issues.write'] = 'auto';
    if (base['properties.write'] !== 'off') base['properties.write'] = 'auto';
    if (base['messaging.cleaners'] !== 'off') base['messaging.cleaners'] = 'auto';
    if (base['messaging.clients'] !== 'off') base['messaging.clients'] = 'ask';
    if (base['invoicing.draft'] !== 'off') base['invoicing.draft'] = 'ask';
  } else if (preset === 'trusted') {
    if (base['scheduling.assign'] !== 'off') base['scheduling.assign'] = 'auto';
    if (base['tasks.write'] !== 'off') base['tasks.write'] = 'auto';
    if (base['supplies.write'] !== 'off') base['supplies.write'] = 'auto';
    if (base['jobs.write'] !== 'off') base['jobs.write'] = 'auto';
    if (base['clients.write'] !== 'off') base['clients.write'] = 'auto';
    if (base['bookings.write'] !== 'off') base['bookings.write'] = 'auto';
    if (base['issues.write'] !== 'off') base['issues.write'] = 'auto';
    if (base['properties.write'] !== 'off') base['properties.write'] = 'auto';
    if (base['messaging.cleaners'] !== 'off') base['messaging.cleaners'] = 'auto';
    if (base['messaging.clients'] !== 'off') base['messaging.clients'] = 'auto';
    if (base['invoicing.draft'] !== 'off') base['invoicing.draft'] = 'auto';
  }

  base['invoicing.send'] = base['invoicing.send'] === 'off' ? 'off' : 'ask';
  base['payroll.write'] = base['payroll.write'] === 'off' ? 'off' : 'ask';
  base['records.delete'] = base['records.delete'] === 'off' ? 'off' : 'ask';
  base['pricing.write'] = base['pricing.write'] === 'off' ? 'off' : 'ask';
  return base;
}

export function maxAgentsForPlan(tier: string | null | undefined): number {
  const plan = String(tier || '').toUpperCase();
  if (plan === 'PREMIUM') return 5;
  if (plan === 'STANDARD') return 3;
  return 0;
}

export function creditsForPlan(tier: string | null | undefined): number {
  const plan = String(tier || '').toUpperCase();
  if (plan === 'PREMIUM') return 25000;
  if (plan === 'STANDARD') return 10000;
  return 0;
}

export const HIGH_RISK_CAPABILITIES: CapabilityKey[] = [
  'invoicing.send',
  'payroll.write',
  'records.delete',
  'pricing.write',
];
