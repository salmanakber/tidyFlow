import prisma from '@/lib/prisma';
import { mintGeminiLiveSession } from './gemini-live';
import { logExecution } from './execution-log';
import { requireCompanyId } from './scope';

export const MEETING_VOICE_IDLE_MS = 90_000;

export async function countOpenMeetingVoiceSessions(meetingId: number): Promise<number> {
  return prisma.coownerMeetingVoiceSession.count({
    where: { meetingId, status: 'open' },
  });
}

async function logClosed(companyId: number, meetingId: number, rows: Array<{
  id: number;
  agentId: number | null;
  inputTokens: number;
  outputTokens: number;
}>, reason: string) {
  for (const row of rows) {
    await logExecution({
      companyId,
      agentId: row.agentId,
      event: 'meeting_voice_closed',
      detail: {
        meetingId,
        sessionId: row.id,
        reason,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
      },
    }).catch(() => undefined);
  }
}

export async function closeMeetingVoiceSessions(input: {
  companyId: number;
  meetingId: number;
  reason: string;
  exceptId?: number;
}) {
  const companyId = requireCompanyId(input.companyId);
  const open = await prisma.coownerMeetingVoiceSession.findMany({
    where: {
      companyId,
      meetingId: input.meetingId,
      status: 'open',
      ...(input.exceptId ? { id: { not: input.exceptId } } : {}),
    },
  });
  if (!open.length) return 0;
  const closedAt = new Date();
  await prisma.coownerMeetingVoiceSession.updateMany({
    where: { id: { in: open.map((row) => row.id) }, status: 'open' },
    data: { status: 'closed', closedAt, closeReason: input.reason },
  });
  await logClosed(companyId, input.meetingId, open, input.reason);
  return open.length;
}

export async function expireIdleMeetingVoiceSessions(companyId: number, meetingId: number) {
  const cutoff = new Date(Date.now() - MEETING_VOICE_IDLE_MS);
  const stale = await prisma.coownerMeetingVoiceSession.findMany({
    where: { companyId, meetingId, status: 'open', lastBeatAt: { lt: cutoff } },
    select: { id: true },
  });
  if (!stale.length) return 0;
  return closeMeetingVoiceSessions({ companyId, meetingId, reason: 'idle_timeout' });
}

