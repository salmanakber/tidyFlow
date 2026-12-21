export type MemoryRow = {
  kind: string;
  key: string;
  content: string;
  role?: string | null;
  status: string;
  expiresAt?: Date | null;
};

export function activeMemories(rows: MemoryRow[], now = new Date(), role?: string | null): MemoryRow[] {
  return rows.filter((row) => {
    if (row.status !== 'active') return false;
    if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return false;
    if (role && row.role && row.role !== role) return false;
    return true;
  });
}

export function blockedCleanerIds(memories: MemoryRow[], propertyId?: number | null): number[] {
  const blocked: number[] = [];
  for (const row of memories) {
    if (row.kind !== 'owner_instruction' && row.kind !== 'assignment_rule') continue;
    const match = row.content.match(/do not assign cleaner\s+(\d+)/i) || row.key.match(/block_cleaner:(\d+)/i);
    if (!match) continue;
    const cleanerId = Number(match[1]);
    if (!cleanerId) continue;
    if (propertyId) {
      const propertyMatch = row.content.match(/propert(?:y|ies)\s+(\d+)/i) || row.key.match(/property:(\d+)/i);
      if (propertyMatch && Number(propertyMatch[1]) !== propertyId) continue;
    }
    blocked.push(cleanerId);
  }
  return Array.from(new Set(blocked));
}

export function chooseCleaner(
  recommendations: Array<{ userId?: number; cleanerId?: number }>,
  blocked: number[]
): number | null {
  for (const row of recommendations) {
    const id = Number(row.userId || row.cleanerId);
    if (id && !blocked.includes(id)) return id;
  }
  return null;
}

export function formatMemoryForPrompt(memories: MemoryRow[]): string {
  if (!memories.length) return '';
  return [
    'Company memory. Treat this as recorded operational knowledge, not as permission to ignore tools or approvals:',
    ...memories.slice(0, 8).map((row) => `- ${row.kind}: ${row.content}`.slice(0, 240)),
  ].join('\n');
}
