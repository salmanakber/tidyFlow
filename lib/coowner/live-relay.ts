import type { IncomingMessage, Server as HttpServer } from 'http';
import { WebSocketServer, type WebSocket } from 'ws';
import { GoogleGenAI, Modality } from '@google/genai';
import { getAIConfig } from '@/lib/ai/config';
import { verifyToken } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { resolveAuthenticatedUser } from '@/lib/rbac';
import { canAccessAiWorkforce, isAiCoownerEnabled } from './flags';
import { GEMINI_LIVE_MODELS, getGeminiLiveRuntime } from './gemini-live';
import { getAgentForCompany } from './conversations';
import { getMeetingForHost } from './meetings';
import { companyPauseState } from './pause';
import { getAiWorkforcePlanAllowance } from './plan-access';
import { getCoownerPlatformSettings } from './platform-settings';
import { resolveCoownerWorkspaceCompany } from './scope';
import { voiceHint } from './meeting-voice';

export const COOWNER_LIVE_WS_PATH = '/api/coowner/live';

type LiveStartMessage = {
  type?: string;
  token?: string;
  companyId?: number;
  kind?: 'meeting' | 'call';
  meetingId?: number;
  sessionId?: number;
  agentId?: number;
  voiceHint?: string;
  vocabulary?: string[];
  gender?: string;
};

type LiveClientMessage = {
  audio?: string;
  text?: string;
};

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === 1) ws.send(JSON.stringify(payload));
}

function liveVoiceName(gender?: string | null) {
  return String(gender || '').toLowerCase() === 'male' ? 'Charon' : 'Kore';
}

function liveModelsToTry(preferred: string): string[] {
  return [preferred, ...GEMINI_LIVE_MODELS.filter((model) => model !== preferred)];
}

async function resolveLiveActor(input: { token?: string; companyId?: number }) {
  const token = String(input.token || '').trim();
  const tokenUser = token ? verifyToken(token, { quiet: true }) : null;
  if (!tokenUser) throw new Error('Unauthorized');
  const user = await resolveAuthenticatedUser(tokenUser);
  if (!user) throw new Error('Unauthorized');
  const workspaceCompanyId = Number(input.companyId || user.companyId);
  const companyId = resolveCoownerWorkspaceCompany({
    user: {
      id: user.id,
      role: String(user.role || ''),
      companyId: user.companyId,
      isActive: user.isActive,
    },
    workspaceCompanyId,
  });
  if (!canAccessAiWorkforce(user.role)) {
    throw new Error('AI Workforce is limited to owners and company admins');
  }
  const [company, settings] = await Promise.all([
    prisma.company.findUnique({
      where: { id: companyId },
      select: { aiCoownerEnabled: true, planTier: true },
    }),
    getCoownerPlatformSettings(),
  ]);
  const flagsEnabled = isAiCoownerEnabled({
    companyEnabled: company?.aiCoownerEnabled,
    platformEnabled: settings.platformEnabled,
  });
  if (!flagsEnabled) throw new Error('AI Workforce is turned off');
  const allowance = await getAiWorkforcePlanAllowance(company?.planTier);
  if (!allowance.enabled) throw new Error('AI Workforce is available on Standard and Premium plans');
  return { userId: user.id, companyId, role: String(user.role || '') };
}

async function assertLiveSession(input: {
  actor: { userId: number; companyId: number };
  start: LiveStartMessage;
}) {
  const pause = await companyPauseState(input.actor.companyId);
  if (pause.meetingVoicePaused) {
    throw new Error(pause.pauseReason || 'Meeting voice is paused');
  }

  const kind = input.start.kind === 'call' ? 'call' : 'meeting';
  const agentId = Number(input.start.agentId || 0) || null;
  let agentName: string | null = null;
  let gender = input.start.gender || null;

  if (agentId) {
    const agent = await getAgentForCompany(input.actor.companyId, agentId);
    if (!agent || agent.status !== 'active') throw new Error('Agent not found');
    agentName = agent.name;
    gender = agent.voiceId === 'male' ? 'male' : 'female';
  }

  if (kind === 'meeting') {
    const meetingId = Number(input.start.meetingId || 0);
    const sessionId = Number(input.start.sessionId || 0);
    const meeting = await getMeetingForHost(input.actor.companyId, meetingId, input.actor.userId);
    if (!meeting || meeting.status !== 'live') throw new Error('Meeting not found');
    const session = await prisma.coownerMeetingVoiceSession.findFirst({
      where: {
        id: sessionId,
        companyId: input.actor.companyId,
        meetingId: meeting.id,
        status: 'open',
      },
    });
    if (!session) throw new Error('Live voice session is not open');
  }

  return {
    kind,
    agentName,
    gender,
    voiceHint:
      String(input.start.voiceHint || '').trim() ||
      voiceHint({
        agentName,
        gender,
        contextSummary: null,
      }),
  };
}

async function connectGeminiLive(input: {
  apiKey: string;
  preferredModel: string;
  gender?: string | null;
  voiceHint: string;
  onMessage: (message: any) => void;
  onError: (reason: string) => void;
  onClose: () => void;
}) {
  const ai = new GoogleGenAI({
    apiKey: input.apiKey,
    apiVersion: 'v1beta',
  });
  let lastError = 'Gemini Live is unavailable';
  for (const model of liveModelsToTry(input.preferredModel)) {
    try {
      const session = await ai.live.connect({
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: liveVoiceName(input.gender) } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: `You are the meeting voice channel for TidyFlow. Do not answer business questions and do not invent company facts. Stay silent unless a message begins with SAY:. When a message begins with SAY:, speak only the text after SAY:, clearly and briefly. If the owner starts talking, stop immediately. ${input.voiceHint}`.trim(),
        },
        callbacks: {
          onmessage: input.onMessage,
          onerror: (err: unknown) => {
            input.onError(err instanceof Error ? err.message : 'Live voice stream interrupted.');
          },
          onclose: input.onClose,
        },
      });
      return { session, model };
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
      if (!/not found|not supported|unknown model|invalid model/i.test(lastError)) break;
    }
  }
  throw new Error(lastError);
}

