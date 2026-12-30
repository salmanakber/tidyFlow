export function isIgnorableSpeech(text: string): boolean {
  const spoken = String(text || '').trim();
  if (!spoken) return true;
  if (spoken.length < 2) return true;
  return /^(u+m+|u+h+|h+m+|a+h+|m+|erm+|hmm+)$/i.test(spoken);
}
