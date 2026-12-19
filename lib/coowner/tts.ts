
import { getCoownerAuthHeaders } from '@/lib/coowner/client';

export type TtsRequest = {
  text: string;
  agentId?: number | null;
  gender?: string | null;
  language?: string | null;
};

export interface TtsProvider {
  id: string;
  available: boolean;
  synthesize(request: TtsRequest): Promise<Blob | null>;
}

export const silentTtsProvider: TtsProvider = {
  id: 'silent',
  available: true,
  async synthesize() {
    return null;
  },
};

export const cloudTtsProvider: TtsProvider = {
  id: 'cloud-voice',
  available: true,
  async synthesize(request) {
    const spoken = String(request.text || '').trim();
    if (!spoken) return null;
    const res = await fetch('/api/coowner/voice/speak', {
      method: 'POST',
      headers: { ...getCoownerAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: spoken,
        agentId: request.agentId || undefined,
        gender: request.gender || undefined,
        language: request.language || undefined,
      }),
    });
    if (!res.ok) return null;
    return res.blob();
  },
};

export function defaultTtsProvider(): TtsProvider {
  return cloudTtsProvider;
}

export function readAloudAllowed(input: { readAloud: boolean; userGesture: boolean }): boolean {
  return Boolean(input.readAloud && input.userGesture);
}
