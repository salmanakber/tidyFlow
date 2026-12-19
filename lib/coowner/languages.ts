/** Platform languages. App list plus Dutch from account setup. */
export const COOWNER_LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English', whisper: 'en', speech: 'en-GB' },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'Português', whisper: 'pt', speech: 'pt-PT' },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', whisper: 'es', speech: 'es-ES' },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', whisper: 'ar', speech: 'ar-SA' },
  { code: 'cn', label: 'Chinese', nativeLabel: '中文', whisper: 'zh', speech: 'zh-CN' },
  { code: 'fr', label: 'French', nativeLabel: 'Français', whisper: 'fr', speech: 'fr-FR' },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch', whisper: 'de', speech: 'de-DE' },
  { code: 'pl', label: 'Polish', nativeLabel: 'Polski', whisper: 'pl', speech: 'pl-PL' },
  { code: 'no', label: 'Norwegian', nativeLabel: 'Norsk', whisper: 'no', speech: 'nb-NO' },
  { code: 'sv', label: 'Swedish', nativeLabel: 'Svenska', whisper: 'sv', speech: 'sv-SE' },
  { code: 'it', label: 'Italian', nativeLabel: 'Italiano', whisper: 'it', speech: 'it-IT' },
  { code: 'nl', label: 'Dutch', nativeLabel: 'Nederlands', whisper: 'nl', speech: 'nl-NL' },
] as const;

export type CoownerLanguageCode = (typeof COOWNER_LANGUAGES)[number]['code'];

const LANGUAGE_ALIASES: Record<string, CoownerLanguageCode> = {
  zh: 'cn',
  'zh-cn': 'cn',
  'zh-hans': 'cn',
  nb: 'no',
  nn: 'no',
  'pt-br': 'pt',
  'pt-pt': 'pt',
};

export function normalizeAgentLanguage(value: unknown): CoownerLanguageCode {
  const raw = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');
  if (!raw) return 'en';
  const alias = LANGUAGE_ALIASES[raw] || LANGUAGE_ALIASES[raw.split('-')[0] || ''];
  if (alias) return alias;
  const match = COOWNER_LANGUAGES.find((item) => item.code === raw || item.code === raw.split('-')[0]);
  return match?.code || 'en';
}

export function languageMeta(value: unknown) {
  const code = normalizeAgentLanguage(value);
  return COOWNER_LANGUAGES.find((item) => item.code === code) || COOWNER_LANGUAGES[0];
}

export function languageName(value: unknown): string {
  return languageMeta(value).label;
}

export function whisperLanguage(value: unknown): string {
  return languageMeta(value).whisper;
}

export function speechLanguage(value: unknown): string {
  return languageMeta(value).speech;
}

export function usesEnglishVoice(value: unknown): boolean {
  return normalizeAgentLanguage(value) === 'en';
}

export function languageInstruction(value: unknown): string {
  const meta = languageMeta(value);
  return `Always speak and write in ${meta.label}. This agent is assigned ${meta.label}. Keep every reply in ${meta.label}, including welcomes, status updates, and meeting answers.`;
}

const WELCOME: Record<CoownerLanguageCode, (name: string, role: string) => string> = {
  en: (name, role) => `Good day. ${name}, ${role}. Ready when you are.`,
  pt: (name, role) => `Bom dia. ${name}, ${role}. Estou pronto quando quiser.`,
  es: (name, role) => `Buenos días. ${name}, ${role}. Listo cuando usted quiera.`,
  ar: (name, role) => `مرحباً. ${name}، ${role}. جاهز متى شئت.`,
  cn: (name, role) => `您好。我是${name}，${role}。您准备好了就可以开始。`,
  fr: (name, role) => `Bonjour. ${name}, ${role}. Prêt quand vous voulez.`,
  de: (name, role) => `Guten Tag. ${name}, ${role}. Bereit, wenn Sie es sind.`,
  pl: (name, role) => `Dzień dobry. ${name}, ${role}. Jestem gotowy, kiedy Pan zechce.`,
  no: (name, role) => `God dag. ${name}, ${role}. Klar når du er det.`,
  sv: (name, role) => `God dag. ${name}, ${role}. Redo när du är det.`,
  it: (name, role) => `Buongiorno. ${name}, ${role}. Pronto quando vuole.`,
  nl: (name, role) => `Goedendag. ${name}, ${role}. Klaar wanneer u dat bent.`,
};

export function localizedWelcome(language: unknown, name: string, role: string): string {
  const code = normalizeAgentLanguage(language);
  return (WELCOME[code] || WELCOME.en)(name, role);
}

const CALL_HELLO: Record<CoownerLanguageCode, (name: string) => string> = {
  en: (name) => `Hi, this is ${name}. Go ahead.`,
  pt: (name) => `Olá, aqui é ${name}. Pode falar.`,
  es: (name) => `Hola, soy ${name}. Adelante.`,
  ar: (name) => `مرحباً، أنا ${name}. تفضل.`,
  cn: (name) => `你好，我是${name}。请讲。`,
  fr: (name) => `Bonjour, ici ${name}. Je vous écoute.`,
  de: (name) => `Hallo, hier ist ${name}. Bitte sprechen Sie.`,
  pl: (name) => `Cześć, tu ${name}. Słucham.`,
  no: (name) => `Hei, dette er ${name}. Bare snakk.`,
  sv: (name) => `Hej, det här är ${name}. Varsågod.`,
  it: (name) => `Ciao, sono ${name}. Prego.`,
  nl: (name) => `Hallo, dit is ${name}. Ga je gang.`,
};

export function localizedCallHello(language: unknown, name: string): string {
  const code = normalizeAgentLanguage(language);
  return (CALL_HELLO[code] || CALL_HELLO.en)(name);
}
