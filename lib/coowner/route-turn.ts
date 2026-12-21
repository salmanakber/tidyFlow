export type RouteAgent = {
  id: number;
  name: string;
  role: string;
  status: string;
};

export type RouteDecision = {
  mode: 'direct' | 'role' | 'multi' | 'broadcast' | 'followup' | 'bound' | 'intent' | 'clarify' | 'ignored';
  agentIds: number[];
  clarifyQuestion?: string;
  consultRole?: string;
  switchedFromAgentId?: number;
  modelCalls: number;
};

const ROLE_ALIASES: Record<string, RegExp> = {
  finance: /\b((my |the )?finance( agent)?|billing agent|accounts agent)\b/i,
  customer_care: /\b(customer care|customer service|client care)\b/i,
  operations: /\b((my |the )?operations( agent)?|ops agent)\b/i,
  dispatcher: /\b(job manager|dispatcher)\b/i,
  insights: /\b(company insight|insights? agent)\b/i,
  hr: /\b((my |the )?hr agent|hiring agent|human resources)\b/i,
};

const INTENT_ROLE: Array<{ role: string; test: RegExp }> = [
  { role: 'finance', test: /\b(invoices?|revenue|bills?|overdue|payroll|ready to bill|money)\b/i },
  { role: 'customer_care', test: /\b(complaints?|customers?|clients?|bookings?|guests?)\b/i },
  { role: 'dispatcher', test: /\b(assign|unassigned|who is free|fill .*jobs?)\b/i },
  { role: 'hr', test: /\b(who'?s on shift|crew|cleaners?|shifts?|staff|hiring)\b/i },
  { role: 'insights', test: /\b(how is the business|overview|summary)\b/i },
  { role: 'operations', test: /\b(what'?s going on|what is going on|late|jobs?|today|supplies|status)\b/i },
];

const COMMON_WORDS = new Set([
  'a', 'about', 'all', 'an', 'and', 'any', 'are', 'ask', 'at', 'be', 'bill', 'bills', 'booking', 'bookings',
  'can', 'change', 'check', 'client', 'clients', 'could', 'customer', 'customers', 'day', 'do', 'does',
  'everyone', 'for', 'from', 'going', 'hello', 'hey', 'hi', 'how', 'i', 'in', 'invoice', 'invoices',
  'is', 'it', 'job', 'jobs', 'late', 'look', 'me', 'meeting', 'money', 'my', 'of', 'ok', 'okay', 'on',
  'open', 'or', 'our', 'please', 'revenue', 'set', 'shift', 'staff', 'status', 'stock', 'supplies',
  'supply', 'team', 'tell', 'that', 'the', 'this', 'to', 'today', 'update', 'us', 'we', 'what', 'when',
  'where', 'which', 'who', 'why', 'with', 'would', 'you', 'your',
]);

function activeAgents(agents: RouteAgent[]) {
  return agents.filter((agent) => agent.status === 'active');
}

function distance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j += 1) {
    let prev = rows[0];
    rows[0] = j;
    for (let i = 1; i <= a.length; i += 1) {
      const next = rows[i];
      rows[i] = a[i - 1] === b[j - 1] ? prev : Math.min(prev, rows[i], rows[i - 1]) + 1;
      prev = next;
    }
  }
  return rows[a.length];
}

function tokenMatchesName(token: string, name: string): boolean {
  const left = token.toLowerCase();
  const right = name.toLowerCase();
  if (!left || !right) return false;
  if (left === right) return true;
  if (COMMON_WORDS.has(left) || right.length < 4 || left.length < 4) return false;
  const allowed = right.length >= 6 ? 2 : 1;
  return Math.abs(left.length - right.length) <= allowed && distance(left, right) <= allowed;
}

export function isBroadcast(text: string): boolean {
  return /\b(everyone|all agents|all of you|each of you|the team|roll call|round table|go around)\b/i.test(
    String(text || '')
  );
}

export function namedAgents(agents: RouteAgent[], text: string): RouteAgent[] {
  const spoken = String(text || '');
  const found: RouteAgent[] = [];
  for (const agent of activeAgents(agents)) {
    const name = agent.name.trim();
    if (!name) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const direct = new RegExp(
      `(?:^|\\b)(?:@${escaped}|${escaped}\\s*[,:]|(?:hey|hi|hello|ok|okay|ask|tell|can|could)\\s+${escaped}|${escaped}\\s+(?:can|could|please|what|how|any|update|check|tell))\\b`,
      'i'
    );
    if (direct.test(spoken)) {
      found.push(agent);
      continue;
    }
    const words: string[] = spoken.toLowerCase().match(/[a-z0-9']+/g) || [];
    if (words.some((word) => tokenMatchesName(word.replace(/^@/, ''), name))) found.push(agent);
  }
  const words: string[] = spoken.toLowerCase().match(/[a-z0-9']+/g) || [];
  const position = (agent: RouteAgent) => {
    const exact = spoken.toLowerCase().indexOf(agent.name.toLowerCase());
    if (exact >= 0) return exact;
    const wordAt = words.findIndex((word) => tokenMatchesName(word.replace(/^@/, ''), agent.name));
    return wordAt < 0 ? spoken.length : wordAt;
  };
  return found.sort((a, b) => position(a) - position(b));
}

function roleAddressed(agents: RouteAgent[], text: string): RouteAgent[] {
  const spoken = String(text || '');
  const hits = activeAgents(agents).filter((agent) => ROLE_ALIASES[agent.role]?.test(spoken));
  const roles = new Set(hits.map((agent) => agent.role));
  if (roles.size !== 1) return [];
  return hits.slice(0, 1);
}

function intentAgents(agents: RouteAgent[], text: string): RouteAgent[] {
  const spoken = String(text || '');
  const roles = INTENT_ROLE.filter((row) => row.test.test(spoken)).map((row) => row.role);
  const unique = [...new Set(roles)];
  if (unique.length !== 1) return [];
  return activeAgents(agents).filter((agent) => agent.role === unique[0]).slice(0, 1);
}

export function consultRoleFor(agent: RouteAgent, text: string): string | null {
  const hits = INTENT_ROLE.filter((row) => row.test.test(String(text || ''))).map((row) => row.role);
  const unique = [...new Set(hits)];
  if (unique.length === 1 && unique[0] !== agent.role) return unique[0];
  return null;
}

function switchIfOutOfRole(agents: RouteAgent[], current: RouteAgent, text: string, mode: RouteDecision['mode']): RouteDecision {
  const consultRole = consultRoleFor(current, text);
  if (!consultRole) {
    return { mode, agentIds: [current.id], modelCalls: 1 };
  }
  const owner = activeAgents(agents).find((agent) => agent.role === consultRole);
  if (!owner || owner.id === current.id) {
    return { mode, agentIds: [current.id], consultRole, modelCalls: 1 };
  }
  return {
    mode: 'role',
    agentIds: [owner.id],
    consultRole,
    switchedFromAgentId: current.id,
    modelCalls: 1,
  };
}

export function routeOwnerTurn(input: {
  agents: RouteAgent[];
  text: string;
  speakerKind?: string;
  boundAgentId?: number | null;
  lastAgentId?: number | null;
  kickoff?: boolean;
}): RouteDecision {
  if (input.speakerKind && input.speakerKind !== 'owner') {
    return { mode: 'ignored', agentIds: [], modelCalls: 0 };
  }
  const agents = activeAgents(input.agents);
  if (!agents.length) return { mode: 'clarify', agentIds: [], clarifyQuestion: 'No active agent can take this yet.', modelCalls: 0 };
  if (input.kickoff) {
    return { mode: 'broadcast', agentIds: agents.map((agent) => agent.id), modelCalls: 0 };
  }

  const named = namedAgents(agents, input.text);
  if (named.length === 1) {
    return {
      mode: 'direct',
      agentIds: [named[0].id],
      modelCalls: 1,
    };
  }
  if (named.length > 1) {
    return { mode: 'multi', agentIds: named.map((agent) => agent.id), modelCalls: named.length };
  }

  const byRole = roleAddressed(agents, input.text);
  if (byRole.length === 1) {
    return { mode: 'role', agentIds: [byRole[0].id], modelCalls: 1 };
  }

  if (isBroadcast(input.text)) {
    return { mode: 'broadcast', agentIds: agents.map((agent) => agent.id), modelCalls: 0 };
  }

  if (input.boundAgentId && agents.some((agent) => agent.id === input.boundAgentId)) {
    const bound = agents.find((agent) => agent.id === input.boundAgentId)!;
    return switchIfOutOfRole(agents, bound, input.text, 'bound');
  }

  if (input.lastAgentId && agents.some((agent) => agent.id === input.lastAgentId)) {
    const last = agents.find((agent) => agent.id === input.lastAgentId)!;
    return switchIfOutOfRole(agents, last, input.text, 'followup');
  }

  const intent = intentAgents(agents, input.text);
  if (intent.length === 1) return { mode: 'intent', agentIds: [intent[0].id], modelCalls: 1 };

  const names = agents.slice(0, 3).map((agent) => agent.name).join(' or ');
  return {
    mode: 'clarify',
    agentIds: [],
    clarifyQuestion: `Who should take this — ${names}?`,
    modelCalls: 0,
  };
}

export function acceptSpeaker(selectedIds: number[], speakerAgentId: number): boolean {
  return selectedIds.includes(speakerAgentId);
}
