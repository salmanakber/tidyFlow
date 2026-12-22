import prisma from '@/lib/prisma';

export const COOWNER_SETTING_KEYS = {
  platformEnabled: 'ai_coowner_platform_enabled',
  provider: 'ai_coowner_provider',
  liteModel: 'ai_coowner_lite_model',
  proModel: 'ai_coowner_pro_model',
  maxToolIterations: 'ai_coowner_max_tool_iterations',
  maxTokensPerTurn: 'ai_coowner_max_tokens_per_turn',
  historyMessages: 'ai_coowner_history_messages',
  rateLimitPerHour: 'ai_coowner_rate_limit_per_hour',
  defaultCreditLimit: 'ai_coowner_default_credit_limit',
  defaultBudgetCents: 'ai_coowner_default_budget_cents',
  briefingEnabled: 'ai_coowner_briefing_enabled',
  alertsEnabled: 'ai_coowner_alerts_enabled',
  defaultBriefingHour: 'ai_coowner_default_briefing_hour',
  defaultQuietHoursStart: 'ai_coowner_default_quiet_hours_start',
  defaultQuietHoursEnd: 'ai_coowner_default_quiet_hours_end',
  defaultClockInGraceMinutes: 'ai_coowner_default_clock_in_grace_minutes',
  defaultFollowupWaitMinutes: 'ai_coowner_default_followup_wait_minutes',
  geminiLiveEnabled: 'ai_coowner_gemini_live_enabled',
  geminiLiveModel: 'ai_coowner_gemini_live_model',
  groqSttModel: 'ai_coowner_groq_stt_model',
  groqTtsModel: 'ai_coowner_groq_tts_model',
  geminiTtsModel: 'ai_coowner_gemini_tts_model',
  collaborationEnabled: 'ai_coowner_collaboration_enabled',
} as const;

export type CoownerProviderChoice = 'auto' | 'groq' | 'google' | 'openai';

export type CoownerPlatformSettings = {
  platformEnabled: boolean;
  provider: CoownerProviderChoice;
  liteModel: string;
  proModel: string;
  maxToolIterations: number;
  maxTokensPerTurn: number;
  historyMessages: number;
  rateLimitPerHour: number;
  defaultCreditLimit: number;
  defaultBudgetCents: number;
  briefingEnabled: boolean;
  alertsEnabled: boolean;
  defaultBriefingHour: number;
  defaultQuietHoursStart: string;
  defaultQuietHoursEnd: string;
  defaultClockInGraceMinutes: number;
  defaultFollowupWaitMinutes: number;
  geminiLiveEnabled: boolean;
  geminiLiveModel: string;
  groqSttModel: string;
  groqTtsModel: string;
  geminiTtsModel: string;
  collaborationEnabled: boolean;
};

export const DEFAULT_COOWNER_PLATFORM_SETTINGS: CoownerPlatformSettings = {
  platformEnabled: true,
  provider: 'auto',
  liteModel: '',
  proModel: '',
  maxToolIterations: 6,
  maxTokensPerTurn: 2048,
  historyMessages: 12,
  rateLimitPerHour: 40,
  defaultCreditLimit: 10000,
  defaultBudgetCents: 500,
  briefingEnabled: true,
  alertsEnabled: true,
  defaultBriefingHour: 7,
  defaultQuietHoursStart: '21:00',
  defaultQuietHoursEnd: '07:00',
  defaultClockInGraceMinutes: 15,
  defaultFollowupWaitMinutes: 45,
  geminiLiveEnabled: true,
  geminiLiveModel: '',
  groqSttModel: '',
  groqTtsModel: '',
  geminiTtsModel: '',
  collaborationEnabled: true,
};

