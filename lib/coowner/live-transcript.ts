export type LiveTranscriptState = {
  committed: string;
  interim: string;
};

export function emptyLiveTranscript(): LiveTranscriptState {
  return { committed: '', interim: '' };
}

export function visibleLiveTranscript(state: LiveTranscriptState) {
  return `${state.committed} ${state.interim}`.trim();
}

function transcriptKey(text: string) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ');
}

/** Keep Gemini interim text replaceable so the same words are not appended twice. */
export function applyLiveTranscript(
  state: LiveTranscriptState,
  incoming: string,
  interim: boolean
): LiveTranscriptState {
  const text = String(incoming || '').trim();
  if (!text) return state;
  if (interim) return { committed: state.committed, interim: text };
  const nextKey = transcriptKey(text);
  const committedKey = transcriptKey(state.committed);
  if (committedKey && committedKey === nextKey) return { committed: state.committed, interim: '' };
  if (committedKey && nextKey.startsWith(committedKey)) return { committed: text, interim: '' };
  const committed = `${state.committed} ${text}`.trim();
  return { committed, interim: '' };
}
