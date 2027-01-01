/** Client-safe permission constants. Do not import Prisma or other server-only modules here. */

export const PERMISSION_CATEGORIES = {
  USERS: 'users',
  BILLING: 'billing',
  SETTINGS: 'settings',
  COMPANIES: 'companies',
  PROPERTIES: 'properties',
  TASKS: 'tasks',
  REPORTS: 'reports',
  SYSTEM: 'system',
  CONTROL_CENTER: 'control_center',
  SUPPORT_TICKETS: 'support_tickets',
} as const;

export const PERMISSIONS = {
  USERS_VIEW: 'users.view',
  USERS_CREATE: 'users.create',
  USERS_EDIT: 'users.edit',
  USERS_DELETE: 'users.delete',
  USERS_MANAGE_ADMINS: 'users.manage_admins',

  BILLING_VIEW: 'billing.view',
  BILLING_EDIT: 'billing.edit',
  BILLING_MANAGE_SUBSCRIPTIONS: 'billing.manage_subscriptions',

  SETTINGS_VIEW: 'settings.view',
  SETTINGS_EDIT: 'settings.edit',
  SETTINGS_SYSTEM: 'settings.system',

  COMPANIES_VIEW: 'companies.view',
  COMPANIES_CREATE: 'companies.create',
  COMPANIES_EDIT: 'companies.edit',
  COMPANIES_DELETE: 'companies.delete',

  PROPERTIES_VIEW: 'properties.view',
  PROPERTIES_CREATE: 'properties.create',
  PROPERTIES_EDIT: 'properties.edit',
  PROPERTIES_DELETE: 'properties.delete',

  TASKS_VIEW: 'tasks.view',
  TASKS_CREATE: 'tasks.create',
  TASKS_EDIT: 'tasks.edit',
  TASKS_DELETE: 'tasks.delete',

  REPORTS_VIEW: 'reports.view',
  REPORTS_EXPORT: 'reports.export',

  SYSTEM_ADMIN: 'system.admin',
  SYSTEM_DEVELOPER: 'system.developer',

  CONTROL_CENTER_VIEW: 'control_center.view',
  CONTROL_CENTER_EDIT: 'control_center.edit',
  CONTROL_CENTER_DELETE: 'control_center.delete',

  SUPPORT_TICKETS_VIEW: 'support_tickets.view',
  SUPPORT_TICKETS_CREATE: 'support_tickets.create',
  SUPPORT_TICKETS_EDIT: 'support_tickets.edit',
  SUPPORT_TICKETS_DELETE: 'support_tickets.delete',

  DELETE_ACCOUNT_REQUEST: 'users.delete_account_request',
} as const;
