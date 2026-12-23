export type SwitchMessage = {
  role: string;
  content: string;
  metadata?: unknown;
};

export type PendingAgentSwitch = {
  agentId: number;
  question: string;
};

function spokenKey(text: string) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ');
}

export function agreesToAgentSwitch(text: string): boolean {
  const spoken = spokenKey(text);
  if (!spoken) return false;
  if (/^(no|nope|nah|stay|don't|do not|keep)\b/.test(spoken)) return false;
  return /^(yes|yeah|yep|sure|ok|okay|please|go ahead|switch|switch me|switch over|yes please|yes switch|please switch|do it|please do)(\b|$)/.test(
    spoken
  );
}

export function declinesAgentSwitch(text: string): boolean {
  const spoken = spokenKey(text);
  if (!spoken) return false;
  return /^(no|nope|nah|stay|don't switch|do not switch|keep (this|the same) agent|stay with you)\b/.test(spoken);
}

export function pendingSwitchFrom(messages: SwitchMessage[]): PendingAgentSwitch | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const row = messages[index];
    if (row.role === 'user' || row.role === 'tool') continue;
    if (row.role !== 'assistant') continue;
    const meta = row.metadata && typeof row.metadata === 'object' ? (row.metadata as Record<string, unknown>) : null;
    const agentId = Number(meta?.pendingSwitchAgentId || 0);
    if (!agentId) return null;
    return {
      agentId,
      question: String(meta?.pendingQuestion || '').trim(),
    };
  }
  return null;
}

export function switchOfferText(fromName: string, toName: string, roleLabel: string) {
  return `${fromName} here. I can't take that from this role. ${toName} handles ${roleLabel}. Should I switch you over?`;
}

export function switchStayText(name: string) {
  return `${name} here. I'll stay on this call.`;
}

export function switchUnavailableText(name: string, roleLabel: string) {
  return `${name} here. I can't take that from this role, and no ${roleLabel} teammate is available yet.`;
}

export function collapseRepeatedSpeech(text: string): string {
  const spoken = String(text || '').trim();
  if (!spoken) return '';
  const sentences = spoken
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (sentences.length < 2) return spoken;
  const kept: string[] = [];
  for (const sentence of sentences) {
    const previous = kept[kept.length - 1];
    if (previous && spokenKey(previous) === spokenKey(sentence)) continue;
    kept.push(sentence);
  }
  if (kept.length === 2 && spokenKey(kept[0]) === spokenKey(kept[1])) return kept[0];
  const half = Math.floor(kept.length / 2);
  if (kept.length >= 2 && kept.length % 2 === 0) {
    const left = kept.slice(0, half).map(spokenKey).join(' ');
    const right = kept.slice(half).map(spokenKey).join(' ');
    if (left && left === right) return kept.slice(0, half).join(' ');
  }
  return kept.join(' ');
}
