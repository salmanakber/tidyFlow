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
import { getMeetingHeader } from './meetings';
import { meetingFloor, type MeetingFloor } from './meeting-floor';
import { MeetingSpeaker } from './meeting-speaker';
import { companyPauseState } from './pause';
import { getAiWorkforcePlanAllowance } from './plan-access';
import { getCoownerPlatformSettings } from './platform-settings';
import { resolveCoownerWorkspaceCompany } from './scope';
import { voiceHint } from './meeting-voice';
import { COOWNER_VOICE_WS_PATH, voiceUpgradeHandler } from './voice-relay';
import { voiceDiag } from './voice-diag';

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
  turnId?: number;
  source?: 'owner' | 'agent' | 'system';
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
    const meeting = await getMeetingHeader(input.actor.companyId, meetingId, input.actor.userId);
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
  channel?: 'mic' | 'speaker';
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
          ...(input.channel === 'speaker' ? {} : { inputAudioTranscription: {} }),
          ...(input.channel === 'mic' ? {
            realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: 500, prefixPaddingMs: 120 } },
            maxOutputTokens: 32,
          } : { outputAudioTranscription: {}, maxOutputTokens: 1536 }),
          systemInstruction: input.channel === 'mic'
            ? 'Listen only. Never speak, answer, greet, summarize or repeat the audio.'
            : `Stay silent until SAY:. Read only its text verbatim once. No greetings, answers, additions or repetition. ${input.voiceHint}`.trim(),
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

type UpgradeSocket = import('stream').Duplex;
type UpgradeListener = (req: IncomingMessage, socket: UpgradeSocket, head: Buffer) => void;

let handleLiveUpgrade: ((req: IncomingMessage, socket: UpgradeSocket, head: Buffer) => boolean) | null = null;
const liveUpgradeServers = new WeakMap<HttpServer, { originals: UpgradeListener[]; gate: UpgradeListener }>();

