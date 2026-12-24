import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/rbac';
import { isPlatformAiAdmin, envKillSwitchOn } from '@/lib/coowner/actor';
import { getGeminiLiveRuntime } from '@/lib/coowner/gemini-live';
import { getDeepgramRuntime, saveDeepgramSettings } from '@/lib/coowner/deepgram-config';
import {
  getCoownerPlatformSettings,
  saveCoownerPlatformSettings,
  type CoownerPlatformSettings,
} from '@/lib/coowner/platform-settings';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

function forbid() {
  return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
}

export async function GET(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!isPlatformAiAdmin(auth.tokenUser.role)) return forbid();

  const [settings, companies, live, deepgram] = await Promise.all([
    getCoownerPlatformSettings(),
    prisma.company.findMany({
      select: { id: true, name: true, planTier: true, aiCoownerEnabled: true },
      orderBy: { name: 'asc' },
    }),
    getGeminiLiveRuntime(),
    getDeepgramRuntime(),
  ]);

  return NextResponse.json({
    success: true,
    data: {
      envKillSwitch: envKillSwitchOn(),
      settings,
      companies,
      live,
      deepgram,
    },
  });
}

export async function PATCH(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!isPlatformAiAdmin(auth.tokenUser.role)) return forbid();

  const body = (await request.json().catch(() => ({}))) as Partial<CoownerPlatformSettings> & {
    deepgramApiKey?: string;
    clearDeepgramApiKey?: boolean;
    deepgramTtsModel?: string;
  };
  const patch: Partial<CoownerPlatformSettings> = {};
  if (body.platformEnabled !== undefined) patch.platformEnabled = body.platformEnabled === true;
  if (body.provider !== undefined) patch.provider = body.provider;
  if (body.liteModel !== undefined) patch.liteModel = String(body.liteModel || '');
  if (body.proModel !== undefined) patch.proModel = String(body.proModel || '');
  if (body.maxToolIterations !== undefined) patch.maxToolIterations = Number(body.maxToolIterations);
  if (body.maxTokensPerTurn !== undefined) patch.maxTokensPerTurn = Number(body.maxTokensPerTurn);
  if (body.historyMessages !== undefined) patch.historyMessages = Number(body.historyMessages);
  if (body.rateLimitPerHour !== undefined) patch.rateLimitPerHour = Number(body.rateLimitPerHour);
  if (body.defaultCreditLimit !== undefined) patch.defaultCreditLimit = Number(body.defaultCreditLimit);
  if (body.defaultBudgetCents !== undefined) patch.defaultBudgetCents = Number(body.defaultBudgetCents);
  if (body.briefingEnabled !== undefined) patch.briefingEnabled = body.briefingEnabled === true;
  if (body.alertsEnabled !== undefined) patch.alertsEnabled = body.alertsEnabled === true;
  if (body.defaultBriefingHour !== undefined) patch.defaultBriefingHour = Number(body.defaultBriefingHour);
  if (body.defaultQuietHoursStart !== undefined) patch.defaultQuietHoursStart = String(body.defaultQuietHoursStart || '');
  if (body.defaultQuietHoursEnd !== undefined) patch.defaultQuietHoursEnd = String(body.defaultQuietHoursEnd || '');
  if (body.defaultClockInGraceMinutes !== undefined) {
    patch.defaultClockInGraceMinutes = Number(body.defaultClockInGraceMinutes);
  }
  if (body.defaultFollowupWaitMinutes !== undefined) {
    patch.defaultFollowupWaitMinutes = Number(body.defaultFollowupWaitMinutes);
  }
  if (body.geminiLiveEnabled !== undefined) patch.geminiLiveEnabled = body.geminiLiveEnabled === true;
  if (body.geminiLiveModel !== undefined) patch.geminiLiveModel = String(body.geminiLiveModel || '');
  if (body.groqSttModel !== undefined) patch.groqSttModel = String(body.groqSttModel || '');
  if (body.groqTtsModel !== undefined) patch.groqTtsModel = String(body.groqTtsModel || '');
  if (body.geminiTtsModel !== undefined) patch.geminiTtsModel = String(body.geminiTtsModel || '');
  if (body.collaborationEnabled !== undefined) patch.collaborationEnabled = body.collaborationEnabled === true;
  const settings = await saveCoownerPlatformSettings(patch, Number(auth.tokenUser.userId));
  let deepgram;
  try {
    deepgram = await saveDeepgramSettings(
      {
        apiKey: body.deepgramApiKey,
        clearApiKey: body.clearDeepgramApiKey === true,
        model: body.deepgramTtsModel,
      },
      Number(auth.tokenUser.userId)
    );
  } catch (error) {
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : 'Could not save Deepgram settings' },
      { status: 400 }
    );
  }
  const live = await getGeminiLiveRuntime();
  return NextResponse.json({
    success: true,
    data: { envKillSwitch: envKillSwitchOn(), settings, live, deepgram },
  });
}
