import type { ClientInvoice } from '@prisma/client';
import prisma from '@/lib/prisma';
import {
  getIntegrationSecrets,
  isIntegrationConnected,
  markIntegrationSync,
  mergeIntegrationSecrets,
} from '@/lib/company-integrations';
import { getXeroClientId, getXeroClientSecret } from '@/lib/integration-oauth';

const XERO_TOKEN = 'https://identity.xero.com/connect/token';
const XERO_API = 'https://api.xero.com/api.xro/2.0';

type XeroSecrets = {
  clientId?: string;
  clientSecret?: string;
  tenantId?: string;
  refreshToken?: string;
  accessToken?: string;
  accessTokenExp?: string;
  scope?: string;
};

type InvoiceLineItem = {
  description?: string;
  quantity?: number;
  unitPrice?: number;
  amount?: number;
};

type XeroInvoice = {
  InvoiceID?: string;
  InvoiceNumber?: string;
  HasErrors?: boolean;
  ValidationErrors?: Array<{ Message?: string }>;
};

class XeroAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XeroAuthError';
  }
}

class XeroRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'XeroRequestError';
    this.status = status;
  }
}

const accessInflight = new Map<number, Promise<{ accessToken: string; tenantId: string }>>();

function isAuthStatus(status: number) {
  return status === 401 || status === 403;
}

function formatXeroError(status: number, body: string): string {
  let parsed: {
    Message?: string;
    Detail?: string;
    error?: string;
    error_description?: string;
    Elements?: Array<{ ValidationErrors?: Array<{ Message?: string }> }>;
  } | null = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }

  const validation: string[] = [];
  for (const element of parsed?.Elements || []) {
    for (const err of element.ValidationErrors || []) {
      if (err?.Message) validation.push(String(err.Message));
    }
  }
  if (validation.length) return validation.join('; ');

  const message = parsed?.Message || parsed?.Detail || parsed?.error_description || parsed?.error;
  if (message && String(message) !== 'A validation exception occurred') return String(message);

  if (isAuthStatus(status)) {
    return 'Xero rejected the request. Enable accounting.transactions on the Xero app, then reconnect from Integrations.';
  }

  const snippet = body.replace(/\s+/g, ' ').trim().slice(0, 240);
  return snippet ? `Xero API error (${status}): ${snippet}` : `Xero API error (${status})`;
}

function accessTokenUsable(token?: string, exp?: string) {
  if (!token || !exp) return false;
  const at = Date.parse(exp);
  if (!Number.isFinite(at)) return false;
  return at - Date.now() > 2 * 60 * 1000;
}

function scopeAllowsInvoices(scope?: string) {
  if (!scope) return true;
  return /\baccounting\.transactions\b/.test(scope);
}

function ymd(value?: Date | null) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
}

function safeEmail(email?: string | null) {
  if (!email) return undefined;
  const value = email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return undefined;
  return value;
}

function isAuthFailure(error: unknown) {
  if (error instanceof XeroAuthError) return true;
  if (error instanceof XeroRequestError && isAuthStatus(error.status)) return true;
  return false;
}

async function xeroRequest<T>(
  accessToken: string,
  tenantId: string,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown
): Promise<T> {
  const res = await fetch(`${XERO_API}${path.startsWith('/') ? path : `/${path}`}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Xero-Tenant-Id': tenantId,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new XeroRequestError(formatXeroError(res.status, text), res.status);
  }
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Xero returned a response that was not JSON (${res.status})`);
  }
}

