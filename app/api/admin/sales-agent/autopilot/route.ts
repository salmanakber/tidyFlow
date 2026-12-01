import { NextRequest, NextResponse } from 'next/server';
import { requireSalesAgentAdmin, jsonOk, jsonError } from '@/lib/sales-agent/auth';
import {
  getAutopilotLiveStatus,
  runAutopilotContinuousTick,
  runAutopilotFindNowInline,
} from '@/lib/sales-agent/autopilot';

/** Live Autopilot run: leads found, emails sent, recent companies, find progress */
export async function GET(request: NextRequest) {
  const gate = await requireSalesAgentAdmin(request);
  if (gate instanceof NextResponse) return gate;

  try {
    const status = await getAutopilotLiveStatus();
    return jsonOk(status);
  } catch (err: any) {
    return jsonError(err.message || 'Autopilot status unavailable', 500);
  }
}

export async function POST(request: NextRequest) {
  const gate = await requireSalesAgentAdmin(request);
  if (gate instanceof NextResponse) return gate;

  const body = await request.json().catch(() => ({}));
  if (body.action === 'tick') {
    const result = await runAutopilotContinuousTick();
    return jsonOk(result);
  }
  if (body.action === 'find_now') {
    const result = await runAutopilotFindNowInline();
    return jsonOk(result);
  }
  return jsonError('Unknown action');
}