function asBool(value: string | undefined, fallback: boolean): boolean {
  if (value == null || value === '') return fallback;
  const raw = value.trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

function asInt(value: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function asProvider(value: string | undefined): CoownerProviderChoice {
  const raw = String(value || 'auto').toLowerCase();
  if (raw === 'groq' || raw === 'google' || raw === 'openai') return raw;
  return 'auto';
}

function asHhMm(value: string | undefined, fallback: string): string {
  const raw = String(value || '').trim();
  return /^\d{2}:\d{2}$/.test(raw) ? raw : fallback;
}

export async function getCoownerPlatformSettings(): Promise<CoownerPlatformSettings> {
  const keys = Object.values(COOWNER_SETTING_KEYS);
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: keys } },
    select: { key: true, value: true },
  });
  const map = new Map(rows.map((row) => [row.key, row.value]));
  const defaults = DEFAULT_COOWNER_PLATFORM_SETTINGS;
  return {
    platformEnabled: asBool(map.get(COOWNER_SETTING_KEYS.platformEnabled), defaults.platformEnabled),
    provider: asProvider(map.get(COOWNER_SETTING_KEYS.provider)),
    liteModel: (map.get(COOWNER_SETTING_KEYS.liteModel) || '').trim(),
    proModel: (map.get(COOWNER_SETTING_KEYS.proModel) || '').trim(),
    maxToolIterations: asInt(map.get(COOWNER_SETTING_KEYS.maxToolIterations), defaults.maxToolIterations, 1, 12),
    maxTokensPerTurn: asInt(map.get(COOWNER_SETTING_KEYS.maxTokensPerTurn), defaults.maxTokensPerTurn, 256, 8192),
    historyMessages: asInt(map.get(COOWNER_SETTING_KEYS.historyMessages), defaults.historyMessages, 4, 40),
    rateLimitPerHour: asInt(map.get(COOWNER_SETTING_KEYS.rateLimitPerHour), defaults.rateLimitPerHour, 5, 300),
    defaultCreditLimit: asInt(map.get(COOWNER_SETTING_KEYS.defaultCreditLimit), defaults.defaultCreditLimit, 100, 1_000_000),
    defaultBudgetCents: asInt(map.get(COOWNER_SETTING_KEYS.defaultBudgetCents), defaults.defaultBudgetCents, 0, 1_000_000),
    briefingEnabled: asBool(map.get(COOWNER_SETTING_KEYS.briefingEnabled), defaults.briefingEnabled),
    alertsEnabled: asBool(map.get(COOWNER_SETTING_KEYS.alertsEnabled), defaults.alertsEnabled),
    defaultBriefingHour: asInt(map.get(COOWNER_SETTING_KEYS.defaultBriefingHour), defaults.defaultBriefingHour, 0, 23),
    defaultQuietHoursStart: asHhMm(map.get(COOWNER_SETTING_KEYS.defaultQuietHoursStart), defaults.defaultQuietHoursStart),
    defaultQuietHoursEnd: asHhMm(map.get(COOWNER_SETTING_KEYS.defaultQuietHoursEnd), defaults.defaultQuietHoursEnd),
    defaultClockInGraceMinutes: asInt(
      map.get(COOWNER_SETTING_KEYS.defaultClockInGraceMinutes),
      defaults.defaultClockInGraceMinutes,
      5,
      180
    ),
    defaultFollowupWaitMinutes: asInt(
      map.get(COOWNER_SETTING_KEYS.defaultFollowupWaitMinutes),
      defaults.defaultFollowupWaitMinutes,
      10,
      720
    ),
    geminiLiveEnabled: map.has(COOWNER_SETTING_KEYS.geminiLiveEnabled)
      ? asBool(map.get(COOWNER_SETTING_KEYS.geminiLiveEnabled), defaults.geminiLiveEnabled)
      : asBool(process.env.GEMINI_LIVE_ENABLED, defaults.geminiLiveEnabled),
    geminiLiveModel: (map.get(COOWNER_SETTING_KEYS.geminiLiveModel) || '').trim(),
    groqSttModel: (map.get(COOWNER_SETTING_KEYS.groqSttModel) || '').trim(),
    groqTtsModel: (map.get(COOWNER_SETTING_KEYS.groqTtsModel) || '').trim(),
    geminiTtsModel: (map.get(COOWNER_SETTING_KEYS.geminiTtsModel) || '').trim(),
    collaborationEnabled: asBool(map.get(COOWNER_SETTING_KEYS.collaborationEnabled), defaults.collaborationEnabled),
  };
}