async function withMeetingVoiceLock<T>(meetingId: number, work: () => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${meetingId})`;
    return work();
  }, { timeout: 15000 });
}

export async function openMeetingVoiceSession(input: {
  companyId: number;
  meetingId: number;
  agentId?: number | null;
  clientKey?: string | null;
  vocabulary?: string[];
  contextSummary?: string | null;
  gender?: string | null;
  agentName?: string | null;
}) {
  const companyId = requireCompanyId(input.companyId);
  await expireIdleMeetingVoiceSessions(companyId, input.meetingId);

  const clientKey = String(input.clientKey || '').trim() || null;

  await withMeetingVoiceLock(input.meetingId, async () => {
    await closeMeetingVoiceSessions({
      companyId,
      meetingId: input.meetingId,
      reason: 'replaced',
    });
  });

  const minted = await mintGeminiLiveSession(input.vocabulary || []);
  if (!minted.available || !minted.wsUrl || !minted.model) {
    await logExecution({
      companyId,
      agentId: input.agentId ?? null,
      event: 'meeting_voice_unavailable',
      detail: { meetingId: input.meetingId, reason: minted.reason || 'Gemini Live is unavailable' },
    }).catch(() => undefined);
    return {
      reused: false,
      sessionId: null,
      available: false,
      reason: minted.reason || 'Gemini Live is unavailable',
      openCount: await countOpenMeetingVoiceSessions(input.meetingId),
    };
  }

  const createRow = async () => {
    const row = await prisma.coownerMeetingVoiceSession.create({
      data: {
        companyId,
        meetingId: input.meetingId,
        agentId: input.agentId ?? null,
        clientKey,
        status: 'open',
        model: minted.model,
      },
    });
    await logExecution({
      companyId,
      agentId: input.agentId ?? null,
      event: 'meeting_voice_opened',
      detail: {
        meetingId: input.meetingId,
        sessionId: row.id,
        model: minted.model,
        agentName: input.agentName || null,
        gender: input.gender || null,
        contextSummary: input.contextSummary || null,
      },
    }).catch(() => undefined);
    return row;
  };

  try {
    const row = await withMeetingVoiceLock(input.meetingId, async () => {
      await closeMeetingVoiceSessions({
        companyId,
        meetingId: input.meetingId,
        reason: 'replaced',
      });
      return createRow();
    });
    return {
      reused: false,
      sessionId: row.id,
      available: true,
      model: minted.model,
      wsUrl: minted.wsUrl,
      openCount: await countOpenMeetingVoiceSessions(input.meetingId),
      voiceHint: voiceHint(input),
    };
  } catch (error: any) {
    if (error?.code === 'P2002') {
      await closeMeetingVoiceSessions({
        companyId,
        meetingId: input.meetingId,
        reason: 'open_conflict',
      });
      const row = await createRow();
      return {
        reused: false,
        sessionId: row.id,
        available: true,
        model: minted.model,
        wsUrl: minted.wsUrl,
        openCount: await countOpenMeetingVoiceSessions(input.meetingId),
        voiceHint: voiceHint(input),
      };
    }
    await closeMeetingVoiceSessions({
      companyId,
      meetingId: input.meetingId,
      reason: 'open_conflict',
    }).catch(() => undefined);
    throw error;
  }
}

export async function closeMeetingVoiceSession(input: {
  companyId: number;
  meetingId: number;
  sessionId: number;
  reason: string;
  inputTokens?: number;
  outputTokens?: number;
}) {
  const companyId = requireCompanyId(input.companyId);
  const row = await prisma.coownerMeetingVoiceSession.findFirst({
    where: { id: input.sessionId, companyId, meetingId: input.meetingId },
  });
  if (!row) return null;
  const inputTokens = Math.max(row.inputTokens, Math.max(0, Math.round(input.inputTokens || 0)));
  const outputTokens = Math.max(row.outputTokens, Math.max(0, Math.round(input.outputTokens || 0)));
  if (row.status === 'open') {
    await prisma.coownerMeetingVoiceSession.update({
      where: { id: row.id },
      data: {
        status: 'closed',
        closedAt: new Date(),
        closeReason: input.reason,
        inputTokens,
        outputTokens,
      },
    });
    await logClosed(companyId, input.meetingId, [{ ...row, inputTokens, outputTokens }], input.reason);
  } else if (inputTokens !== row.inputTokens || outputTokens !== row.outputTokens) {
    await prisma.coownerMeetingVoiceSession.update({
      where: { id: row.id },
      data: { inputTokens, outputTokens },
    });
  }
  return { sessionId: row.id, openCount: await countOpenMeetingVoiceSessions(input.meetingId) };
}

export async function heartbeatMeetingVoiceSession(input: {
  companyId: number;
  meetingId: number;
  sessionId: number;
  inputTokens?: number;
  outputTokens?: number;
}) {
  const companyId = requireCompanyId(input.companyId);
  await expireIdleMeetingVoiceSessions(companyId, input.meetingId);
  const row = await prisma.coownerMeetingVoiceSession.findFirst({
    where: { id: input.sessionId, companyId, meetingId: input.meetingId, status: 'open' },
  });
  if (!row) return null;
  await prisma.coownerMeetingVoiceSession.update({
    where: { id: row.id },
    data: {
      lastBeatAt: new Date(),
      inputTokens: Math.max(row.inputTokens, Math.max(0, Math.round(input.inputTokens || 0))),
      outputTokens: Math.max(row.outputTokens, Math.max(0, Math.round(input.outputTokens || 0))),
    },
  });
  return { sessionId: row.id, openCount: await countOpenMeetingVoiceSessions(input.meetingId) };
}

export function voiceHint(input: { agentName?: string | null; gender?: string | null; contextSummary?: string | null }) {
  const who = input.agentName ? `${input.agentName}` : 'the current agent';
  const voice = input.gender === 'male' ? 'a male voice' : 'a female voice';
  const context = String(input.contextSummary || '').trim();
  return `Speak as ${who} in ${voice}. ${context ? `Recent context: ${context}` : 'No earlier context.'}`.slice(0, 500);
}
