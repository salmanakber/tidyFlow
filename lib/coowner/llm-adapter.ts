import { getAIConfig, resolveGoogleChatModel, type AIProviderId } from '@/lib/ai/config';
import { mergeAbortSignals } from './abort';
import type { CoownerPlatformSettings } from './platform-settings';

export type LlmToolSpec = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type LlmToolCall = {
  id: string;
  name: string;
  args: Record<string, unknown>;
  thoughtSignature?: string;
};

export type LlmMessage =
  | { role: 'system' | 'user' | 'assistant'; content: string }
  | { role: 'assistant'; content: string; toolCalls: LlmToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export type LlmTurnResult = {
  text: string;
  toolCalls: LlmToolCall[];
  tokensIn: number;
  tokensOut: number;
  provider: AIProviderId;
  model: string;
};

export type LlmAdapter = {
  complete(input: {
    messages: LlmMessage[];
    tools: LlmToolSpec[];
    modelTier: 'lite' | 'pro';
    maxTokens: number;
    onToken?: (token: string) => void;
    signal?: AbortSignal;
    purpose?: 'chat' | 'voice' | 'meeting' | 'background';
  }): Promise<LlmTurnResult>;
};

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil((text || '').length / 4));
}

function stripUnsupportedSchemaKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUnsupportedSchemaKeys);
  if (!value || typeof value !== 'object') return value;
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'additionalProperties') continue;
    next[key] = stripUnsupportedSchemaKeys(child);
  }
  return next;
}

function parseArgs(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function currentGoogleModel(model: string | null | undefined): string {
  return resolveGoogleChatModel(model);
}

function providerDefaultModel(
  config: Awaited<ReturnType<typeof getAIConfig>>,
  provider: AIProviderId,
  tier: 'lite' | 'pro'
): string {
  if (provider === 'openai') return config.openaiModel || 'gpt-4o-mini';
  if (provider === 'google') return tier === 'lite' ? 'gemini-3.5-flash-lite' : currentGoogleModel(config.googleModel);
  return config.model || 'llama-3.1-8b-instant';
}

function resolveModel(
  settings: CoownerPlatformSettings,
  config: Awaited<ReturnType<typeof getAIConfig>>,
  provider: AIProviderId,
  tier: 'lite' | 'pro'
): string {
  const override = tier === 'pro' ? settings.proModel : settings.liteModel;
  const chosen = (override || '').trim() || providerDefaultModel(config, provider, tier);
  return provider === 'google' ? currentGoogleModel(chosen) : chosen;
}

export function workforceProviderOrder(input: {
  selected: CoownerPlatformSettings['provider'];
  groqReady: boolean;
  googleReady: boolean;
  openaiReady?: boolean;
  purpose?: 'chat' | 'voice' | 'meeting' | 'background';
  modelTier?: 'lite' | 'pro';
  needsTools?: boolean;
}): AIProviderId[] {
  const ready = (provider: AIProviderId) =>
    provider === 'groq' ? input.groqReady : provider === 'google' ? input.googleReady : Boolean(input.openaiReady);
  const fallback = (first: AIProviderId, rest: AIProviderId[]) =>
    [first, ...rest.filter((provider) => provider !== first)].filter(ready);

  if (input.selected === 'google') return fallback('google', ['groq']);
  if (input.selected === 'groq') return fallback('groq', ['google']);
  if (input.selected === 'openai') return fallback('openai', ['google', 'groq']);

  const conversational = input.purpose === 'voice' || input.purpose === 'meeting' || input.purpose === 'chat';
  const preferGoogle = input.modelTier === 'pro' || input.needsTools || input.purpose === 'background' || !conversational;
  if (preferGoogle && input.googleReady) return fallback('google', ['groq']);
  if (input.groqReady) return fallback('groq', ['google']);
  if (input.googleReady) return ['google'];
  return [];
}

function toOpenAiMessages(messages: LlmMessage[]) {
  return messages.map((message) => {
    if (message.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: message.toolCallId,
        content: message.content,
      };
    }
    if (message.role === 'assistant' && 'toolCalls' in message && message.toolCalls?.length) {
      return {
        role: 'assistant',
        content: message.content || null,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.args || {}) },
        })),
      };
    }
    return { role: message.role, content: message.content };
  });
}

