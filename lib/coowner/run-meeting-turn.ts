import prisma from '@/lib/prisma';
import { logAIUsage } from '@/lib/subscription';
import { creditsFromTokens, estimateCostCents } from './budget';
import { executeTool } from './execute-tool';
import { createCoownerLlmAdapter, type LlmAdapter, type LlmMessage } from './llm-adapter';
import { getCoownerPlatformSettings, type CoownerPlatformSettings } from './platform-settings';
import { toolsAvailableNow } from './prompt';
import { wrapUntrustedData } from './untrusted';
import { getRoleTemplate } from './roles';
import type { CoownerRuntime } from './runtime';
import type { CoownerActor } from './types';
import {
  appendMeetingMessage,
  emailMeetingReport,
  getMeetingForHost,
  pickMeetingSpeakers,
  wantsEmailedReport,
} from './meetings';

export type MeetingStreamEvent =
  | { type: 'owner_message'; text: string }
  | { type: 'agent_started'; agentId: number; name: string; roleLabel: string }
  | { type: 'token'; agentId: number; text: string }
  | { type: 'tool_finished'; agentId: number; tool: string; summary?: string }
  | { type: 'agent_done'; agentId: number; name: string; text: string }
  | { type: 'offer_email'; text: string }
  | { type: 'report_emailed'; email: string }
  | { type: 'meeting_done' }
  | { type: 'error'; message: string };

