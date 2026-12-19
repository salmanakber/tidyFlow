import { getAdminAuthHeaders } from '@/lib/admin-session';

export type CoownerSseEvent = {
  type: string;
  [key: string]: unknown;
};

function coownerHeaders(companyId?: number | null): Record<string, string> {
  const headers = getAdminAuthHeaders();
  if (companyId && Number.isInteger(companyId) && companyId > 0) {
    headers['X-Company-Id'] = String(companyId);
  }
  return headers;
}

export async function coownerGet<T = any>(url: string, companyId?: number | null): Promise<T> {
  const res = await fetch(url, { headers: coownerHeaders(companyId) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || 'Request failed');
  }
  return json.data as T;
}

export function getCoownerAuthHeaders(companyId?: number | null): Record<string, string> {
  return coownerHeaders(companyId);
}

export async function coownerSend<T = any>(
  url: string,
  method: 'POST' | 'PATCH',
  body?: unknown
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { ...getAdminAuthHeaders(), 'Content-Type': 'application/json' },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || 'Request failed');
  }
  return json.data as T;
}

export async function readSse(
  response: Response,
  onEvent: (event: CoownerSseEvent) => void
) {
  if (!response.body) throw new Error('No stream');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() || '';
    for (const chunk of chunks) {
      let event = 'message';
      const dataLines: string[] = [];
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) continue;
      try {
        const parsed = JSON.parse(dataLines.join('\n'));
        onEvent({ type: parsed.type || event, ...parsed });
      } catch {
        onEvent({ type: event, text: dataLines.join('\n') });
      }
    }
  }
}

export async function streamConversation(
  conversationId: number,
  message: string,
  onEvent: (event: CoownerSseEvent) => void,
  signal?: AbortSignal,
  inputMode: 'text' | 'voice' = 'text'
) {
  const res = await fetch(`/api/coowner/conversations/${conversationId}/stream`, {
    method: 'POST',
    headers: { ...getAdminAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, inputMode }),
    signal,
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.message || 'Could not start the conversation');
  }
  await readSse(res, onEvent);
}

export async function coownerUpload<T = any>(url: string, file: File, field = 'image'): Promise<T> {
  const body = new FormData()
  body.append(field, file)
  const res = await fetch(url, {
    method: 'POST',
    headers: getAdminAuthHeaders(),
    body,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.success === false) {
    throw new Error(json.message || 'Upload failed')
  }
  return json.data as T
}

export async function streamMeeting(
  meetingId: number,
  message: string,
  onEvent: (event: CoownerSseEvent) => void,
  signal?: AbortSignal,
  inputMode: 'text' | 'voice' = 'text',
  kickoff = false
) {
  const res = await fetch(`/api/coowner/meetings/${meetingId}/stream`, {
    method: 'POST',
    headers: { ...getAdminAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, inputMode, kickoff }),
    signal,
  })
  if (!res.ok) {
    const json = await res.json().catch(() => ({}))
    throw new Error(json.message || 'Could not start the meeting turn')
  }
  await readSse(res, onEvent)
}

export async function decideApproval(
  approvalId: number,
  decision: 'approve' | 'decline',
  editedArgs?: Record<string, unknown>,
  onEvent?: (event: CoownerSseEvent) => void
) {
  const res = await fetch(`/api/coowner/approvals/${approvalId}`, {
    method: 'POST',
    headers: { ...getAdminAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, editedArgs }),
  });
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/event-stream')) {
    if (!res.ok) throw new Error('Approval failed');
    if (onEvent) await readSse(res, onEvent);
    return { streamed: true };
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || 'Approval failed');
  }
  return json.data;
}
