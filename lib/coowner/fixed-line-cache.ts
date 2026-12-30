import { cleanSpokenText } from './voice';

const cache = new Map<string, Buffer[]>();
const MAX_LINES = 32;

export function fixedLineKey(input: { gender?: string | null; language?: string | null; text: string }): string {
  return `${input.gender || 'female'}|${input.language || 'en'}|${cleanSpokenText(input.text)}`;
}

export function isFixedSpokenLine(text: string): boolean {
  const spoken = cleanSpokenText(text).toLowerCase();
  return (
    spoken === 'let me check.' ||
    spoken === 'let me check' ||
    /^hi, this is .+\. go ahead\.$/.test(spoken) ||
    /^good day\. .+\. ready when you are\.$/.test(spoken)
  );
}

export function readFixedLineAudio(key: string): Buffer[] | null {
  return cache.get(key) || null;
}

export function writeFixedLineAudio(key: string, chunks: Buffer[]): void {
  if (!chunks.length) return;
  if (cache.size >= MAX_LINES && !cache.has(key)) {
    const first = cache.keys().next().value;
    if (first) cache.delete(first);
  }
  cache.set(key, chunks.map((chunk) => Buffer.from(chunk)));
}

export function resetFixedLineCacheForTests(): void {
  cache.clear();
}
