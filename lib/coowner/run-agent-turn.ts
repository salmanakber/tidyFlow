import prisma from '@/lib/prisma';
import { logAIUsage } from '@/lib/subscription';
import { creditsFromTokens, estimateCostCents } from './budget';
import { executeTool } from './execute-tool';
import { createCoownerLlmAdapter, type LlmAdapter, type LlmMessage } from './llm-adapter';
import { getCoownerPlatformSettings, type CoownerPlatformSettings } from './platform-settings';
import { buildSystemPrompt, toolsAvailableNow, trimHistory } from './prompt';
import { friendlyTurnLimits, toolCallKey } from './credit-guard';
import { wrapUntrustedData } from './untrusted';
import type { CoownerRuntime } from './runtime';
import type { CoownerActor } from './types';
import { appendMessage, getAgentForCompany, getConversation, listMessages } from './conversations';

export type AgentStreamEvent =
  | { type: 'token'; text: string }
  | { type: 'tool_started'; tool: string; actionId?: number }
  | { type: 'tool_finished'; tool: string; summary?: string; actionId?: number }
  | { type: 'approval_required'; approvalId?: number; actionId?: number; tool: string; reason?: string }
  | { type: 'presence'; state: 'idle' | 'thinking' | 'acting' | 'waiting' }
  | { type: 'message_done'; text: string }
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
  inputMode?: string;
}): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
  const emit = (event: AgentStreamEvent) => input.onEvent?.(event);
  const settings = input.settings || (await getCoownerPlatformSettings());
  const conversation = await getConversation(
    input.actor.companyId,
    input.conversationId,
    input.actor.userId
  );
  if (!conversation) {
    emit({ type: 'error', message: 'Conversation not found' });
    throw new Error('Conversation not found');
  }

  const agentRow = await getAgentForCompany(input.actor.companyId, conversation.agentId);
  if (!agentRow) throw new Error('Agent not found in this company');

  const agent = await input.runtime.getAgent(input.actor.companyId, agentRow.id);
  if (!agent) throw new Error('Agent not found in this company');

  const [permissions, budget, company, adminConfig] = await Promise.all([
    input.runtime.getPermissions(input.actor.companyId, agent.id),
    input.runtime.getBudget(input.actor.companyId, agent),
    prisma.company.findUnique({
      where: { id: input.actor.companyId },
      select: { name: true },
    }),
    prisma.adminConfiguration.findUnique({
      where: { companyId: input.actor.companyId },
      select: { timezone: true },
    }),
  ]);

  if (!input.skipUserPersist) {
    await appendMessage({
      companyId: input.actor.companyId,
      conversationId: conversation.id,
      role: 'user',
      content: input.userText,
      inputMode: input.inputMode,
    });
  }

  const history = await listMessages(input.actor.companyId, conversation.id);
  const trimmed = trimHistory(
    history.map((m) => ({ role: m.role, content: m.content })),
    settings.historyMessages
  );

  const tools = toolsAvailableNow({
    role: String(agent.role),
    permissions,
    readOnly: budget.exceeded,
  });

  const messages: LlmMessage[] = [
    {
      role: 'system',
      content: buildSystemPrompt({
        companyName: company?.name || 'your company',
        agentName: agent.name,
        role: String(agent.role),
        tone: agentRow.tone || 'professional',
        timezone: adminConfig?.timezone || 'UTC',
        toolNames: tools.map((t) => t.name),
        readOnly: budget.exceeded,
        rolePrompt: agentRow.rolePrompt,
        inputMode: input.inputMode,
      }) + `\n${friendlyTurnLimits({ settings, budget, voice: input.inputMode === 'voice' }).note}`,
    },
  ];
  if (trimmed.summary) {
    messages.push({
      role: 'system',
      content: `Earlier conversation summary:\n${trimmed.summary}`,
    });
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
  emit({ type: 'presence', state: 'thinking' });

  for (let i = 0; i < limits.maxIterations; i++) {
    const turn = await adapter.complete({
      messages,
      tools,
      modelTier: limits.forceLite || agentRow.modelTier !== 'pro' ? 'lite' : 'pro',
      maxTokens: limits.maxTokens,
      onToken: (token) => emit({ type: 'token', text: token }),
    });
    tokensIn += turn.tokensIn;
    tokensOut += turn.tokensOut;

    if (!turn.toolCalls.length) {
      finalText = turn.text || 'Done.';
      break;
    }

    messages.push({
      role: 'assistant',
      content: turn.text || '',
      toolCalls: turn.toolCalls,
    });
    emit({ type: 'presence', state: 'acting' });

    let waiting = false;
    for (const call of turn.toolCalls) {
      const key = toolCallKey(call.name, call.args);
      if (seenTools.has(key)) {
        const payload = wrapUntrustedData(
          'tool_result',
          call.name,
          JSON.stringify({ status: 'skipped', reason: 'Already used this result in this turn.' })
        );
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: payload });
        continue;
      }
      seenTools.add(key);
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
          summary: result.reason || (result.result as any)?.summary,
          actionId: result.actionId,
        });
      }

      const payload = wrapUntrustedData(
        'tool_result',
        call.name,
        JSON.stringify({
          status: result.status,
          reason: result.reason,
          result: result.result || null,
        })
      );
      messages.push({
        role: 'tool',
        toolCallId: call.id,
        name: call.name,
        content: payload,
      });
      await appendMessage({
        companyId: input.actor.companyId,
        conversationId: conversation.id,
        role: 'tool',
        content: payload,
        metadata: { tool: call.name, actionId: result.actionId, approvalId: result.approvalId },
      });
    }

    if (waiting) {
      emit({ type: 'presence', state: 'waiting' });
      finalText =
        turn.text ||
        'I need your approval before I continue. Use Approve or Decline on the card.';
      break;
    }
  }

  if (!finalText) {
    finalText = 'I reached my step limit for this turn. Ask me to continue if you want more.';
  }

  await appendMessage({
    companyId: input.actor.companyId,
    conversationId: conversation.id,
    role: 'assistant',
    content: finalText,
    tokensIn,
    tokensOut,
  });

  const creditsUsed = creditsFromTokens(tokensIn, tokensOut);
  const costCents = estimateCostCents(tokensIn, tokensOut);
  await input.runtime.recordUsage(input.actor.companyId, agent.id, {
    tokensIn,
    tokensOut,
    creditsUsed,
    costCents,
  });
  await logAIUsage(input.actor.companyId, 'ai_coowner');

  emit({ type: 'presence', state: 'idle' });
  emit({ type: 'message_done', text: finalText });
  return { text: finalText, tokensIn, tokensOut };
}