async function readOpenAiStream(
  response: Response,
  onToken?: (token: string) => void
): Promise<{ text: string; toolCalls: LlmToolCall[]; tokensIn: number; tokensOut: number }> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Streaming not available');
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  const toolAcc = new Map<number, { id: string; name: string; args: string }>();
  let tokensIn = 0;
  let tokensOut = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      const json = JSON.parse(payload);
      const delta = json.choices?.[0]?.delta || {};
      if (delta.content) {
        text += delta.content;
        onToken?.(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const call of delta.tool_calls) {
          const idx = Number(call.index || 0);
          const current = toolAcc.get(idx) || { id: call.id || `call_${idx}`, name: '', args: '' };
          if (call.id) current.id = call.id;
          if (call.function?.name) current.name += call.function.name;
          if (call.function?.arguments) current.args += call.function.arguments;
          toolAcc.set(idx, current);
        }
      }
      if (json.usage) {
        tokensIn = json.usage.prompt_tokens || tokensIn;
        tokensOut = json.usage.completion_tokens || tokensOut;
      }
    }
  }

  const toolCalls = [...toolAcc.values()]
    .filter((call) => call.name)
    .map((call) => ({ id: call.id, name: call.name, args: parseArgs(call.args) }));
  return {
    text,
    toolCalls,
    tokensIn: tokensIn || estimateTokens(JSON.stringify(toolCalls) + text),
    tokensOut: tokensOut || estimateTokens(text),
  };
}

async function completeOpenAiCompatible(input: {
  url: string;
  apiKey: string;
  model: string;
  messages: LlmMessage[];
  tools: LlmToolSpec[];
  maxTokens: number;
  onToken?: (token: string) => void;
  signal?: AbortSignal;
}): Promise<Omit<LlmTurnResult, 'provider' | 'model'>> {
  const body: Record<string, unknown> = {
    model: input.model,
    messages: toOpenAiMessages(input.messages),
    temperature: 0.2,
    max_tokens: input.maxTokens,
    stream: true,
  };
  if (input.tools.length) {
    body.tools = input.tools.map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
    body.tool_choice = 'auto';
  }

  const response = await fetch(input.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: mergeAbortSignals(input.signal, AbortSignal.timeout(25000)),
  });
  if (!response.ok) {
    throw new Error(`LLM error (${response.status}): ${await response.text()}`);
  }
  return readOpenAiStream(response, input.onToken);
}

function toGeminiContents(messages: LlmMessage[]) {
  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];
  for (const message of messages) {
    if (message.role === 'system') continue;
    if (message.role === 'tool') {
      contents.push({
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: message.name,
              response: { result: message.content },
            },
          },
        ],
      });
      continue;
    }
    if (message.role === 'assistant' && 'toolCalls' in message && message.toolCalls?.length) {
      contents.push({
        role: 'model',
        parts: message.toolCalls.map((call) => ({
          functionCall: { name: call.name, args: call.args || {} },
          ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}),
        })),
      });
      continue;
    }
    contents.push({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content || '' }],
    });
  }
  return contents;
}

async function completeGemini(input: {
  apiKey: string;
  model: string;
  messages: LlmMessage[];
  tools: LlmToolSpec[];
  maxTokens: number;
  onToken?: (token: string) => void;
  signal?: AbortSignal;
}): Promise<Omit<LlmTurnResult, 'provider' | 'model'>> {
  const system = input.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n');
  const body: Record<string, unknown> = {
    contents: toGeminiContents(input.messages),
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: input.maxTokens,
      thinkingConfig: { thinkingBudget: 0 },
    },
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (input.tools.length) {
    body.tools = [
      {
        functionDeclarations: input.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: stripUnsupportedSchemaKeys(tool.parameters),
        })),
      },
    ];
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${input.model}:streamGenerateContent?alt=sse&key=${input.apiKey}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: mergeAbortSignals(input.signal, AbortSignal.timeout(25000)),
  });
  if (!response.ok) {
    const detail = await response.text();
    if (/thinking/i.test(detail) && (body.generationConfig as { thinkingConfig?: unknown }).thinkingConfig) {
      delete (body.generationConfig as { thinkingConfig?: unknown }).thinkingConfig;
      const retry = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: mergeAbortSignals(input.signal, AbortSignal.timeout(25000)),
      });
      if (!retry.ok) throw new Error(`Google AI error (${retry.status}): ${await retry.text()}`);
      return readGeminiStream(retry, input.onToken);
    }
    throw new Error(`Google AI error (${response.status}): ${detail}`);
  }

  return readGeminiStream(response, input.onToken);
}

