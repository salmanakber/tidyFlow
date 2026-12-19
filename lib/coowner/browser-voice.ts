export type BrowserSpeechRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

export function speechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as Window & {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition) && typeof window.speechSynthesis !== 'undefined';
}

export function createSpeechRecognition(language?: string | null): BrowserSpeechRecognition | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const recognition = new Ctor();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = language || navigator.language || 'en-GB';
  return recognition;
}

export function speakText(text: string, gender?: string | null, language?: string | null): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      resolve();
      return;
    }
    const spoken = String(text || '')
      .replace(/<<<UNTRUSTED_DATA>>>[\s\S]*?<<<END_UNTRUSTED_DATA>>>/g, '')
      .replace(/[#*_`]/g, '')
      .trim();
    if (!spoken) {
      resolve();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(spoken);
    const male = String(gender || '').toLowerCase() === 'male';
    utterance.rate = 1;
    utterance.pitch = male ? 0.85 : 1.15;
    if (language) utterance.lang = language;
    const voices = window.speechSynthesis.getVoices();
    const langPrefix = String(language || '').slice(0, 2).toLowerCase();
    const gendered = voices.filter((voice) =>
      male
        ? /male|daniel|david|alex|fred|google uk english male/i.test(voice.name)
        : /female|samantha|karen|moira|victoria|google uk english female/i.test(voice.name)
    );
    const match =
      gendered.find((voice) => !langPrefix || voice.lang.toLowerCase().startsWith(langPrefix)) ||
      voices.find((voice) => langPrefix && voice.lang.toLowerCase().startsWith(langPrefix)) ||
      gendered[0];
    if (match) utterance.voice = match;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

export function stopSpeaking() {
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}
