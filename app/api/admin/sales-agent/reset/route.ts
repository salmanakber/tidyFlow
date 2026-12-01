import { NextRequest, NextResponse } from 'next/server';
import { requireSalesAgentAdmin, jsonOk, jsonError } from '@/lib/sales-agent/auth';
import { wipeSalesAgentData } from '@/lib/sales-agent/reset';

/**
 * POST { confirm: "WIPE", keepSettings?: boolean }
 * Deletes all leads, campaigns, emails, replies, schedules, logs.
 * Keeps SMTP/AI keys by default.
 */
export async function POST(request: NextRequest) {
  const gate = await requireSalesAgentAdmin(request);
  if (gate instanceof NextResponse) return gate;

  const body = await request.json().catch(() => ({}));
  if (body.confirm !== 'WIPE') {
    return jsonError('Type confirm: "WIPE" to erase sales-agent data', 400);
  }

  const result = await wipeSalesAgentData({
    keepSettings: body.keepSettings !== false,
    userId: gate.userId,
  });

  return jsonOk({ wiped: true, ...result });
}