async function refreshXeroAccess(companyId: number, secrets: XeroSecrets): Promise<string> {
  const clientId = getXeroClientId() || secrets.clientId || '';
  const clientSecret = getXeroClientSecret() || secrets.clientSecret || '';
  if (!clientId || !clientSecret) {
    throw new XeroAuthError('Xero is not configured. Set XERO_CLIENT_ID and XERO_CLIENT_SECRET.');
  }
  if (!secrets.refreshToken) {
    throw new XeroAuthError('Xero refresh token is missing. Reconnect Xero from Integrations.');
  }

  const res = await fetch(XERO_TOKEN, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: secrets.refreshToken,
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new XeroAuthError(
      `Xero token refresh failed. Reconnect Xero from Integrations. ${formatXeroError(res.status, text)}`
    );
  }

  let token: { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
  try {
    token = JSON.parse(text) as typeof token;
  } catch {
    throw new XeroAuthError('Xero token refresh returned an unreadable response. Reconnect Xero from Integrations.');
  }
  if (!token.access_token) {
    throw new XeroAuthError('Xero did not return an access token. Reconnect Xero from Integrations.');
  }

  const accessTokenExp = new Date(Date.now() + Number(token.expires_in || 1800) * 1000).toISOString();
  await mergeIntegrationSecrets({
    companyId,
    provider: 'xero',
    secrets: {
      accessToken: token.access_token,
      refreshToken: token.refresh_token || secrets.refreshToken,
      accessTokenExp,
      ...(token.scope ? { scope: token.scope } : {}),
    },
    publicConfig: token.scope ? { scope: token.scope } : undefined,
  });

  if (!scopeAllowsInvoices(token.scope)) {
    throw new XeroAuthError(
      'Xero is connected without permission to create invoices. Enable accounting.transactions on the Xero app, then reconnect from Integrations.'
    );
  }

  return token.access_token;
}

async function loadXeroAccess(companyId: number): Promise<{ accessToken: string; tenantId: string }> {
  const connected = await isIntegrationConnected(companyId, 'xero');
  if (!connected) {
    throw new XeroAuthError('Xero is not connected. Connect it from Integrations.');
  }

  const secrets = (await getIntegrationSecrets(companyId, 'xero')) as XeroSecrets | null;
  if (!secrets) {
    throw new XeroAuthError('Xero is not connected. Connect it from Integrations.');
  }
  if (!scopeAllowsInvoices(secrets.scope)) {
    throw new XeroAuthError(
      'Xero is connected without permission to create invoices. Enable accounting.transactions on the Xero app, then reconnect from Integrations.'
    );
  }

  const tenantId = secrets.tenantId?.trim();
  if (!tenantId) {
    throw new XeroAuthError('Xero did not return an organisation. Reconnect from Integrations and choose an organisation.');
  }

  if (accessTokenUsable(secrets.accessToken, secrets.accessTokenExp)) {
    return { accessToken: secrets.accessToken as string, tenantId };
  }

  const accessToken = await refreshXeroAccess(companyId, secrets);
  return { accessToken, tenantId };
}

export async function getXeroAccess(companyId: number) {
  const pending = accessInflight.get(companyId);
  if (pending) return pending;
  const job = loadXeroAccess(companyId).finally(() => {
    accessInflight.delete(companyId);
  });
  accessInflight.set(companyId, job);
  return job;
}

async function resolveSalesAccountCode(accessToken: string, tenantId: string): Promise<string> {
  try {
    const data = await xeroRequest<{
      Accounts?: Array<{ Code?: string; Name?: string; Type?: string; Status?: string }>;
    }>(accessToken, tenantId, 'GET', '/Accounts');
    const revenue = (data.Accounts || []).filter(
      (account) =>
        account.Status !== 'ARCHIVED' &&
        (account.Type === 'REVENUE' || account.Type === 'SALES') &&
        !!account.Code
    );
    const preferred =
      revenue.find((account) => account.Code === '200') ||
      revenue.find((account) => /sales|service|income|cleaning/i.test(account.Name || '')) ||
      revenue[0];
    if (preferred?.Code) return preferred.Code;
  } catch {
    // accounting.settings may be missing. Invoice create still tries account 200.
  }
  return '200';
}

function buildLineItems(invoice: ClientInvoice, accountCode: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(invoice.lineItems);
  } catch {
    throw new Error('Invoice line items could not be read');
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Invoice has no line items to send to Xero');
  }

  const lines = (parsed as InvoiceLineItem[]).map((item) => ({
    Description: (item.description || 'Service').slice(0, 4000),
    Quantity: Number(item.quantity) || 1,
    UnitAmount: Number(item.unitPrice) || 0,
    AccountCode: accountCode,
  }));

  const tax = Number(invoice.taxAmount);
  if (Number.isFinite(tax) && tax > 0) {
    const rate = Number(invoice.taxRate);
    lines.push({
      Description: Number.isFinite(rate) && rate > 0 ? `Tax (${rate}%)` : 'Tax',
      Quantity: 1,
      UnitAmount: tax,
      AccountCode: accountCode,
    });
  }

  return lines;
}

