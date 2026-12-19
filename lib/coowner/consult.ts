import { getRoleTemplate } from './roles';
import type { RouteAgent } from './route-turn';

const consultLog: Array<{ fromAgentId: number; toAgentId: number; question: string }> = [];

export function resetConsultLogForTests() {
  consultLog.length = 0;
}

export function consultLogForTests() {
  return consultLog.slice();
}

export function consultAgent(input: {
  from: RouteAgent;
  agents: RouteAgent[];
  role: string;
  question: string;
  facts?: string | null;
}): { toAgentId: number; facts: string; postedByConsultedAgent: false } | null {
  const target = input.agents.find((agent) => agent.status === 'active' && agent.role === input.role && agent.id !== input.from.id);
  if (!target) return null;
  consultLog.push({ fromAgentId: input.from.id, toAgentId: target.id, question: input.question });
  const label = getRoleTemplate(target.role).label;
  const facts = String(input.facts || '').trim() || `${label} has no cached facts for that question yet.`;
  return {
    toAgentId: target.id,
    facts: facts.slice(0, 600),
    postedByConsultedAgent: false,
  };
}
