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
  const spoken = messages
    .filter((row) => row.speakerKind === 'owner' || row.speakerKind === 'agent')
    .map((row) => row.content.trim())
    .filter(Boolean);
  const ownerAsked = ownerLines.some((line) => line.length > 12 && !/^(thanks|thank you|ok|okay|yes|no|joined the meeting)\.?$/i.test(line));
  const shortCheckIn = !ownerAsked && decisions.length === 0 && uniqueActions.length === 0;
  const keyPoints = [
    ...ownerLines.filter((line) => line.length > 12),
    ...messages
      .filter((row) => row.speakerKind === 'agent')
      .map((row) => row.content.trim())
      .filter((line) => line.length > 18 && !/opening the meeting/i.test(line)),
  ]
    .slice(0, 2)
    .map((line) => line.slice(0, 140));
  const summary = shortCheckIn
    ? 'Short check-in, no decisions'
    : [
        keyPoints.length ? keyPoints.join(' ') : spoken.slice(0, 2).join(' '),
        decisions.length ? `Decisions: ${decisions.map((row) => row.text).slice(0, 2).join(' ')}` : '',
        uniqueActions.length ? `Follow-ups: ${uniqueActions.map((row) => row.title).slice(0, 2).join('; ')}` : '',
      ]
        .filter(Boolean)
        .join(' ');

  return {
    summary,
    decisions: decisions.slice(0, 8),
    actionItems: uniqueActions.slice(0, 8),
  };
}
