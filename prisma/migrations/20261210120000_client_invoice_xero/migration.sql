-- Xero invoice push fields on client invoices (mirrors QuickBooks sync columns)

ALTER TABLE "client_invoices" ADD COLUMN IF NOT EXISTS "xero_invoice_id" TEXT;
ALTER TABLE "client_invoices" ADD COLUMN IF NOT EXISTS "xero_invoice_number" TEXT;
ALTER TABLE "client_invoices" ADD COLUMN IF NOT EXISTS "xero_sync_status" TEXT;
ALTER TABLE "client_invoices" ADD COLUMN IF NOT EXISTS "xero_synced_at" TIMESTAMP(3);
ALTER TABLE "client_invoices" ADD COLUMN IF NOT EXISTS "xero_sync_error" TEXT;

CREATE INDEX IF NOT EXISTS "client_invoices_xero_sync_status_idx" ON "client_invoices"("xero_sync_status");
