export const PRODUCT_FEEDBACK_TOPICS = [
  { id: 'tidyflow', label: 'TidyFlow overall' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'bookings', label: 'Bookings' },
  { id: 'properties', label: 'Properties' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'agents', label: 'AI Workforce' },
] as const;

export type ProductFeedbackTopic = (typeof PRODUCT_FEEDBACK_TOPICS)[number]['id'];

const TOPIC_IDS = new Set<string>(PRODUCT_FEEDBACK_TOPICS.map((topic) => topic.id));

export function normalizeFeedbackTopic(value: unknown): ProductFeedbackTopic | null {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'agent') return 'agents';
  return TOPIC_IDS.has(raw) ? (raw as ProductFeedbackTopic) : null;
}

export function feedbackTopicLabel(topic: string): string {
  const normalized = normalizeFeedbackTopic(topic);
  return PRODUCT_FEEDBACK_TOPICS.find((item) => item.id === normalized)?.label || topic;
}

export function suggestedFeedbackTopic(pathname: string): ProductFeedbackTopic {
  const path = pathname.toLowerCase();
  if (path.includes('ai-workforce') || path.includes('coowner')) return 'agents';
  if (path.includes('propert')) return 'properties';
  if (path.includes('booking')) return 'bookings';
  if (path.includes('invoice')) return 'invoices';
  if (path.includes('rota') || path.includes('schedule')) return 'schedule';
  if (path.includes('job') || path.includes('task')) return 'jobs';
  return 'tidyflow';
}
