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
  method: 'POST' | 'PATCH' | 'DELETE',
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
      let parsed: CoownerSseEvent;
      try {
        parsed = JSON.parse(dataLines.join('\n'));
      } catch {
        parsed = { type: event, text: dataLines.join('\n') };
      }
      onEvent({ ...parsed, type: parsed.type || event });
    }
  }
}

async function streamOnce(
  url: string,
  body: Record<string, unknown>,
  onEvent: (event: CoownerSseEvent) => void,
  signal?: AbortSignal
) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { ...getAdminAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.message || 'Could not start the turn');
  }
  await readSse(res, onEvent);
}

async function streamWithReplay(
  url: string,
  body: Record<string, unknown>,
  onEvent: (event: CoownerSseEvent) => void,
  signal?: AbortSignal
) {
  let received = false;
  try {
    await streamOnce(url, body, event => {
      received = true;
      onEvent(event);
    }, signal);
  } catch (error: any) {
    if (received || signal?.aborted || error?.name === 'AbortError' || !(error instanceof TypeError)) throw error;
    await streamOnce(url, body, onEvent, signal);
  }
}

export async function streamConversation(
  conversationId: number,
  message: string,
  onEvent: (event: CoownerSseEvent) => void,
  signal?: AbortSignal,
  inputMode: 'text' | 'voice' = 'text',
  clientMessageId = crypto.randomUUID(),
  options?: { surface?: 'call' | 'chat'; targetAgentId?: number }
) {
  await streamWithReplay(
    `/api/coowner/conversations/${conversationId}/stream`,
    { message, inputMode, clientMessageId, ...options },
    onEvent,
    signal
  );
}

export async function prepareAgentPhoto(file: File): Promise<File> {
  if (typeof window === 'undefined') return file
  try {
    const bitmap = await createImageBitmap(file)
    const maxEdge = 800
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height, 1))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86))
    if (!blob) return file
    const name = file.name.replace(/\.[^.]+$/, '') || 'agent-photo'
    return new File([blob], `${name}.jpg`, { type: 'image/jpeg' })
  } catch {
    return file
  }
}

export async function coownerUpload<T = any>(url: string, file: File, field = 'image'): Promise<T> {
  const photo = await prepareAgentPhoto(file)
  const body = new FormData()
  body.append(field, photo)
  const res = await fetch(url, {
    method: 'POST',
    headers: getAdminAuthHeaders(),
    body,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.success === false) {
    if (res.status === 413) {
      throw new Error('That photo is too large to upload. Try a smaller image.')
    }
    throw new Error(json.message || 'Failed to upload image')
  }
  return json.data as T
}

export async function streamMeeting(
  meetingId: number,
  message: string,
  onEvent: (event: CoownerSseEvent) => void,
  signal?: AbortSignal,
  inputMode: 'text' | 'voice' = 'text',
  interrupted = false,
  livePlayback = false
) {
  // A partially delivered voice turn must never be replayed after disconnect.
  await streamOnce(
    `/api/coowner/meetings/${meetingId}/stream`,
    { message, inputMode, interrupted, livePlayback, source: 'owner', agentId: null, clientMessageId: crypto.randomUUID() },
    onEvent,
    signal
  )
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
