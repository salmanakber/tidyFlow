import type { BriefingStats } from './briefing';

export type FastPathIntent =
  | 'status'
  | 'late'
  | 'revenue'
  | 'bill'
  | 'supplies'
  | 'shift';

export function detectFastPath(text: string): FastPathIntent | null {
  const spoken = String(text || '').trim();
  if (!spoken) return null;
  if (/\b(update|change|set|restock|add|fix|assign|mark|resolve|delete|reorder|increase|decrease|edit|write)\b/i.test(spoken)) {
    return null;
  }
  if (/\b(what'?s going on|what is going on|status|how are things|quick update)\b/i.test(spoken)) return 'status';
  if (/\b(late jobs?|what(?:'s| is) late|running late)\b/i.test(spoken)) return 'late';
  if (/\b(revenue today|today'?s revenue|how much (did we|have we) (make|made))\b/i.test(spoken)) return 'revenue';
  if (/\b(ready to bill|to bill|unbilled)\b/i.test(spoken)) return 'bill';
  if (/\b(supplies|stock|low supply)\b/i.test(spoken)) return 'supplies';
  if (/\b(who'?s on shift|who is on shift|on shift)\b/i.test(spoken)) return 'shift';
  return null;
}

export function fastPathReply(intent: FastPathIntent, stats: BriefingStats | null, agentName: string): string {
  if (!stats) {
    return `${agentName} here. I don't have today's cached briefing yet, so I can't give those numbers. I'll recheck after the next briefing run.`;
  }
  if (intent === 'late') return `${stats.late} jobs look late today. ${stats.unassigned} are still unassigned.`;
  if (intent === 'revenue') return `Paid revenue on file is ${Math.round(stats.revenuePaidCents / 100)}.`;
  if (intent === 'bill') return `${stats.completed} jobs are completed today. I can only confirm billing from the invoice records, and ${stats.completed} finished jobs are the ones to review.`;
  if (intent === 'supplies') return `${stats.lowSupplies} supplies are low.`;
  if (intent === 'shift') return `${stats.inProgress} jobs are in progress, which is the closest shift picture I have from the cached briefing.`;
  return [
    `Today has ${stats.jobsToday} jobs: ${stats.completed} done, ${stats.inProgress} in progress.`,
    `${stats.late} look late and ${stats.unassigned} are unassigned.`,
    `${stats.openIssues} issues are open and ${stats.lowSupplies} supplies are low.`,
  ].join(' ');
}

export function rollCallCard(agentName: string, roleLabel: string, stats: BriefingStats | null): string {
  if (!stats) return `${agentName}, ${roleLabel}: no cached briefing yet.`;
  if (/finance/i.test(roleLabel)) return `${agentName}: paid revenue ${Math.round(stats.revenuePaidCents / 100)}.`;
  if (/customer/i.test(roleLabel)) return `${agentName}: ${stats.openIssues} open issues.`;
  if (/hiring|hr/i.test(roleLabel)) return `${agentName}: ${stats.inProgress} jobs in progress.`;
  return `${agentName}: ${stats.late} late, ${stats.unassigned} unassigned.`;
}
