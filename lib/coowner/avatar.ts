export type AvatarType = 'photo' | 'stork';

export const STORK_FACES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

export function normalizeAvatarType(value: unknown): AvatarType {
  const raw = String(value || '');
  if (raw === 'photo') return 'photo';
  return 'stork';
}

export function avatarLookFor(input: { avatarType?: string | null; avatarUrl?: string | null }): AvatarType {
  const raw = String(input.avatarType || '');
  if (raw === 'photo') return 'photo';
  if (raw === 'stork' || raw === '3d_builtin' || raw === '3d_custom' || raw === 'realistic') return 'stork';
  return input.avatarUrl ? 'photo' : 'stork';
}

export function storkFaceFor(input: { avatarRef?: string | null; gender?: string | null }): string {
  const ref = String(input.avatarRef || '').trim();
  if (/^[a-h]$/.test(ref)) return ref;
  if (/^https?:\/\//i.test(ref) || ref.startsWith('/')) return ref.replace(/\.(json|bin)$/i, '');
  return input.gender === 'male' ? 'c' : 'a';
}

export function shouldUseStillPortrait(input: {
  avatarType?: string | null;
  webgl?: boolean;
  reducedMotion?: boolean;
  lowEnd?: boolean;
}): boolean {
  if (normalizeAvatarType(input.avatarType) === 'photo') return true;
  if (input.webgl === false || input.reducedMotion || input.lowEnd) return true;
  return false;
}

/** @deprecated Use shouldUseStillPortrait. Kept so older tests can move over. */
export function shouldUseOrb(input: {
  avatarType?: string | null;
  webgl?: boolean;
  reducedMotion?: boolean;
  lowEnd?: boolean;
}): boolean {
  return shouldUseStillPortrait(input);
}

export function avatarAssetsNeeded(avatarType?: string | null): boolean {
  return normalizeAvatarType(avatarType) === 'stork';
}

export function canAutoplayAvatarAudio(userGesture: boolean, readAloud: boolean): boolean {
  return Boolean(userGesture && readAloud);
}

export type AvatarProviderId = 'photo' | 'stork';

export function avatarProviderFor(avatarType?: string | null): AvatarProviderId {
  return normalizeAvatarType(avatarType) === 'photo' ? 'photo' : 'stork';
}