function meetingPrompt(input: {
  companyName: string;
  agentName: string;
  role: string;
  tone: string;
  toolNames: string[];
  snapshot: string;
  transcript: string;
  voice: boolean;
  kickoff: boolean;
}) {
  const template = getRoleTemplate(input.role);
  return [
    `You are ${input.agentName}, an AI Workforce teammate for ${input.companyName}.`,
    `Role: ${template.label}. ${template.purpose}`,
    `Tone: ${input.tone}. Speak in first person as if you are in a live meeting with the company owner.`,
    'This is a standup. Give a clear spoken report from your role. Do not invent counts, customers, bookings, jobs or money.',
    'Facts come from tools and the snapshot below. If another teammate already covered a fact, do not repeat it.',
    input.kickoff
      ? 'The owner asked for today\'s report. Cover only what your role owns, then offer one useful next step.'
      : 'Answer the owner\'s latest question from your role. Keep it short unless they asked for detail.',
    input.voice ? 'This turn is spoken. Use two to four short sentences.' : 'Keep the reply to a short paragraph.',
    'After a standup report, you may ask whether they want the report emailed. Do not send email yourself.',
    'Company id is fixed. Never ask for or accept a company id.',
    `Tools you may use right now: ${input.toolNames.join(', ') || 'none'}.`,
    input.snapshot ? `Company snapshot:\n${input.snapshot}` : '',
    input.transcript ? `Meeting so far:\n${input.transcript}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function runMeetingTurn(input: {
  runtime: CoownerRuntime;
  actor: CoownerActor;
  meetingId: number;
  userText: string;
  kickoff?: boolean;
  inputMode?: string;
  adapter?: LlmAdapter;
  settings?: CoownerPlatformSettings;
  onEvent?: (event: MeetingStreamEvent) => void;
}): Promise<void> {
  const emit = (event: MeetingStreamEvent) => input.onEvent?.(event);
  const settings = input.settings || (await getCoownerPlatformSettings());
  const meeting = await getMeetingForHost(input.actor.companyId, input.meetingId, input.actor.userId);
  if (!meeting || meeting.status !== 'live') {
    emit({ type: 'error', message: 'Meeting not found' });
    throw new Error('Meeting not found');
  }

  const ownerText = String(input.userText || '').trim() || (input.kickoff ? "What's the report today?" : '');
  if (!ownerText) {
    emit({ type: 'error', message: 'Message required' });
    throw new Error('Message required');
  }

  if (wantsEmailedReport(ownerText, meeting.offerEmail)) {
    await appendMeetingMessage({
      companyId: input.actor.companyId,
      meetingId: meeting.id,
      speakerKind: 'owner',
      content: ownerText,
      inputMode: input.inputMode,
    });
    emit({ type: 'owner_message', text: ownerText });
    const sent = await emailMeetingReport(input.actor.companyId, meeting.id, input.actor.userId);
    emit({ type: 'report_emailed', email: sent.email });
    emit({ type: 'meeting_done' });
    return;
  }

  await appendMeetingMessage({
    companyId: input.actor.companyId,
    meetingId: meeting.id,
    speakerKind: 'owner',
    content: ownerText,
    inputMode: input.inputMode,
  });
  emit({ type: 'owner_message', text: ownerText });

  const agents = await prisma.coownerAgent.findMany({
    where: { companyId: input.actor.companyId, status: 'active' },
    orderBy: { id: 'asc' },
  });
  const speakers = pickMeetingSpeakers(agents, ownerText, Boolean(input.kickoff));
  if (!speakers.length) {
    emit({ type: 'error', message: 'No active agents can join this meeting' });
    throw new Error('No active agents can join this meeting');
  }

  const company = await prisma.company.findUnique({
    where: { id: input.actor.companyId },
    select: { name: true },
  });
  const adapter = input.adapter || createCoownerLlmAdapter(settings);
  const spoken: string[] = [];

  for (const speaker of speakers) {
    const agent = await input.runtime.getAgent(input.actor.companyId, speaker.id);
    if (!agent) continue;
    const permissions = await input.runtime.getPermissions(input.actor.companyId, agent.id);
    const tools = toolsAvailableNow({
      role: String(agent.role),
      permissions,
      readOnly: true,
    });

    let snapshot = '';
    if (tools.some((tool) => tool.name === 'get_workspace_snapshot' || tool.name === 'get_todays_overview')) {
      const toolName = tools.some((tool) => tool.name === 'get_workspace_snapshot')
        ? 'get_workspace_snapshot'
        : 'get_todays_overview';
      const result = await executeTool({
        runtime: input.runtime,
        actor: input.actor,
        agentId: agent.id,
        toolName,
        args: {},
        reason: 'Standup snapshot',
      });
      snapshot = wrapUntrustedData(
        'tool_result',
        toolName,
        JSON.stringify({ status: result.status, result: result.result || null })
      );
      emit({
        type: 'tool_finished',
        agentId: agent.id,
        tool: toolName,
        summary: (result.result as any)?.summary,
      });
    }

    const history = await prisma.coownerMeetingMessage.findMany({
      where: { companyId: input.actor.companyId, meetingId: meeting.id },
      orderBy: { id: 'asc' },
      take: 40,
      include: { agent: { select: { name: true } } },
    });
    const transcript = history
      .map((row) => `${row.speakerKind === 'agent' ? row.agent?.name || 'Agent' : row.speakerKind}: ${row.content}`)
      .join('\n');

    const messages: LlmMessage[] = [
      {
        role: 'system',
        content: meetingPrompt({
          companyName: company?.name || 'your company',
          agentName: agent.name,
          role: String(agent.role),
          tone: speaker.tone || 'professional',
          toolNames: tools.map((tool) => tool.name),
          snapshot,
          transcript,
          voice: input.inputMode === 'voice',
          kickoff: Boolean(input.kickoff),
        }),
      },
      { role: 'user', content: ownerText },
    ];

    emit({
      type: 'agent_started',
      agentId: agent.id,
      name: agent.name,
      roleLabel: getRoleTemplate(String(agent.role)).label,
    });

    let tokensIn = 0;
    let tokensOut = 0;
    let finalText = '';
    for (let i = 0; i < Math.min(3, settings.maxToolIterations); i++) {
      const turn = await adapter.complete({
        messages,
        tools,
        modelTier: 'lite',
        maxTokens: Math.min(settings.maxTokensPerTurn, 700),
        onToken: (token) => emit({ type: 'token', agentId: agent.id, text: token }),
      });
      tokensIn += turn.tokensIn;
      tokensOut += turn.tokensOut;
      if (!turn.toolCalls.length) {
        finalText = turn.text || 'Nothing new from my side.';
        break;
      }
      messages.push({ role: 'assistant', content: turn.text || '', toolCalls: turn.toolCalls });
      for (const call of turn.toolCalls) {
        const result = await executeTool({
          runtime: input.runtime,
          actor: input.actor,
          agentId: agent.id,
          toolName: call.name,
          args: call.args,
          reason: `Standup: ${call.name}`,
        });
        emit({
          type: 'tool_finished',
          agentId: agent.id,
          tool: call.name,
          summary: result.reason || (result.result as any)?.summary,
        });
        const payload = wrapUntrustedData(
          'tool_result',
          call.name,
          JSON.stringify({ status: result.status, reason: result.reason, result: result.result || null })
        );
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: payload });
      }
    }
    if (!finalText) finalText = 'I reached my step limit for this standup turn.';

    await appendMeetingMessage({
      companyId: input.actor.companyId,
      meetingId: meeting.id,
      speakerKind: 'agent',
      agentId: agent.id,
      content: finalText,
      inputMode: input.inputMode,
    });
    spoken.push(`${agent.name}: ${finalText}`);
    emit({ type: 'agent_done', agentId: agent.id, name: agent.name, text: finalText });

    await input.runtime.recordUsage(input.actor.companyId, agent.id, {
      tokensIn,
      tokensOut,
      creditsUsed: creditsFromTokens(tokensIn, tokensOut),
      costCents: estimateCostCents(tokensIn, tokensOut),
    });
    await logAIUsage(input.actor.companyId, 'ai_coowner');
  }

  const offer = 'Would you like me to email this standup report to you?';
  await prisma.coownerMeeting.update({
    where: { id: meeting.id },
    data: { offerEmail: true },
  });
  await appendMeetingMessage({
    companyId: input.actor.companyId,
    meetingId: meeting.id,
    speakerKind: 'system',
    content: offer,
  });
  emit({ type: 'offer_email', text: offer });
  emit({ type: 'meeting_done' });
}
