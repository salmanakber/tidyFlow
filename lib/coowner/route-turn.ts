import { nameMatchScore } from './name-aliases';

export type RouteAgent = {
  id: number;
  name: string;
  role: string;
  status: string;
  permissions?: { capability: string; mode: string }[];
};

export function pickCoordinator(agents: RouteAgent[]): RouteAgent | null {
  const active = agents.filter((agent) => agent.status === 'active');
  return (
    active.find((agent) => agent.role === 'insights') ||
    active.find((agent) => agent.role === 'operations') ||
    active[0] ||
    null
  );
}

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

/** Resolve one owner utterance. The meeting caller handles kickoff and filters other speakers. */
export function resolveMeetingSpeaker(agents: RouteAgent[], text: string, floorLock: number | null): RouteAgent | null {
  const active = activeAgents(agents);
  if (!active.length) return null;

  // Compare actual positions across names and roles, without the conversational router's fuzzy aliases.
  const exactPosition = (label: string) => {
    const literal = label.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!literal) return Infinity;
    const index = text.search(new RegExp(`(?<![\\p{L}\\p{N}_])${literal}(?![\\p{L}\\p{N}_])`, 'iu'));
    return index < 0 ? Infinity : index;
  };
  let addressed: RouteAgent | null = null;
  let first = Infinity;
  for (const agent of active) {
    const alias = ROLE_ALIASES[agent.role]?.exec(text);
    const position = Math.min(
      exactPosition(agent.name),
      exactPosition(agent.role),
      alias?.index ?? Infinity,
      agent.role === 'operations' ? exactPosition('ops') : Infinity
    );
    if (position < first) {
      first = position;
      addressed = agent;
    }
  }
  if (addressed) return addressed;

  const floor = active.find((agent) => agent.id === floorLock);
  // "And today?" and "What's their status?" qualify a follow-up, not an operations handoff.
  const topic = floor ? text.replace(/\b(today|status)\b/gi, '') : text;
  const meetingHints: Record<string, RegExp> = {
    finance: /\b(billing|payments?|expenses?|refunds?)\b/i,
    dispatcher: /\b(dispatch|assignments?|reassign)\b/i,
    operations: /\b(schedule|issues?|stock|inventory|what happened today)\b/i,
    insights: /\breports?\b/i,
  };
  // Specific domains precede broad operations terms, e.g. "Which jobs are unassigned?"
  const intent = INTENT_ROLE.find(({ role, test }) => test.test(topic) || meetingHints[role]?.test(text));
  if (!intent || intent.role === floor?.role) return floor ?? pickCoordinator(active);
  return active.find((agent) => agent.role === intent.role) ?? pickCoordinator(active);
}

function tokenMatchesName(token: string, name: string): boolean {
  const left = token.toLowerCase();
  const right = name.toLowerCase();
  if (!left || !right) return false;
  if (left === right) return true;
  if (COMMON_WORDS.has(left)) return false;
  return nameMatchScore(left, right) >= 0.78;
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

type ConversationTarget =
  | { kind: 'stay' }
  | { kind: 'unavailable'; role: string }
  | { kind: 'offer'; agent: RouteAgent }
  | { kind: 'switch'; agent: RouteAgent; switchOnly: boolean };

export function mentionedAgentId(agents: RouteAgent[], text: string): number | null {
  const spoken = String(text || '').trim();
  if (!spoken) return null;
  const hits = activeAgents(agents).filter((agent) => {
    const name = agent.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!name) return false;
    return new RegExp(`(?<![\\p{L}\\p{N}_])${name}(?![\\p{L}\\p{N}_])`, 'iu').test(spoken);
  });
  return hits.length === 1 ? hits[0].id : null;
}

