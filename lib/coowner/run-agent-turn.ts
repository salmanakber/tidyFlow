import prisma from '@/lib/prisma';
import { logAIUsage } from '@/lib/subscription';
import { creditsFromTokens, estimateCostCents } from './budget';
import { executeTool } from './execute-tool';
import { createCoownerLlmAdapter, type LlmAdapter, type LlmMessage } from './llm-adapter';
import { getCoownerPlatformSettings, type CoownerPlatformSettings } from './platform-settings';
import { buildSystemPrompt, toolsAvailableNow, trimHistory } from './prompt';
import { friendlyTurnLimits, toolCallKey, turnOutputBudgetReached } from './credit-guard';
import { compactToolResult, toolsForIntent } from './turn-guard';
import { conversationSwitchForBoundAgent } from './route-turn';
import {
  agreesToAgentSwitch,
  declinesAgentSwitch,
  pendingSwitchFrom,
  switchStayText,
  switchUnavailableText,
} from './agent-switch';
import { getRoleTemplate, hasAssignedRole } from './roles';
import { noRoleReply, outOfRoleReply, requestOutsideAssignedRole, teammateForRequestedRole } from './role-scope';
import { isIgnorableSpeech } from './speech-filter';
import { getTool } from './registry';
import { logVoiceTurnStep, startVoiceTurnTiming } from './voice-timing';
import { detectFastPath, fastPathReply } from './fast-path';
import { getCachedBriefing, type BriefingStats } from './briefing';
import { getOrCreateCompanyGuardrails } from './company-settings';
import { memoryPrompt } from './memory-store';
import { companyLocalClock } from './time';
import { wrapUntrustedData } from './untrusted';
import type { CoownerRuntime } from './runtime';
import type { CoownerActor } from './types';
import { appendMessage, getAgentForCompany, getConversation, listMessages, retargetConversation } from './conversations';
import { usesEnglishVoice } from './languages';
import { throwIfAborted } from './abort';

export type AgentStreamEvent =
  | { type: 'token'; text: string }
  | { type: 'tool_started'; tool: string; actionId?: number }
  | { type: 'tool_finished'; tool: string; summary?: string; actionId?: number }
  | { type: 'approval_required'; approvalId?: number; actionId?: number; tool: string; reason?: string }
  | { type: 'presence'; state: 'idle' | 'thinking' | 'acting' | 'waiting' }
  | { type: 'agent_switched'; agentId: number; name: string; roleLabel: string }
  | {
      type: 'message_done';
      text: string;
      speaker_agent_id: number;
      switched_agent_id?: number;
      switch_offer_agent_id?: number;
    }
  | { type: 'error'; message: string };

