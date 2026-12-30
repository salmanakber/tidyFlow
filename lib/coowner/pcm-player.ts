let playContext: AudioContext | null = null;
let playTime = 0;
let generation = 0;
let playChain: Promise<void> = Promise.resolve();
const sources: AudioBufferSourceNode[] = [];

function context(): AudioContext {
  if (!playContext || playContext.state === 'closed') {
    playContext = new AudioContext({ sampleRate: 24000 });
    playTime = playContext.currentTime;
  }
  return playContext;
}

export function stopPcmPlayback() {
  generation += 1;
  playChain = Promise.resolve();
  for (const source of sources) {
    try {
      source.stop();
    } catch {
      /* already stopped */
    }
  }
  sources.length = 0;
  playTime = playContext?.currentTime || 0;
}

export function pcmPlaybackOffsetMs(): number {
  if (!playContext) return 0;
  return Math.max(0, Math.round((playContext.currentTime - (playTime - 0)) * 1000));
}

export function enqueuePcmChunk(chunk: ArrayBuffer | Uint8Array, onStart?: () => void): Promise<void> {
  const gen = generation;
  playChain = playChain.then(() => (gen === generation ? playPcmChunk(chunk, onStart) : undefined)).catch(() => undefined);
  return playChain;
}

export async function playPcmChunk(chunk: ArrayBuffer | Uint8Array, onStart?: () => void): Promise<void> {
  const gen = generation;
  const ctx = context();
  if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
  if (gen !== generation) return;
  const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
  const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  if (!pcm.length) return;
  const buffer = ctx.createBuffer(1, pcm.length, 24000);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < pcm.length; i += 1) channel[i] = pcm[i] / 32768;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  const startAt = Math.max(ctx.currentTime + 0.01, playTime);
  source.start(startAt);
  playTime = startAt + buffer.duration;
  sources.push(source);
  onStart?.();
  source.onended = () => {
    const index = sources.indexOf(source);
    if (index >= 0) sources.splice(index, 1);
  };
}

export async function waitForPcmPlayback(): Promise<void> {
  await playChain;
  const ctx = playContext;
  if (!ctx) return;
  const remaining = Math.max(0, playTime - ctx.currentTime);
  await new Promise<void>((resolve) => {
    window.setTimeout(resolve, remaining * 1000 + 40);
  });
}
