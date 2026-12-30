/** Temporary diagnostic logs. Never pass API keys, tokens, or Authorization headers. */
export function voiceDiag(event: string, data?: Record<string, unknown>) {
  const safe = data ? redactDiag(data) : undefined;
  if (safe) console.info('[AI Workforce][diag]', event, safe);
  else console.info('[AI Workforce][diag]', event);
}

function redactDiag(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (/key|token|authorization|secret|password/i.test(key)) {
      out[key] = value ? '[redacted]' : value;
      continue;
    }
    out[key] = value;
  }
  return out;
}

export function createByteCounter(label: string, everyBytes = 32000) {
  let total = 0;
  let lastLogged = 0;
  let dropped = 0;
  return {
    add(bytes: number) {
      total += Math.max(0, bytes);
      if (total - lastLogged >= everyBytes) {
        lastLogged = total;
        voiceDiag(label, { bytes: total, dropped });
      }
    },
    drop(bytes: number, reason: string) {
      dropped += Math.max(0, bytes);
      voiceDiag(`${label}_dropped`, { bytes, dropped, reason, total });
    },
    snapshot() {
      return { bytes: total, dropped };
    },
    flush(extra?: Record<string, unknown>) {
      voiceDiag(label, { bytes: total, dropped, done: true, ...(extra || {}) });
    },
  };
}
