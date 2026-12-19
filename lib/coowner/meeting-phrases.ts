export function wantsEndMeeting(text: string): boolean {
  const spoken = String(text || '')
    .trim()
    .replace(/[.!?]+$/g, '');
  if (!spoken) return false;
  if (/\b(end|close|leave|stop|finish|wrap up)\b.{0,24}\b(the )?(meeting|standup|stand-up|call|room)\b/i.test(spoken)) {
    return true;
  }
  if (/\b(meeting|standup|stand-up)\b.{0,16}\b(over|ended|finished|done)\b/i.test(spoken)) return true;
  return /^(that'?s all|that is all|we'?re done|we are done|goodbye everyone|bye everyone|end meeting|leave meeting|goodbye|bye)$/i.test(
    spoken
  );
}

export function asksForMeetingReport(text: string): boolean {
  return /\b(report|standup|stand-up|overview|summary)\b/i.test(String(text || ''));
}

export function asksToEmailReport(text: string): boolean {
  const spoken = String(text || '').trim();
  if (!spoken) return false;
  if (/\b(email|e-mail|mail)\b.{0,40}\b(report|summary|standup|stand-up|notes|me)\b/i.test(spoken)) return true;
  if (/\b(report|summary|standup|stand-up|notes)\b.{0,40}\b(email|e-mail|mail)\b/i.test(spoken)) return true;
  return /\b(send (it|that|this|the report) to (my )?email)\b/i.test(spoken);
}

export function confirmsEmailedReport(text: string, offerPending: boolean): boolean {
  if (!offerPending) return false;
  const spoken = String(text || '').trim();
  if (!spoken) return false;
  if (asksToEmailReport(spoken)) return true;
  return /^(yes|yeah|yep|please|sure|ok|okay|yes please|please do|go ahead|send it|email it)([,.! ].*)?$/i.test(spoken);
}

export function wantsEmailedReport(text: string, offerPending: boolean): boolean {
  return confirmsEmailedReport(text, offerPending);
}
