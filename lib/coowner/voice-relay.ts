import type { IncomingMessage, Server as HttpServer } from 'http';
import { WebSocketServer, type WebSocket } from 'ws';
import { verifyToken } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { resolveAuthenticatedUser } from '@/lib/rbac';
import { canAccessAiWorkforce, isAiCoownerEnabled } from './flags';
import { getAgentForCompany } from './conversations';
import { getDeepgramApiKey } from './deepgram-config';
import { DeepgramListenSession } from './deepgram-listen-session';
import { getSpeakSession, speakSessionKey, type DeepgramSpeakSession } from './deepgram-speak-session';
import { normalizeAgentGender, type AgentGender } from './gender';
import { getAiWorkforcePlanAllowance } from './plan-access';
import { getCoownerPlatformSettings } from './platform-settings';
import { resolveCoownerWorkspaceCompany } from './scope';
import { isFixedSpokenLine, fixedLineKey, readFixedLineAudio, writeFixedLineAudio } from './fixed-line-cache';
import { cleanSpokenText } from './voice';
import { logVoiceTurnStep, startVoiceTurnTiming, type VoiceTurnTiming } from './voice-timing';

export const COOWNER_VOICE_WS_PATH = '/api/coowner/voice';

type UpgradeSocket = import('stream').Duplex;
let handleVoiceUpgrade: ((req: IncomingMessage, socket: UpgradeSocket, head: Buffer) => boolean) | null = null;

export function voiceUpgradeHandler() {
  return handleVoiceUpgrade;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === 1) ws.send(JSON.stringify(payload));
}

async function resolveVoiceActor(input: { token?: string; companyId?: number }) {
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
  const allowance = await getAiWorkforcePlanAllowance(company?.planTier);
  if (!flagsEnabled || !allowance.enabled) throw new Error('AI Workforce is turned off');
  return { companyId, userId: user.id };
}

