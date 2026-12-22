const KNOWN_ALIASES: Record<string, string[]> = {
  jani: ['johnny', 'jannie', 'janie', 'janni', 'jany', 'gianni', 'joni', 'jonny', 'jahni'],
  aria: ['arya', 'ariah', 'area'],
  nia: ['nea', 'niah', 'nya'],
  salman: ['salmon', 'salmaan', 'selman'],
  arman: ['armen', 'armand', 'armin'],
};

function clean(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function skeleton(value: string): string {
  return clean(value).replace(/[aeiouy]/g, '');
}

export function aliasesForName(name: string): string[] {
  const base = clean(name);
  if (!base) return [];
  const aliases = new Set<string>([base, ...(KNOWN_ALIASES[base] || [])]);
  if (base.endsWith('i') && base.length >= 4) {
    aliases.add(`${base.slice(0, -1)}y`);
    aliases.add(`${base.slice(0, -1)}ie`);
  }
  if (base.endsWith('y') && base.length >= 4) {
    aliases.add(`${base.slice(0, -1)}i`);
    aliases.add(`${base.slice(0, -1)}ie`);
  }
  return [...aliases];
}

export function vocabularyForAgents(names: string[]): string[] {
  const phrases = new Set<string>();
  for (const name of names) {
    const trimmed = String(name || '').trim();
    if (!trimmed) continue;
    phrases.add(trimmed);
    for (const alias of aliasesForName(trimmed)) phrases.add(alias);
  }
  return [...phrases].slice(0, 100);
}

export function nameMatchScore(token: string, name: string): number {
  const left = clean(token);
  const right = clean(name);
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (aliasesForName(right).includes(left)) return 0.96;
  if (right.length < 3 || left.length < 3) return 0;
  const leftBones = skeleton(left);
  const rightBones = skeleton(right);
  if (leftBones && leftBones === rightBones && left[0] === right[0]) return 0.9;
  if (left[0] === right[0] && Math.abs(left.length - right.length) <= 2) {
    const distance = editDistance(left, right);
    const allowed = right.length >= 6 ? 2 : 1;
    if (distance <= allowed) return 0.84;
    if (right.length <= 5 && distance <= 2 && leftBones[0] === rightBones[0]) return 0.78;
  }
  return 0;
}

function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j += 1) {
    let prev = rows[0];
    rows[0] = j;
    for (let i = 1; i <= a.length; i += 1) {
      const next = rows[i];
      rows[i] = a[i - 1] === b[j - 1] ? prev : Math.min(prev, rows[i], rows[i - 1]) + 1;
      prev = next;
    }
  }
  return rows[a.length];
}