export function installCoownerLiveUpgradeGate(httpServer: HttpServer) {
  let state = liveUpgradeServers.get(httpServer);
  if (!state) {
    const gate: UpgradeListener = (req, socket, head) => {
      const raw = String(req.url || '');
      if (raw === '/api/socket' || raw.startsWith('/api/socket?') || raw.startsWith('/api/socket/')) {
        req.url = `/socket.io${raw.slice('/api/socket'.length)}`;
      }
      const path = String(req.url || '').split('?')[0];
      if (path === COOWNER_LIVE_WS_PATH) {
        handleLiveUpgrade?.(req, socket, head);
        return;
      }
      if (path === COOWNER_VOICE_WS_PATH) {
        voiceUpgradeHandler()?.(req, socket, head);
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
      liveWss.handleUpgrade(req, socket, head, (ws) => {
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
    let room: MeetingFloor | undefined;
    let keepRoom: ReturnType<typeof setInterval> | undefined;
    let speaker: MeetingSpeaker | undefined;
    let micTurn = 0;
    let callTurn = 0;
    let callAgent: number | null = null;
    let micOpen = false;
    const totals = { inputTokens: 0, outputTokens: 0 };
    const usageForChannel = () => {
      let previousIn = 0;
      let previousOut = 0;
      return (message: any) => {
        const usage = message?.usageMetadata || message?.usage;
        if (!usage) return;
        const nextIn = Number(usage.promptTokenCount || usage.inputTokenCount || usage.inputTokens || 0);
        const nextOut = Number(usage.candidatesTokenCount || usage.responseTokenCount || usage.outputTokenCount || usage.outputTokens || 0);
        totals.inputTokens += Math.max(0, nextIn - previousIn);
        totals.outputTokens += Math.max(0, nextOut - previousOut);
        previousIn = nextIn;
        previousOut = nextOut;
        sendJson(clientWs, { usage: totals });
      };
    };

    const closeSession = () => {
      clearInterval(keepRoom);
      speaker?.close();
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

          const credentials = { apiKey: config.googleApiKey, preferredModel: runtime.model };
          if (clientWs.readyState !== 1) return;
          if (live.kind === 'meeting') {
            const meetingId = Number(msg.meetingId);
            room = meetingFloor(actor, meetingId);
            keepRoom = setInterval(() => meetingFloor(actor, meetingId), 15 * 60_000);
            speaker = new MeetingSpeaker(room, async (gender, push) => {
              const trackUsage = usageForChannel();
              const failed = () => push({ voiceFailed: true });
              const output = await connectGeminiLive({
                ...credentials, gender, channel: 'speaker', voiceHint: '',
                onError: failed, onClose: failed,
                onMessage: message => {
                  trackUsage(message);
                  const content = message?.serverContent;
                  if (content?.interrupted) return failed();
                  for (const part of content?.modelTurn?.parts ?? []) {
                    if (part.inlineData?.data) push({ audio: part.inlineData.data });
                  }
                  if (content?.outputTranscription?.text) push({ outputTranscript: content.outputTranscription.text });
                  if (content?.turnComplete) push({ turnComplete: true });
                },
              });
              return {
                close: () => output.session.close(),
                say: text => output.session.sendClientContent({
                  turns: [{ role: 'user', parts: [{ text: `SAY: ${text}` }] }], turnComplete: true,
                }),
              };
            }, frame => sendJson(clientWs, frame));
          } else {
            callAgent = msg.agentId ?? null;
          }
          const trackUsage = usageForChannel();
          const connected = await connectGeminiLive({
            ...credentials,
            channel: room ? 'mic' : undefined,
            gender: live.gender,
            voiceHint: live.voiceHint,
            onMessage: (message) => {
              trackUsage(message);
              const content = message?.serverContent;
              const owner = { source: 'owner', agentId: null, turnId: micTurn };
              if (micOpen && content?.inputTranscription?.text) {
                sendJson(clientWs, { ...owner, inputTranscript: content.inputTranscription.text });
              }
              if (micOpen && content?.interimInputTranscription?.text) {
                sendJson(clientWs, { ...owner, inputTranscript: content.interimInputTranscription.text, interim: true });
              }
              // Never forward model audio from the meeting transcription channel.
              if (room || !callTurn) return;
              const agent = { source: 'agent', agentId: callAgent, turnId: callTurn };
              if (content?.outputTranscription?.text) {
                sendJson(clientWs, { ...agent, outputTranscript: content.outputTranscription.text });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part?.inlineData?.data) sendJson(clientWs, { ...agent, audio: part.inlineData.data });
              }
              if (content?.turnComplete || content?.interrupted) {
                sendJson(clientWs, { ...agent, turnComplete: true });
                callTurn = 0;
              }
            },
            onError: (reason) => sendJson(clientWs, { error: reason }),
            onClose: () => {
              if (clientWs.readyState === 1) clientWs.close();
            },
          });
          session = connected.session;
          if (clientWs.readyState !== 1) return closeSession();
          sendJson(clientWs, { ready: true, model: connected.model, turnId: room?.turnId ?? 0 });
          return;
        }

        if (!session || !Number.isSafeInteger(msg.turnId)) return;
        const turnId = msg.turnId!;
        if (msg.type === 'hold') {
          micOpen = false;
          return;
        }
        if (!room && msg.type === 'skip_voice' && callTurn === turnId) {
          callTurn = 0;
          return;
        }
        if (room && speaker && msg.source === 'system') {
          const agentId = Number(msg.agentId);
          if (msg.type === 'interrupt') room.interrupt(turnId);
          if (!room.current(turnId, agentId)) return;
          if (msg.type === 'prepare') void speaker.prepare(turnId, agentId);
          if (msg.type === 'speak') void speaker.speak(turnId, agentId);
          if (msg.type === 'skip_voice') speaker.close();
          if (msg.type === 'played') room.finish(turnId);
          return;
        }
        if (msg.audio && msg.source === 'owner' && msg.agentId == null && turnId >= micTurn) {
          if (room?.activeSpeakerId != null || callTurn) {
            voiceDiag('gemini_live_pcm_ignored_while_agent_speaking', { activeSpeakerId: room?.activeSpeakerId ?? null, callTurn });
            return;
          }
          micTurn = turnId;
          micOpen = true;
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (!room && msg.text && msg.source === 'agent' && msg.agentId === callAgent) {
          micOpen = false;
          callTurn = turnId;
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