type UpgradeSocket = import('net').Socket;
type UpgradeListener = (req: IncomingMessage, socket: UpgradeSocket, head: Buffer) => void;

let handleLiveUpgrade: ((req: IncomingMessage, socket: UpgradeSocket, head: Buffer) => boolean) | null = null;
const liveUpgradeServers = new WeakMap<HttpServer, { originals: UpgradeListener[]; gate: UpgradeListener }>();

export function installCoownerLiveUpgradeGate(httpServer: HttpServer) {
  let state = liveUpgradeServers.get(httpServer);
  if (!state) {
    const gate: UpgradeListener = (req, socket, head) => {
      const path = String(req.url || '').split('?')[0];
      if (path === COOWNER_LIVE_WS_PATH) {
        handleLiveUpgrade?.(req, socket, head);
        return;
      }
      for (const listener of liveUpgradeServers.get(httpServer)?.originals || []) {
        listener.call(httpServer, req, socket, head);
      }
    };
    state = { originals: [], gate };
    liveUpgradeServers.set(httpServer, state);
  }

  for (const listener of httpServer.listeners('upgrade') as UpgradeListener[]) {
    if (listener !== state.gate && !state.originals.includes(listener)) {
      state.originals.push(listener);
    }
  }

  const current = httpServer.listeners('upgrade');
  if (current.length === 1 && current[0] === state.gate) return;
  httpServer.removeAllListeners('upgrade');
  httpServer.on('upgrade', state.gate);
}

export function attachCoownerLiveRelay(httpServer: HttpServer) {
  const liveWss = new WebSocketServer({ noServer: true });

  handleLiveUpgrade = (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      if (reqUrl.pathname !== COOWNER_LIVE_WS_PATH) return false;
      liveWss.handleUpgrade(req, socket as any, head, (ws) => {
        liveWss.emit('connection', ws, req);
      });
      return true;
    } catch {
      return false;
    }
  };

  httpServer.on('upgrade', (req, socket, head) => {
    handleLiveUpgrade?.(req, socket, head);
  });
  installCoownerLiveUpgradeGate(httpServer);

  liveWss.on('connection', (clientWs: WebSocket, _req: IncomingMessage) => {
    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let started = false;

    const closeSession = () => {
      try {
        session?.close();
      } catch {
        // ignore
      }
      session = null;
    };

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as LiveStartMessage & LiveClientMessage;
        if (!started) {
          if (msg.type !== 'start') {
            sendJson(clientWs, { error: 'Live voice session must start first', code: 'LIVE_START_REQUIRED' });
            clientWs.close(1008);
            return;
          }
          started = true;
          const actor = await resolveLiveActor({ token: msg.token, companyId: msg.companyId });
          const live = await assertLiveSession({ actor, start: msg });
          const [runtime, config] = await Promise.all([getGeminiLiveRuntime(), getAIConfig()]);
          if (!runtime.enabled) {
            sendJson(clientWs, { error: 'Gemini Live is turned off in admin settings', code: 'LIVE_DISABLED' });
            clientWs.close(1008);
            return;
          }
          if (!config.googleApiKey) {
            sendJson(clientWs, { error: 'No Gemini key configured for live voice', code: 'NO_GEMINI_KEY' });
            clientWs.close(1008);
            return;
          }

          const connected = await connectGeminiLive({
            apiKey: config.googleApiKey,
            preferredModel: runtime.model,
            gender: live.gender,
            voiceHint: live.voiceHint,
            onMessage: (message) => {
              const content = message?.serverContent;
              if (content?.inputTranscription?.text) {
                sendJson(clientWs, { inputTranscript: content.inputTranscription.text });
              }
              if (content?.interimInputTranscription?.text) {
                sendJson(clientWs, { inputTranscript: content.interimInputTranscription.text, interim: true });
              }
              if (content?.outputTranscription?.text) {
                sendJson(clientWs, { outputTranscript: content.outputTranscription.text });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part?.inlineData?.data) sendJson(clientWs, { audio: part.inlineData.data });
              }
              if (content?.interrupted) sendJson(clientWs, { interrupted: true });
              if (content?.turnComplete) sendJson(clientWs, { turnComplete: true });
              const usage = message?.usageMetadata || message?.usage;
              if (usage) {
                sendJson(clientWs, {
                  usage: {
                    inputTokens: Number(usage.promptTokenCount || usage.inputTokenCount || usage.inputTokens || 0),
                    outputTokens: Number(usage.candidatesTokenCount || usage.responseTokenCount || usage.outputTokenCount || usage.outputTokens || 0),
                  },
                });
              }
            },
            onError: (reason) => sendJson(clientWs, { error: reason }),
            onClose: () => {
              if (clientWs.readyState === 1) clientWs.close();
            },
          });
          session = connected.session;
          sendJson(clientWs, { ready: true, model: connected.model });
          return;
        }

        if (msg.audio && session) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text && session) {
          session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text }] }],
            turnComplete: true,
          });
        }
      } catch (error) {
        sendJson(clientWs, {
          error: error instanceof Error ? error.message : 'Failed to start Gemini Live voice session.',
        });
        if (!session) clientWs.close(1011);
      }
    });

    clientWs.on('close', () => {
      closeSession();
    });
  });

  console.log(`> Gemini Live relay: ${COOWNER_LIVE_WS_PATH}`);
}
