export const OCULUS_VISEMES = [
  'viseme_sil',
  'viseme_PP',
  'viseme_FF',
  'viseme_TH',
  'viseme_DD',
  'viseme_kk',
  'viseme_CH',
  'viseme_SS',
  'viseme_nn',
  'viseme_RR',
  'viseme_aa',
  'viseme_E',
  'viseme_I',
  'viseme_O',
  'viseme_U',
];

export type AvatarType = 'orb' | '3d_builtin' | '3d_custom' | 'realistic';

export function normalizeAvatarType(value: unknown): AvatarType {
  const raw = String(value || 'orb');
  if (raw === '3d_builtin' || raw === '3d_custom' || raw === 'realistic') return raw;
  return 'orb';
}

export function shouldUseOrb(input: {
  avatarType?: string | null;
  webgl?: boolean;
  reducedMotion?: boolean;
  lowEnd?: boolean;
}): boolean {
  if (normalizeAvatarType(input.avatarType) === 'orb' || normalizeAvatarType(input.avatarType) === 'realistic') return true;
  if (input.webgl === false || input.reducedMotion || input.lowEnd) return true;
  return false;
}

export function avatarAssetsNeeded(avatarType?: string | null): boolean {
  const type = normalizeAvatarType(avatarType);
  return type === '3d_builtin' || type === '3d_custom';
}

export function canAutoplayAvatarAudio(userGesture: boolean, readAloud: boolean): boolean {
  return Boolean(userGesture && readAloud);
}

function morphNamesFromGlb(buffer: Buffer): string[] {
  if (buffer.length < 20 || buffer.toString('ascii', 0, 4) !== 'glTF') return [];
  const jsonLength = buffer.readUInt32LE(12);
  const json = buffer.slice(20, 20 + jsonLength).toString('utf8');
  const parsed = JSON.parse(json) as {
    meshes?: Array<{ extras?: { targetNames?: string[] }; primitives?: Array<{ extras?: { targetNames?: string[] } }> }>;
  };
  const names = new Set<string>();
  for (const mesh of parsed.meshes || []) {
    for (const name of mesh.extras?.targetNames || []) names.add(name);
    for (const primitive of mesh.primitives || []) {
      for (const name of primitive.extras?.targetNames || []) names.add(name);
    }
  }
  return [...names];
}

export function validateAvatarUpload(input: {
  filename: string;
  size: number;
  buffer: Buffer;
  rightsAccepted: boolean;
  morphMap?: Record<string, string> | null;
}): { ok: true } | { ok: false; message: string } {
  if (!/\.glb$/i.test(input.filename)) return { ok: false, message: 'Upload a .glb file only' };
  if (input.size > 15 * 1024 * 1024) return { ok: false, message: 'The model must be 15 MB or smaller' };
  if (!input.rightsAccepted) return { ok: false, message: 'Confirm you have the rights to use this model' };
  if (input.buffer.toString('ascii', 0, 4) !== 'glTF') return { ok: false, message: 'That file is not a valid .glb model' };
  const names = morphNamesFromGlb(input.buffer);
  const mapped = new Set([
    ...names,
    ...Object.values(input.morphMap || {}),
    ...Object.keys(input.morphMap || {}),
  ]);
  const missing = OCULUS_VISEMES.filter((name) => !names.includes(name) && !input.morphMap?.[name]);
  if (missing.length && !OCULUS_VISEMES.every((name) => mapped.has(name))) {
    return { ok: false, message: 'The model needs the 15 Oculus viseme morph targets, or a mapping for them' };
  }
  return { ok: true };
}

export type AvatarProviderId = 'orb' | 'talking-avatar' | 'realistic-hosted';

export function avatarProviderFor(avatarType?: string | null): AvatarProviderId {
  const type = normalizeAvatarType(avatarType);
  if (type === 'realistic') return 'realistic-hosted';
  if (type === '3d_builtin' || type === '3d_custom') return 'talking-avatar';
  return 'orb';
}