export async function saveCoownerPlatformSettings(
  patch: Partial<CoownerPlatformSettings>,
  updatedBy?: number
): Promise<CoownerPlatformSettings> {
  const current = await getCoownerPlatformSettings();
  const merged: CoownerPlatformSettings = { ...current, ...patch };
  const defaults = DEFAULT_COOWNER_PLATFORM_SETTINGS;
  const next: CoownerPlatformSettings = {
    platformEnabled: merged.platformEnabled === true,
    provider: asProvider(merged.provider),
    liteModel: String(merged.liteModel || '').trim(),
    proModel: String(merged.proModel || '').trim(),
    maxToolIterations: asInt(String(merged.maxToolIterations), defaults.maxToolIterations, 1, 12),
    maxTokensPerTurn: asInt(String(merged.maxTokensPerTurn), defaults.maxTokensPerTurn, 256, 8192),
    historyMessages: asInt(String(merged.historyMessages), defaults.historyMessages, 4, 40),
    rateLimitPerHour: asInt(String(merged.rateLimitPerHour), defaults.rateLimitPerHour, 5, 300),
    defaultCreditLimit: asInt(String(merged.defaultCreditLimit), defaults.defaultCreditLimit, 100, 1_000_000),
    defaultBudgetCents: asInt(String(merged.defaultBudgetCents), defaults.defaultBudgetCents, 0, 1_000_000),
    briefingEnabled: merged.briefingEnabled === true,
    alertsEnabled: merged.alertsEnabled === true,
    defaultBriefingHour: asInt(String(merged.defaultBriefingHour), defaults.defaultBriefingHour, 0, 23),
    defaultQuietHoursStart: asHhMm(merged.defaultQuietHoursStart, defaults.defaultQuietHoursStart),
    defaultQuietHoursEnd: asHhMm(merged.defaultQuietHoursEnd, defaults.defaultQuietHoursEnd),
    defaultClockInGraceMinutes: asInt(
      String(merged.defaultClockInGraceMinutes),
      defaults.defaultClockInGraceMinutes,
      5,
      180
    ),
    defaultFollowupWaitMinutes: asInt(
      String(merged.defaultFollowupWaitMinutes),
      defaults.defaultFollowupWaitMinutes,
      10,
      720
    ),
    geminiLiveEnabled: merged.geminiLiveEnabled === true,
    geminiLiveModel: String(merged.geminiLiveModel || '').trim().slice(0, 120),
    groqSttModel: String(merged.groqSttModel || '').trim().slice(0, 120),
    groqTtsModel: String(merged.groqTtsModel || '').trim().slice(0, 120),
    geminiTtsModel: String(merged.geminiTtsModel || '').trim().slice(0, 120),
    collaborationEnabled: merged.collaborationEnabled !== false,
  };
  const entries: Array<[string, string]> = [
    [COOWNER_SETTING_KEYS.platformEnabled, next.platformEnabled ? 'true' : 'false'],
    [COOWNER_SETTING_KEYS.provider, next.provider],
    [COOWNER_SETTING_KEYS.liteModel, next.liteModel || ''],
    [COOWNER_SETTING_KEYS.proModel, next.proModel || ''],
    [COOWNER_SETTING_KEYS.maxToolIterations, String(next.maxToolIterations)],
    [COOWNER_SETTING_KEYS.maxTokensPerTurn, String(next.maxTokensPerTurn)],
    [COOWNER_SETTING_KEYS.historyMessages, String(next.historyMessages)],
    [COOWNER_SETTING_KEYS.rateLimitPerHour, String(next.rateLimitPerHour)],
    [COOWNER_SETTING_KEYS.defaultCreditLimit, String(next.defaultCreditLimit)],
    [COOWNER_SETTING_KEYS.defaultBudgetCents, String(next.defaultBudgetCents)],
    [COOWNER_SETTING_KEYS.briefingEnabled, next.briefingEnabled ? 'true' : 'false'],
    [COOWNER_SETTING_KEYS.alertsEnabled, next.alertsEnabled ? 'true' : 'false'],
    [COOWNER_SETTING_KEYS.defaultBriefingHour, String(next.defaultBriefingHour)],
    [COOWNER_SETTING_KEYS.defaultQuietHoursStart, next.defaultQuietHoursStart],
    [COOWNER_SETTING_KEYS.defaultQuietHoursEnd, next.defaultQuietHoursEnd],
    [COOWNER_SETTING_KEYS.defaultClockInGraceMinutes, String(next.defaultClockInGraceMinutes)],
    [COOWNER_SETTING_KEYS.defaultFollowupWaitMinutes, String(next.defaultFollowupWaitMinutes)],
    [COOWNER_SETTING_KEYS.geminiLiveEnabled, next.geminiLiveEnabled ? 'true' : 'false'],
    [COOWNER_SETTING_KEYS.geminiLiveModel, next.geminiLiveModel || ''],
    [COOWNER_SETTING_KEYS.groqSttModel, next.groqSttModel || ''],
    [COOWNER_SETTING_KEYS.groqTtsModel, next.groqTtsModel || ''],
    [COOWNER_SETTING_KEYS.geminiTtsModel, next.geminiTtsModel || ''],
    [COOWNER_SETTING_KEYS.collaborationEnabled, next.collaborationEnabled ? 'true' : 'false'],
  ];

  for (const [key, value] of entries) {
    await prisma.systemSetting.upsert({
      where: { key },
      create: {
        key,
        value,
        category: 'ai_coowner',
        description: 'AI Workforce platform setting',
        updatedBy: updatedBy ?? null,
      },
      update: {
        value,
        category: 'ai_coowner',
        updatedBy: updatedBy ?? null,
      },
    });
  }

  return getCoownerPlatformSettings();
}
