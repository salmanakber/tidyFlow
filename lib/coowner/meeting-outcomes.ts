import { looksLikePromptInjection } from './untrusted';

export type MeetingDecision = {
  text: string;
  role?: string;
};

export type MeetingActionItem = {
  title: string;
  role: string;
  dueHint?: string;
};

const ROLE_WORDS: Array<{ role: string; test: RegExp }> = [
  { role: 'dispatcher', test: /\b(job manager|dispatcher|assign)\b/i },
  { role: 'finance', test: /\b(finance|invoice|billing)\b/i },
  { role: 'customer_care', test: /\b(customer care|complaint|booking)\b/i },
  { role: 'hr', test: /\b(hr|hiring|staffing|crew)\b/i },
  { role: 'insights', test: /\b(insight|report)\b/i },
  { role: 'operations', test: /\b(operations|ops)\b/i },
];

function roleFromText(text: string): string {
  return ROLE_WORDS.find((row) => row.test.test(text))?.role || 'operations';
}

export function extractMeetingOutcomes(
  messages: Array<{ speakerKind: string; content: string }>
): { summary: string; decisions: MeetingDecision[]; actionItems: MeetingActionItem[] } {
  const ownerLines = messages
    .filter((row) => row.speakerKind === 'owner')
    .map((row) => row.content.trim())
    .filter(Boolean);
  const decisions: MeetingDecision[] = [];
  const actionItems: MeetingActionItem[] = [];

  for (const line of ownerLines) {
    if (looksLikePromptInjection(line)) continue;
    if (/\b(approve|approved|go ahead|do it|yes, assign|please assign)\b/i.test(line)) {
      decisions.push({ text: line.slice(0, 280), role: roleFromText(line) });
    }
    if (/\b(follow up|make sure|assign|remind|check|please)\b/i.test(line) && line.length > 12) {
      actionItems.push({
        title: line.slice(0, 180),
        role: roleFromText(line),
        dueHint: /\btomorrow\b/i.test(line) ? 'tomorrow' : undefined,
      });
    }
  }

  const uniqueActions = actionItems.filter(
    (item, index) => actionItems.findIndex((row) => row.title === item.title) === index
  );
  const summaryParts = [
    ownerLines.length ? `The owner spoke ${ownerLines.length} time${ownerLines.length === 1 ? '' : 's'}.` : 'The owner did not leave spoken decisions.',
    decisions.length ? `Decisions recorded: ${decisions.length}.` : 'No explicit owner decision was recorded.',
    uniqueActions.length ? `Follow-up items: ${uniqueActions.length}.` : 'No new follow-up items were assigned.',
  ];

  return {
    summary: summaryParts.join(' '),
    decisions: decisions.slice(0, 8),
    actionItems: uniqueActions.slice(0, 8),
  };
}