async function readGeminiStream(
  response: Response,
  onToken?: (token: string) => void
): Promise<Omit<LlmTurnResult, 'provider' | 'model'>> {

  const reader = response.body?.getReader();
  if (!reader) throw new Error('Streaming not available');
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  const toolCalls: LlmToolCall[] = [];
  let tokensIn = 0;
  let tokensOut = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n');
    buffer = chunks.pop() || '';
    for (const line of chunks) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const json = JSON.parse(trimmed.slice(5).trim() || '{}');
      const parts = json.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if (part.text) {
          text += part.text;
          onToken?.(part.text);
        }
        if (part.functionCall?.name) {
          toolCalls.push({
            id: `gem_${toolCalls.length + 1}`,
            name: part.functionCall.name,
            args: parseArgs(part.functionCall.args),
            thoughtSignature: part.thoughtSignature || part.functionCall.thoughtSignature,
          });
        }
      }
      if (json.usageMetadata) {
        tokensIn = json.usageMetadata.promptTokenCount || tokensIn;
        tokensOut = json.usageMetadata.candidatesTokenCount || tokensOut;
      }
    }
  }

  return {
    text,
    toolCalls,
    tokensIn: tokensIn || estimateTokens(text),
    tokensOut: tokensOut || estimateTokens(text),
  };
}

export function createCoownerLlmAdapter(settings: CoownerPlatformSettings): LlmAdapter {
  return {
    async complete(input) {
      const config = await getAIConfig();
      const errors: string[] = [];
      for (const provider of workforceProviderOrder({
        selected: settings.provider,
        groqReady: Boolean(config.apiKey),
        googleReady: Boolean(config.googleApiKey),
        openaiReady: Boolean(config.openaiApiKey),
        purpose: input.purpose || 'chat',
        modelTier: input.modelTier,
        needsTools: input.tools.length > 0,
      })) {
        try {
          const model = resolveModel(settings, config, provider, input.modelTier);
          if (provider === 'groq' && config.apiKey) {
            const result = await completeOpenAiCompatible({
              url: 'https://api.groq.com/openai/v1/chat/completions',
              apiKey: config.apiKey,
              model,
              messages: input.messages,
              tools: input.tools,
              maxTokens: input.maxTokens,
              onToken: input.onToken,
              signal: input.signal,
            });
            return { ...result, provider, model };
          }
          if (provider === 'openai' && config.openaiApiKey) {
            const result = await completeOpenAiCompatible({
              url: 'https://api.openai.com/v1/chat/completions',
              apiKey: config.openaiApiKey,
              model,
              messages: input.messages,
              tools: input.tools,
              maxTokens: input.maxTokens,
              onToken: input.onToken,
              signal: input.signal,
            });
            return { ...result, provider, model };
          }
          if (provider === 'google' && config.googleApiKey) {
            const result = await completeGemini({
              apiKey: config.googleApiKey,
              model,
              messages: input.messages,
              tools: input.tools,
              maxTokens: input.maxTokens,
              onToken: input.onToken,
              signal: input.signal,
            });
            return { ...result, provider, model };
          }
        } catch (error: any) {
          if (input.signal?.aborted || error?.name === 'AbortError') throw error;
          errors.push(`${provider}: ${error.message}`);
        }
      }
      throw new Error(errors.length ? errors.join(' | ') : 'No AI provider is configured');
    },
  };
}
