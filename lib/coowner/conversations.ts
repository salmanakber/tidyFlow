import prisma from '@/lib/prisma';
import { requireCompanyId, scopedIdWhere } from './scope';

export async function listAgents(companyId: number) {
  return prisma.coownerAgent.findMany({
    where: { companyId: requireCompanyId(companyId), status: { not: 'archived' } },
    orderBy: { id: 'asc' },
  });
}

export async function getAgentForCompany(companyId: number, agentId: number) {
  return prisma.coownerAgent.findFirst({
    where: scopedIdWhere(companyId, agentId),
  });
}

export async function createConversation(input: {
  companyId: number;
  agentId: number;
  userId: number;
  title?: string;
}) {
  const agent = await getAgentForCompany(input.companyId, input.agentId);
  if (!agent) throw new Error('Agent not found in this company');
  return prisma.coownerConversation.create({
    data: {
      companyId: requireCompanyId(input.companyId),
      agentId: agent.id,
      userId: input.userId,
      channel: 'chat',
      title: input.title || `Chat with ${agent.name}`,
    },
  });
}

export async function getConversation(companyId: number, conversationId: number, userId: number) {
  return prisma.coownerConversation.findFirst({
    where: {
      ...scopedIdWhere(companyId, conversationId),
      userId,
    },
  });
}

export async function retargetConversation(input: {
  companyId: number;
  conversationId: number;
  userId: number;
  agentId: number;
}) {
  const conversation = await getConversation(input.companyId, input.conversationId, input.userId);
  if (!conversation) throw new Error('Conversation not found');
  const agent = await getAgentForCompany(input.companyId, input.agentId);
  if (!agent || agent.status !== 'active') throw new Error('Agent not found in this company');
  return prisma.coownerConversation.update({
    where: { id: conversation.id },
    data: {
      agentId: agent.id,
      title: `Chat with ${agent.name}`,
    },
  });
}

export async function listMessages(companyId: number, conversationId: number, recent?: number) {
  const rows = await prisma.coownerMessage.findMany({
    where: { companyId: requireCompanyId(companyId), conversationId },
    orderBy: { id: recent ? 'desc' : 'asc' },
    take: recent,
  });
  return recent ? rows.reverse() : rows;
}

export async function appendMessage(input: {
  companyId: number;
  conversationId: number;
  role: string;
  content: string;
  metadata?: Record<string, unknown>;
  tokensIn?: number;
  tokensOut?: number;
  inputMode?: string;
}) {
  return prisma.coownerMessage.create({
    data: {
      companyId: requireCompanyId(input.companyId),
      conversationId: input.conversationId,
      role: input.role,
      content: input.content,
      metadata: (input.metadata as object) ?? undefined,
      inputMode: input.inputMode === 'voice' ? 'voice' : 'text',
      tokensIn: input.tokensIn || 0,
      tokensOut: input.tokensOut || 0,
    },
  });
}