export async function runAgentTurn(input: {
  runtime: CoownerRuntime;
  actor: CoownerActor;
  conversationId: number;
  userText: string;
  adapter?: LlmAdapter;
  settings?: CoownerPlatformSettings;
  onEvent?: (event: AgentStreamEvent) => void;
  skipUserPersist?: boolean;
  surface?: 'call' | 'chat';
  targetAgentId?: number;
  inputMode?: string;
  signal?: AbortSignal;
}): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
  const emit = (event: AgentStreamEvent) => {
    if (input.signal?.aborted) return;
    input.onEvent?.(event);
  };
  throwIfAborted(input.signal);
  const timing = startVoiceTurnTiming(`call:${input.conversationId}:${Date.now()}`);
  const settings = input.settings || (await getCoownerPlatformSettings());
  const conversation = await getConversation(input.actor.companyId, input.conversationId, input.actor.userId);
  if (!conversation) {
    emit({ type: 'error', message: 'Conversation not found' });
    throw new Error('Conversation not found');
  }

  const { companyId, userId } = input.actor;
  const [teammates, history] = await Promise.all([
    prisma.coownerAgent.findMany({
      where: { companyId, status: 'active', name: { not: 'TidyFlow MCP' } },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        name: true,
        role: true,
        status: true,
        permissions: { where: { companyId }, select: { capability: true, mode: true } },
      },
    }),
    listMessages(companyId, conversation.id, 14),
  ]);
  const current = teammates.find((row) => row.id === conversation.agentId);
  if (!current) throw new Error('This agent is no longer active.');

  const route = conversationSwitchForBoundAgent(teammates, current.id, input.userText, input.targetAgentId);
  const pending = history.at(-1)?.role === 'assistant' ? pendingSwitchFrom(history) : null;
  const accepted = Boolean(
    pending &&
      ((route.kind === 'switch' && route.agent.id === pending.agentId) ||
        (route.kind === 'stay' && agreesToAgentSwitch(input.userText)))
  );
  const question = accepted && pending ? pending.question || input.userText : input.userText;
  const target =
    accepted && pending
      ? teammates.find((row) => row.id === pending.agentId)
      : route.kind === 'switch' || route.kind === 'offer'
        ? route.agent
        : route.kind === 'unavailable' && route.role
          ? teammates.find((row) => row.id === teammateForRequestedRole(route.role, teammates)?.id) || current
          : current;
  const switched = target && target.id !== current.id ? target.id : undefined;
  const speaker = target || current;

  const finish = async (text: string, offerId?: number) => {
    throwIfAborted(input.signal);
    await userPersist;
    await appendMessage({
      companyId,
      conversationId: conversation.id,
      role: 'assistant',
      content: text,
      inputMode: input.inputMode,
      metadata: {
        speakerAgentId: speaker.id,
        ...(offerId ? { pendingSwitchAgentId: offerId, pendingQuestion: question } : {}),
      },
    });
    if (text) emit({ type: 'token', text });
    emit({
      type: 'message_done',
      text,
      speaker_agent_id: speaker.id,
      switched_agent_id: switched,
      switch_offer_agent_id: offerId,
    });
    return { text, tokensIn: 0, tokensOut: 0 };
  };

  const userPersist = input.skipUserPersist
    ? Promise.resolve()
    : appendMessage({
        companyId,
        conversationId: conversation.id,
        role: 'user',
        content: input.userText,
        inputMode: input.inputMode,
      });

  if (isIgnorableSpeech(input.userText)) {
    await userPersist;
    return { text: '', tokensIn: 0, tokensOut: 0 };
  }

  if (!target || (route.kind === 'unavailable' && !route.role)) {
    return finish('I couldn’t identify one active teammate. Please select the agent you want.');
  }
  if (pending && route.kind === 'stay' && declinesAgentSwitch(input.userText)) {
    return finish(switchStayText(current.name));
  }
  if (route.kind === 'unavailable' && route.role) {
    const handler = teammateForRequestedRole(route.role, teammates);
    const next = handler?.id ? teammates.find((row) => row.id === handler.id) : null;
    if (!next) {
      return finish(switchUnavailableText(current.name, getRoleTemplate(route.role).label));
    }
  }
  if (switched) {
    throwIfAborted(input.signal);
    await retargetConversation({ companyId, userId, conversationId: conversation.id, agentId: switched });
    emit({
      type: 'agent_switched',
      agentId: switched,
      name: speaker.name,
      roleLabel: getRoleTemplate(speaker.role).label,
    });
  }
  if (route.kind === 'switch' && route.switchOnly && !accepted) {
    return finish(`${speaker.name} here. How can I help?`);
  }

  emit({ type: 'presence', state: 'thinking' });
  const [agentRow, agent] = await Promise.all([
    getAgentForCompany(companyId, speaker.id),
    input.runtime.getAgent(companyId, speaker.id),
  ]);
  if (!agent || agentRow?.status !== 'active') throw new Error('Agent not found in this company');
  if (!hasAssignedRole(String(agent.role))) {
    await userPersist;
    return finish(noRoleReply());
  }
  const outside = requestOutsideAssignedRole({
    agent: { id: agent.id, name: agent.name, role: String(agent.role) },
    text: question,
    teammates,
  });
  if (outside.outside) {
    const handler = teammateForRequestedRole(outside.requestedRole, teammates);
    if (handler?.id && handler.id !== agent.id) {
      throwIfAborted(input.signal);
      await userPersist;
      await retargetConversation({ companyId, userId, conversationId: conversation.id, agentId: handler.id });
      emit({
        type: 'agent_switched',
        agentId: handler.id,
        name: handler.name,
        roleLabel: getRoleTemplate(handler.role).label,
      });
      return runAgentTurn({
        ...input,
        skipUserPersist: true,
        targetAgentId: handler.id,
        userText: question,
      });
    }
    await userPersist;
    return finish(outOfRoleReply({
      agentName: agent.name,
      agentRole: String(agent.role),
      requestedRole: outside.requestedRole,
      teammates,
    }));
  }

  const [permissions, budget, company, adminConfig, memoryNote] = await Promise.all([
    input.runtime.getPermissions(companyId, agent.id),
    input.runtime.getBudget(companyId, agent),
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true } }),
    prisma.adminConfiguration.findUnique({ where: { companyId }, select: { timezone: true } }),
    memoryPrompt(companyId, String(agent.role)).catch(() => ''),
  ]);

  const fastRole = ['operations', 'insights', 'dispatcher'].includes(String(agent.role));
  const fast = usesEnglishVoice(agentRow.voiceLanguage) && fastRole ? detectFastPath(question) : null;
  if (fast) {
    const guardrails = await getOrCreateCompanyGuardrails(companyId);
    const clock = companyLocalClock(guardrails.timezone);
    const cached = await getCachedBriefing(companyId, clock.dateKey);
    const text = fastPathReply(fast, (cached?.summary || null) as BriefingStats | null, agent.name);
    await appendMessage({
      companyId,
      conversationId: conversation.id,
      role: 'assistant',
      content: text,
      inputMode: input.inputMode,
      tokensIn: 0,
      tokensOut: 0,
      metadata: { speakerAgentId: agent.id },
    });
    if (text) emit({ type: 'token', text });
    emit({ type: 'message_done', text, speaker_agent_id: agent.id, switched_agent_id: switched });
    return { text, tokensIn: 0, tokensOut: 0 };
  }

  const prior = history.map((message) => ({ role: message.role, content: message.content }));
  if (accepted) prior.push({ role: 'user', content: question });
  else prior.push({ role: 'user', content: input.userText });
  const trimmed = trimHistory(prior, 6);

  const tools = toolsForIntent(
    question,
    toolsAvailableNow({
      role: String(agent.role),
      permissions,
      readOnly: budget.exceeded,
    })
  );

  const messages: LlmMessage[] = [
    {
      role: 'system',
      content:
        buildSystemPrompt({
          companyName: company?.name || 'your company',
          agentName: agent.name,
          role: String(agent.role),
          tone: agentRow.tone || 'friendly',
          timezone: adminConfig?.timezone || 'UTC',
          toolNames: tools.map((tool) => tool.name),
          readOnly: budget.exceeded,
          rolePrompt: agentRow.rolePrompt,
          inputMode: input.inputMode,
          language: agentRow.voiceLanguage,
          memoryNote,
        }) + `\n${friendlyTurnLimits({ settings, budget, voice: input.inputMode === 'voice' }).note}`,
    },
  ];
  if (trimmed.summary) {
    messages.push({ role: 'system', content: `Earlier conversation summary:\n${trimmed.summary}` });
  }
  for (const message of trimmed.recent) {
    if (message.role === 'user' || message.role === 'assistant') {
      messages.push({ role: message.role, content: message.content });
    }
  }

  const adapter = input.adapter || createCoownerLlmAdapter(settings);
  const limits = friendlyTurnLimits({ settings, budget, voice: input.inputMode === 'voice' });
  let tokensIn = 0;
  let tokensOut = 0;
  let finalText = '';
  const seenTools = new Set<string>();

  for (let i = 0; i < limits.maxIterations; i++) {
    throwIfAborted(input.signal);
    const turn = await adapter.complete({
      messages,
      tools,
      modelTier: limits.forceLite || agentRow.modelTier !== 'pro' ? 'lite' : 'pro',
      maxTokens: limits.maxTokens,
      onToken: (token) => {
        logVoiceTurnStep(timing, 'gemini_first_token');
        emit({ type: 'token', text: token });
      },
      signal: input.signal,
      purpose: input.inputMode === 'voice' || input.surface === 'call' ? 'voice' : 'chat',
    });
    throwIfAborted(input.signal);
    tokensIn += turn.tokensIn;
    tokensOut += turn.tokensOut;

    if (!turn.toolCalls.length) {
      finalText = turn.text || 'Done.';
      break;
    }

    messages.push({ role: 'assistant', content: turn.text || '', toolCalls: turn.toolCalls });
    emit({ type: 'presence', state: 'acting' });

    let waiting = false;
    if (input.inputMode === 'voice' || input.surface === 'call') {
      emit({ type: 'token', text: 'Let me check. ' });
    }
    const prepared = turn.toolCalls.map((call) => {
      const key = toolCallKey(call.name, call.args);
      const duplicate = seenTools.has(key);
      if (!duplicate) seenTools.add(key);
      return { call, duplicate };
    });
    const runCall = async (call: (typeof turn.toolCalls)[number]) => {
      throwIfAborted(input.signal);
      emit({ type: 'tool_started', tool: call.name });
      const result = await executeTool({
        runtime: input.runtime,
        actor: input.actor,
        agentId: agent.id,
        toolName: call.name,
        args: call.args,
        conversationId: conversation.id,
        reason: `Requested during chat: ${call.name}`,
      });
      if (result.status === 'awaiting_approval') {
        waiting = true;
        emit({
          type: 'approval_required',
          approvalId: result.approvalId,
          actionId: result.actionId,
          tool: call.name,
          reason: result.reason,
        });
      } else {
        emit({
          type: 'tool_finished',
          tool: call.name,
          summary: result.reason || (result.result as { summary?: string } | null)?.summary,
          actionId: result.actionId,
        });
      }
      const payload = wrapUntrustedData(
        'tool_result',
        call.name,
        JSON.stringify({
          status: result.status,
          reason: result.reason,
          result: compactToolResult(result.result || null),
        })
      );
      return { call, result, payload };
    };
    const reads = prepared.filter((row) => !row.duplicate && getTool(row.call.name)?.risk === 'read');
    const writes = prepared.filter((row) => !row.duplicate && getTool(row.call.name)?.risk !== 'read');
    const readResults = await Promise.all(reads.map((row) => runCall(row.call)));
    const writeResults = [];
    for (const row of writes) writeResults.push(await runCall(row.call));
    const completed = new Map([...readResults, ...writeResults].map((row) => [row.call.id, row]));
    for (const row of prepared) {
      if (row.duplicate) {
        messages.push({
          role: 'tool',
          toolCallId: row.call.id,
          name: row.call.name,
          content: wrapUntrustedData(
            'tool_result',
            row.call.name,
            JSON.stringify({ status: 'skipped', reason: 'Already used this result in this turn.' })
          ),
        });
        continue;
      }
      const done = completed.get(row.call.id);
      if (!done) continue;
      messages.push({ role: 'tool', toolCallId: row.call.id, name: row.call.name, content: done.payload });
      void appendMessage({
        companyId,
        conversationId: conversation.id,
        role: 'tool',
        content: done.payload,
        metadata: { tool: row.call.name, actionId: done.result.actionId, approvalId: done.result.approvalId, speakerAgentId: agent.id },
      });
    }

    if (waiting) {
      emit({ type: 'presence', state: 'waiting' });
      finalText = turn.text || 'I need your approval before I continue. Use Approve or Decline on the card.';
      break;
    }
    if (turnOutputBudgetReached(tokensOut, limits.maxTokens, i + 1) && i + 1 >= limits.maxIterations) {
      break;
    }
  }

  if (!finalText) {
    const close = await adapter.complete({
      messages: [
        ...messages,
        {
          role: 'user',
          content: 'Finish this turn now. Say what you already did or found, in one to three short sentences. Do not call another tool.',
        },
      ],
      tools: [],
      modelTier: 'lite',
      maxTokens: Math.min(limits.maxTokens, 280),
      signal: input.signal,
      purpose: input.inputMode === 'voice' || input.surface === 'call' ? 'voice' : 'chat',
    });
    tokensIn += close.tokensIn;
    tokensOut += close.tokensOut;
    finalText = close.text || 'I finished the requested check. Ask me if you want the next step.';
  }

  throwIfAborted(input.signal);
  await userPersist;
  void appendMessage({
    companyId,
    conversationId: conversation.id,
    role: 'assistant',
    content: finalText,
    inputMode: input.inputMode,
    tokensIn,
    tokensOut,
    metadata: { speakerAgentId: agent.id },
  });

  const creditsUsed = creditsFromTokens(tokensIn, tokensOut);
  const costCents = estimateCostCents(tokensIn, tokensOut);
  await input.runtime.recordUsage(companyId, agent.id, { tokensIn, tokensOut, creditsUsed, costCents });
  await logAIUsage(companyId, 'ai_coowner');

  emit({ type: 'presence', state: 'idle' });
  console.info('[AI Workforce] turn', { companyId, agentId: agent.id, tokensIn, tokensOut, creditsUsed, costCents });
  emit({ type: 'message_done', text: finalText, speaker_agent_id: agent.id, switched_agent_id: switched });
  return { text: finalText, tokensIn, tokensOut };
}