export function attachCoownerVoiceRelay(httpServer: HttpServer) {
  const voiceWss = new WebSocketServer({ noServer: true });

  handleVoiceUpgrade = (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      if (reqUrl.pathname !== COOWNER_VOICE_WS_PATH) return false;
      voiceWss.handleUpgrade(req, socket, head, (ws) => {
        voiceWss.emit('connection', ws, req);
      });
      return true;
    } catch {
      return false;
    }
  };

  voiceWss.on('connection', (clientWs: WebSocket) => {
    let started = false;
    let companyId = 0;
    let apiKey = '';
    let agentId = 0;
    let gender: AgentGender = 'female';
    let language = 'en';
    let listen: DeepgramListenSession | null = null;
    let speak: DeepgramSpeakSession | null = null;
    let timing: VoiceTurnTiming | null = null;
    let speaking = false;
    let turnOpen = false;

    const closeAll = () => {
      listen?.close();
      listen = null;
      speak = null;
    };

    const ensureSpeak = async (nextAgentId?: number, nextGender?: string, nextLanguage?: string) => {
      if (nextAgentId) {
        const agent = await getAgentForCompany(companyId, nextAgentId);
        if (agent) {
          agentId = agent.id;
          gender = normalizeAgentGender(agent.voiceId);
          language = agent.voiceLanguage || language;
        }
      } else {
        if (nextGender) gender = normalizeAgentGender(nextGender);
        if (nextLanguage) language = nextLanguage;
      }
      speak = getSpeakSession({ companyId, agentId: agentId || 1, apiKey, gender, language });
      await speak.ensureOpen();
    };

    clientWs.on('close', closeAll);
    let chain = Promise.resolve();
    clientWs.on('message', (raw, isBinary) => {
      chain = chain.then(() => handleMessage(raw, isBinary)).catch((error) => {
        speaking = false;
        turnOpen = false;
        sendJson(clientWs, { type: 'error', message: error instanceof Error ? error.message : 'Voice relay failed' });
      });
    });

    async function handleMessage(raw: WebSocket.RawData, isBinary: boolean) {
      try {
        if (isBinary) {
          listen?.sendPcm(Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer));
          return;
        }
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          companyId?: number;
          agentId?: number;
          gender?: string;
          language?: string;
          text?: string;
          turnId?: string;
          playbackOffsetMs?: number;
          audio?: string;
        };
        if (!started) {
          if (msg.type !== 'start') {
            sendJson(clientWs, { type: 'error', message: 'Start required' });
            return;
          }
          const actor = await resolveVoiceActor({ token: msg.token, companyId: msg.companyId });
          companyId = actor.companyId;
          const deepgram = await getDeepgramApiKey();
          if (!deepgram.key) {
            sendJson(clientWs, { type: 'error', message: 'Deepgram is not configured' });
            clientWs.close();
            return;
          }
          apiKey = deepgram.key;
          agentId = Number(msg.agentId) || 0;
          gender = normalizeAgentGender(msg.gender);
          language = msg.language || 'en';
          if (agentId) await ensureSpeak(agentId);
          listen = new DeepgramListenSession(apiKey, language, {
            onSpeechStart: () => sendJson(clientWs, { type: 'speech_start' }),
            onTranscript: (text, final) => sendJson(clientWs, { type: 'transcript', text, final }),
            onEndOfTurn: (text) => {
              timing = startVoiceTurnTiming(String(msg.turnId || `stt:${Date.now()}`));
              logVoiceTurnStep(timing, 'stt_done');
              sendJson(clientWs, { type: 'end_of_turn', text });
            },
            onError: (reason) => sendJson(clientWs, { type: 'error', message: reason }),
          });
          await listen.start();
          if (!speak) await ensureSpeak();
          started = true;
          sendJson(clientWs, { type: 'ready', sampleRate: 24000, encoding: 'linear16' });
          return;
        }

        if (msg.type === 'pcm' && msg.audio) {
          listen?.sendPcm(Buffer.from(msg.audio, 'base64'));
          return;
        }
        if (msg.type === 'set_voice') {
          await ensureSpeak(msg.agentId, msg.gender, msg.language);
          sendJson(clientWs, { type: 'voice_ready', agentId });
          return;
        }
        if (msg.type === 'interrupt') {
          speaking = false;
          turnOpen = false;
          speak?.interrupt(msg.playbackOffsetMs);
          sendJson(clientWs, { type: 'interrupted' });
          return;
        }
        if (msg.type === 'speak_begin') {
          await ensureSpeak(msg.agentId, msg.gender, msg.language);
          timing = startVoiceTurnTiming(String(msg.turnId || `tts:${Date.now()}`));
          speaking = true;
          turnOpen = true;
          await speak!.beginTurn({
            onFirstAudio: () => {
              if (timing) logVoiceTurnStep(timing, 'tts_first_audio');
            },
            onAudio: (chunk) => {
              if (speaking && clientWs.readyState === 1) clientWs.send(chunk);
            },
          });
          sendJson(clientWs, { type: 'speak_started' });
          return;
        }
        if (msg.type === 'speak') {
          const text = cleanSpokenText(String(msg.text || ''));
          if (turnOpen && text) speak?.speak(text);
          return;
        }
        if (msg.type === 'flush') {
          if (!turnOpen || !speak) {
            sendJson(clientWs, { type: 'speak_done' });
            return;
          }
          speak.flush();
          await speak.waitForTurn();
          turnOpen = false;
          speaking = false;
          sendJson(clientWs, { type: 'speak_done' });
          return;
        }
        if (msg.type === 'speak_line') {
          const text = cleanSpokenText(String(msg.text || ''));
          if (!text) {
            sendJson(clientWs, { type: 'speak_done' });
            return;
          }
          await ensureSpeak(msg.agentId, msg.gender, msg.language);
          const cacheKey = fixedLineKey({ text, gender, language });
          const cached = isFixedSpokenLine(text) ? readFixedLineAudio(cacheKey) : null;
          speaking = true;
          if (cached) {
            if (timing) logVoiceTurnStep(timing, 'tts_first_audio');
            for (const chunk of cached) {
              if (clientWs.readyState === 1) clientWs.send(chunk);
            }
            speaking = false;
            sendJson(clientWs, { type: 'speak_done', cached: true });
            return;
          }
          const collected: Buffer[] = [];
          await speak!.runTurn((active) => {
            active.speak(text);
          }, {
            onFirstAudio: () => {
              if (timing) logVoiceTurnStep(timing, 'tts_first_audio');
            },
            onAudio: (chunk) => {
              collected.push(chunk);
              if (speaking && clientWs.readyState === 1) clientWs.send(chunk);
            },
          });
          if (isFixedSpokenLine(text)) writeFixedLineAudio(cacheKey, collected);
          speaking = false;
          sendJson(clientWs, { type: 'speak_done' });
        }
      } catch (error) {
        speaking = false;
        turnOpen = false;
        sendJson(clientWs, { type: 'error', message: error instanceof Error ? error.message : 'Voice relay failed' });
      }
    }
  });
}

void speakSessionKey;