function buildInvoicePayload(
  invoice: ClientInvoice,
  accountCode: string,
  includeCurrency: boolean
) {
  const email = safeEmail(invoice.clientEmail);
  const currency = (invoice.currency || '').trim().toUpperCase();
  const payload: Record<string, unknown> = {
    Type: 'ACCREC',
    Contact: {
      Name: (invoice.clientName || 'Client').slice(0, 255),
      ...(email ? { EmailAddress: email } : {}),
    },
    Date: ymd(invoice.sentAt || invoice.createdAt) || new Date().toISOString().slice(0, 10),
    InvoiceNumber: invoice.invoiceNumber.slice(0, 255),
    Reference: `TidyFlow #${invoice.invoiceNumber}${invoice.status === 'paid' ? ' · marked paid in TidyFlow' : ''}${
      invoice.taskId ? ` · Task ${invoice.taskId}` : ''
    }`.slice(0, 255),
    Status: invoice.status === 'draft' ? 'DRAFT' : 'AUTHORISED',
    LineAmountTypes: 'NoTax',
    LineItems: buildLineItems(invoice, accountCode),
  };
  const due = ymd(invoice.dueDate);
  if (due) payload.DueDate = due;
  if (includeCurrency && /^[A-Z]{3}$/.test(currency)) payload.CurrencyCode = currency;
  return payload;
}

async function createXeroInvoice(accessToken: string, tenantId: string, invoice: ClientInvoice) {
  let accountCode = await resolveSalesAccountCode(accessToken, tenantId);
  let includeCurrency = true;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const created = await xeroRequest<{ Invoices?: XeroInvoice[] }>(
        accessToken,
        tenantId,
        'POST',
        '/Invoices',
        { Invoices: [buildInvoicePayload(invoice, accountCode, includeCurrency)] }
      );
      const createdInvoice = created.Invoices?.[0];
      if (createdInvoice?.HasErrors) {
        const messages = (createdInvoice.ValidationErrors || [])
          .map((err) => err.Message)
          .filter(Boolean);
        throw new Error(messages.join('; ') || 'Xero rejected the invoice');
      }
      if (!createdInvoice?.InvoiceID) {
        throw new Error('Xero did not return an invoice id');
      }
      return createdInvoice;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Xero invoice create failed');
      if (error instanceof XeroRequestError && isAuthStatus(error.status)) throw error;
      const message = lastError.message.toLowerCase();
      if (includeCurrency && /currenc/.test(message)) {
        includeCurrency = false;
        continue;
      }
      if (accountCode !== '200' && /account code/.test(message)) {
        accountCode = '200';
        continue;
      }
      if (/account code/.test(message)) {
        throw new Error(
          `${lastError.message} Add a revenue account in Xero (for example code 200), or reconnect Xero so TidyFlow can read the chart of accounts.`
        );
      }
      throw lastError;
    }
  }

  throw lastError || new Error('Xero invoice create failed');
}

export async function syncClientInvoiceToXero(
  companyId: number,
  invoiceId: number
): Promise<{ xeroInvoiceId: string; invoiceNumber?: string }> {
  const invoice = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId, companyId },
  });
  if (!invoice) throw new Error('Invoice not found');
  if (invoice.status === 'void') {
    throw new Error('Void invoices cannot be pushed to Xero');
  }

  const total = Number(invoice.totalAmount);
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error('Invoice total must be greater than zero before pushing to Xero');
  }

  if (invoice.xeroSyncStatus === 'synced' && invoice.xeroInvoiceId) {
    return {
      xeroInvoiceId: invoice.xeroInvoiceId,
      invoiceNumber: invoice.xeroInvoiceNumber ?? undefined,
    };
  }

  await prisma.clientInvoice.update({
    where: { id: invoiceId },
    data: { xeroSyncStatus: 'pending', xeroSyncError: null },
  });

  try {
    const { accessToken, tenantId } = await getXeroAccess(companyId);
    const created = await createXeroInvoice(accessToken, tenantId, invoice);

    await prisma.clientInvoice.update({
      where: { id: invoiceId },
      data: {
        xeroInvoiceId: created.InvoiceID,
        xeroInvoiceNumber: created.InvoiceNumber || invoice.invoiceNumber,
        xeroSyncStatus: 'synced',
        xeroSyncedAt: new Date(),
        xeroSyncError: null,
      },
    });

    await markIntegrationSync(companyId, 'xero', { ok: true });

    return {
      xeroInvoiceId: created.InvoiceID as string,
      invoiceNumber: created.InvoiceNumber || invoice.invoiceNumber,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Xero sync failed';
    await prisma.clientInvoice.update({
      where: { id: invoiceId },
      data: { xeroSyncStatus: 'failed', xeroSyncError: message },
    });
    if (isAuthFailure(error)) {
      await markIntegrationSync(companyId, 'xero', { ok: false, error: message }).catch(() => undefined);
    }
    throw error;
  }
}