/** Calls require consent for inferred changes. An explicit address is already consent. */
export function conversationSwitchForBoundAgent(
  agents: RouteAgent[], currentId: number, text: string, targetAgentId?: number
): ConversationTarget {
  const active = activeAgents(agents);
  const current = active.find(row => row.id === currentId);
  if (targetAgentId != null) {
    const agent = active.find(row => row.id === targetAgentId);
    return agent ? { kind: 'switch', agent, switchOnly: true } : { kind: 'unavailable', role: '' };
  }
  if (!current || /\b(?:don['’]?t|do not|never|no need to)\s+(?:switch|transfer|connect)|^stay\b/i.test(text)) {
    return { kind: 'stay' };
  }
  const request = text.match(/\b(?:(?:switch|transfer|connect|pass|put|move|hand)(?: me| us)?(?: over| through)? (?:to|with)|(?:talk|speak) (?:to|with)|(?:bytt|skift) til|snakke med)\s+(?:(?:my|the|agent)\s+)?(.+)/i);
  const address = (request?.[1] ?? text).trim().replace(/^@/, '');
  const matches = active.flatMap(agent => {
    const name = agent.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const intro = request ? '^' : '^(?:(?:hi|hello|hey|ok|okay|ask|hei)[, ]+)?@?';
    const named = name && address.match(new RegExp(`${intro}${name}(?![\\p{L}\\p{N}_])`, 'iu'));
    const roleName = agent.role.replace(/_/g, ' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const role = address.match(new RegExp(`${intro}(?:${ROLE_ALIASES[agent.role]?.source || '(?!)'}|${roleName}\\b)`, 'i'));
    const match = named || role;
    return match ? [{ agent, length: match[0].length }] : [];
  }).sort((a, b) => b.length - a.length);
  const hit = matches[0];
  if (hit && (request || hit.agent.id !== currentId)) {
    if (matches[1]?.length === hit.length) return { kind: 'unavailable', role: '' };
    const remainder = address.slice(hit.length).replace(/^[\s,.:;!?-]+|[\s,.:;!?-]+$/g, '');
    return { kind: 'switch', agent: hit.agent, switchOnly: /^(?:(?:agent|please|now|thanks|takk)\s*)*$/i.test(remainder) };
  }
  if (request) return { kind: 'unavailable', role: '' };
  const topic = text.replace(/\b(today|status)\b/gi, '');
  const role = /\b(faktura\w*|betaling\w*|payments?|billing|expenses?|refunds?)\b/i.test(topic) ? 'finance'
    : /\b(lager|inventory|stock|supplies|issues?|jobber)\b/i.test(topic) ? 'operations'
    : INTENT_ROLE.find(row => row.test.test(topic))?.role;
  if (!role) return { kind: 'stay' };
  const capability = {
    finance: 'reports.read', insights: 'reports.read', dispatcher: 'jobs.read', hr: 'cleaners.read',
    customer_care: /bookings?/i.test(topic) ? 'bookings.read' : 'clients.read',
    operations: /supplies|inventory|stock|lager/i.test(topic) ? 'supplies.read' : /issues?/i.test(topic) ? 'issues.read' : 'jobs.read',
  }[role];
  const canRead = (row: RouteAgent) => !row.permissions || row.permissions.some(p => p.capability === capability && p.mode !== 'off');
  if (current.role === role && canRead(current)) return { kind: 'stay' };
  const agent = active.find(row => row.role === role && canRead(row)) || (!canRead(current) && active.find(canRead));
  return agent ? { kind: 'offer', agent } : { kind: 'unavailable', role };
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
    const coordinator = pickCoordinator(agents);
    return { mode: 'direct', agentIds: coordinator ? [coordinator.id] : [], modelCalls: 0 };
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

  const coordinator = pickCoordinator(agents);
  if (coordinator) {
    return { mode: 'intent', agentIds: [coordinator.id], modelCalls: 1 };
  }
  return {
    mode: 'clarify',
    agentIds: [],
    clarifyQuestion: 'No active agent can take this yet.',
    modelCalls: 0,
  };
}

export function acceptSpeaker(selectedIds: number[], speakerAgentId: number): boolean {
  return selectedIds.includes(speakerAgentId);
}

export function followUpFromAgentSpeech(agents: RouteAgent[], speakerId: number, text: string): RouteAgent | null {
  const spoken = String(text || '');
  if (!/\?/.test(spoken) && !/\b(ask|check with)\b/i.test(spoken)) return null;
  const named = namedAgents(agents, spoken).filter((agent) => agent.id !== speakerId);
  return named.length === 1 ? named[0] : null;
}
