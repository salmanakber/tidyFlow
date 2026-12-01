import prisma from '@/lib/prisma';

export const HIGH_PRIORITY_METHOD = 'PRIORITY_REPLIES';
export const HIGH_PRIORITY_LABEL = '⭐ High priority — Replied';
const ALREADY_SENT_MARKER = ' · Already sent';

export function buildDiscoveryGroupLabel(input: {
  countries?: string[];
  cities?: string[];
  keywords?: string[];
  method?: string;
}) {
  const geo =
    [input.countries?.join(', '), input.cities?.slice(0, 3).join(', ')].filter(Boolean).join(' · ') ||
    'All locations';
  const kw = (input.keywords || []).slice(0, 2).join(', ') || 'leads';
  const when = new Date().toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${geo} — ${kw} (${when})`;
}

export async function createDiscoveryGroup(input: {
  method: string;
  countries?: string[];
  cities?: string[];
  keywords?: string[];
  totalChunks: number;
  userId?: number;
  status?: string;
  label?: string;
}) {
  return (prisma as any).saDiscoveryGroup.create({
    data: {
      label: input.label || buildDiscoveryGroupLabel(input),
      method: input.method,
      countries: JSON.stringify(input.countries || []),
      cities: JSON.stringify(input.cities || []),
      keywords: JSON.stringify(input.keywords || []),
      status: input.status || 'QUEUED',
      totalChunks: input.totalChunks,
      completedChunks: 0,
      createdCount: 0,
      skippedCount: 0,
      userId: input.userId || null,
    },
  });
}

/** Manual empty / named group for organizing leads */
export async function createManualGroup(input: {
  label: string;
  userId?: number;
  leadIds?: number[];
}) {
  const label = input.label.trim();
  if (!label) throw new Error('Group name is required');
  const group = await createDiscoveryGroup({
    method: 'MANUAL',
    label,
    totalChunks: 0,
    userId: input.userId,
    status: 'COMPLETED',
  });
  if (input.leadIds?.length) {
    // Assign moves leads out of any previous groups
    await assignLeadsToGroup({
      groupId: group.id,
      leadIds: input.leadIds,
      move: true,
    });
    await (prisma as any).saDiscoveryGroup.update({
      where: { id: group.id },
      data: { createdCount: input.leadIds.length },
    });
  }
  return group;
}

export async function addLeadsToDiscoveryGroup(groupId: number, leadIds: number[]) {
  const unique = Array.from(new Set(leadIds.filter(Boolean)));
  if (!unique.length) return 0;

  // Avoid unique-constraint noise: skip members already in the group
  const existing = await (prisma as any).saDiscoveryGroupMember.findMany({
    where: { groupId, companyId: { in: unique } },
    select: { companyId: true },
  });
  const already = new Set(existing.map((m: any) => m.companyId));
  const toAdd = unique.filter((id) => !already.has(id));
  if (!toAdd.length) return 0;

  await (prisma as any).saDiscoveryGroupMember.createMany({
    data: toAdd.map((companyId) => ({ groupId, companyId })),
    skipDuplicates: true,
  });
  return toAdd.length;
}

export async function removeLeadsFromDiscoveryGroup(groupId: number, leadIds: number[]) {
  const result = await (prisma as any).saDiscoveryGroupMember.deleteMany({
    where: { groupId, companyId: { in: leadIds } },
  });
  return result.count as number;
}

/** Assign leads to a group. Always removes them from other groups (move). */
export async function assignLeadsToGroup(input: {
  groupId: number;
  leadIds: number[];
  /** @deprecated Always moves now — kept for API compat */
  move?: boolean;
  removeFromGroupIds?: number[];
}) {
  const leadIds = Array.from(new Set(input.leadIds.map(Number).filter(Boolean)));
  if (!leadIds.length) return { added: 0, removed: 0 };

  // Always leave previous groups so a lead isn't duplicated across segments
  let removed = 0;
  if (input.removeFromGroupIds?.length) {
    const result = await (prisma as any).saDiscoveryGroupMember.deleteMany({
      where: {
        companyId: { in: leadIds },
        groupId: { in: input.removeFromGroupIds },
      },
    });
    removed = result.count;
  } else {
    const result = await (prisma as any).saDiscoveryGroupMember.deleteMany({
      where: {
        companyId: { in: leadIds },
        groupId: { not: input.groupId },
      },
    });
    removed = result.count;
  }

  const added = await addLeadsToDiscoveryGroup(input.groupId, leadIds);
  return { added, removed, groupId: input.groupId, leadIds };
}

export async function deleteDiscoveryGroup(groupId: number) {
  const group = await (prisma as any).saDiscoveryGroup.findUnique({ where: { id: groupId } });
  if (!group) throw new Error('Group not found');
  // Members cascade; leads stay. Priority group can be recreated.
  await (prisma as any).saDiscoveryGroup.delete({ where: { id: groupId } });
  return group;
}

export async function renameDiscoveryGroup(groupId: number, newLabel: string) {
  const label = String(newLabel || '').trim();
  if (!label) throw new Error('Group name is required');

  const group = await (prisma as any).saDiscoveryGroup.findUnique({ where: { id: groupId } });
  if (!group) throw new Error('Group not found');
  if (group.method === HIGH_PRIORITY_METHOD) {
    throw new Error('The high-priority replies group cannot be renamed');
  }

  const oldLabel = String(group.label || '');
  let suffix = '';
  const markerIdx = oldLabel.indexOf(ALREADY_SENT_MARKER);
  if (markerIdx >= 0) {
    suffix = oldLabel.slice(markerIdx);
  }
  const base = label.includes(ALREADY_SENT_MARKER) ? label : label.replace(/\s*·\s*Already sent.*$/i, '').trim();
  const finalLabel = suffix && !base.includes(ALREADY_SENT_MARKER) ? `${base}${suffix}` : base;

  return (prisma as any).saDiscoveryGroup.update({
    where: { id: groupId },
    data: { label: finalLabel },
  });
}

export async function ensureHighPriorityRepliesGroup(opts?: { backfill?: boolean }) {
  let group = await (prisma as any).saDiscoveryGroup.findFirst({
    where: { method: HIGH_PRIORITY_METHOD },
    orderBy: { id: 'asc' },
  });
  let created = false;
  if (!group) {
    group = await createDiscoveryGroup({
      method: HIGH_PRIORITY_METHOD,
      label: HIGH_PRIORITY_LABEL,
      totalChunks: 0,
      status: 'COMPLETED',
    });
    created = true;
  } else if (group.label !== HIGH_PRIORITY_LABEL) {
    group = await (prisma as any).saDiscoveryGroup.update({
      where: { id: group.id },
      data: { label: HIGH_PRIORITY_LABEL },
    });
  }

  if (created || opts?.backfill) {
    const replied = await (prisma as any).saLeadCompany.findMany({
      where: {
        OR: [
          { status: { in: ['REPLIED', 'CONVERTED'] } },
          { replyStatus: { not: null } },
          { replies: { some: {} } },
        ],
      },
      select: { id: true },
      take: 2000,
    });
    if (replied.length) {
      await addLeadsToDiscoveryGroup(
        group.id,
        replied.map((r: any) => r.id)
      );
    }
  }
  return group;
}

/** When a company replies, put them in the high-priority group */
export async function addLeadToHighPriorityGroup(companyId: number) {
  if (!companyId) return null;
  const group = await ensureHighPriorityRepliesGroup();
  await addLeadsToDiscoveryGroup(group.id, [companyId]);
  return group;
}

export async function recordDiscoveryChunkResult(
  groupId: number | undefined | null,
  result: { created?: number; skipped?: number; leads?: { id: number }[]; failed?: boolean }
) {
  if (!groupId) return;

  const existing = await (prisma as any).saDiscoveryGroup.findUnique({
    where: { id: groupId },
    select: { id: true, status: true },
  });
  if (!existing) return;

  // Always keep discovered companies in the lead group — even after admin Stop
  const leadIds = (result.leads || []).map((l) => l.id).filter(Boolean);
  if (leadIds.length) await addLeadsToDiscoveryGroup(groupId, leadIds);

  // Don't resume progress / autopilot after Stop — but do credit createdCount so Leads/group stay accurate
  if (existing.status === 'STOPPED' || existing.status === 'CANCELED') {
    if ((result.created || 0) > 0 || leadIds.length) {
      await (prisma as any).saDiscoveryGroup.update({
        where: { id: groupId },
        data: {
          createdCount: { increment: result.created || leadIds.length || 0 },
        },
      });
    }
    return;
  }

  const group = await (prisma as any).saDiscoveryGroup.update({
    where: { id: groupId },
    data: {
      completedChunks: { increment: 1 },
      createdCount: { increment: result.created || 0 },
      // Soft-fail / timeout chunks count as skipped so UI can show "0 new"
      skippedCount: { increment: (result.skipped || 0) + (result.failed ? 1 : 0) },
      status: 'RUNNING',
    },
  });

  // Clamp — timeout + late success can both report the same chunk
  const done = Math.min(
    Number(group.completedChunks) || 0,
    Math.max(1, Number(group.totalChunks) || 0)
  );
  if (group.totalChunks > 0 && Number(group.completedChunks) > group.totalChunks) {
    await (prisma as any).saDiscoveryGroup.update({
      where: { id: groupId },
      data: { completedChunks: group.totalChunks, status: 'COMPLETED' },
    });
  }

  if (group.totalChunks > 0 && done >= group.totalChunks) {
    await (prisma as any).saDiscoveryGroup.update({
      where: { id: groupId },
      data: { status: 'COMPLETED', completedChunks: group.totalChunks },
    });
    // Fire-and-forget offline autopilot (analyze + email) when group finishes
    try {
      const { runAutopilotForCompletedGroup } = await import('./autopilot');
      void runAutopilotForCompletedGroup(groupId).catch((err) => {
        console.warn('[SalesAgent] autopilot failed for group', groupId, err);
      });
    } catch (err) {
      console.warn('[SalesAgent] autopilot import failed', err);
    }
  }
}

/** Mark orphan RUNNING groups complete when no discover jobs remain for them. */
export async function reconcileStuckDiscoveryGroups(): Promise<{ fixed: number }> {
  const running = await (prisma as any).saDiscoveryGroup.findMany({
    where: { status: { in: ['RUNNING', 'QUEUED'] } },
    take: 20,
    orderBy: { updatedAt: 'asc' },
  });
  if (!running.length) return { fixed: 0 };

  let fixed = 0;
  for (const g of running) {
    const staleMs = Date.now() - new Date(g.updatedAt).getTime();
    const created = Number(g.createdCount) || 0;
    const done = Number(g.completedChunks) || 0;
    const total = Number(g.totalChunks) || 0;
    // Only auto-finish if group looks abandoned (no chunk progress for 8+ min)
    // or already has all chunks counted
    if (total > 0 && done >= total) {
      await (prisma as any).saDiscoveryGroup.update({
        where: { id: g.id },
        data: { status: 'COMPLETED', completedChunks: total },
      });
      fixed++;
      continue;
    }
    // Ghost progress (e.g. 93% · 0 companies) — close after 3 min idle so Autopilot can continue
    if (staleMs > 3 * 60 * 1000 && created === 0 && done >= 2) {
      await (prisma as any).saDiscoveryGroup.update({
        where: { id: g.id },
        data: {
          status: 'COMPLETED',
          completedChunks: Math.min(done, total || done),
        },
      });
      fixed++;
      continue;
    }
    if (staleMs > 8 * 60 * 1000 && done > 0) {
      await (prisma as any).saDiscoveryGroup.update({
        where: { id: g.id },
        data: {
          status: 'COMPLETED',
          // Keep real progress — don't fake 100%, but unblock UI
          completedChunks: Math.min(done, total || done),
        },
      });
      fixed++;
    }
  }
  return { fixed };
}

function mapGroup(g: any) {
  const emailedCount = g.emailedCount ?? 0;
  const memberCount = g._count?.members ?? 0;
  const alreadySent = g.alreadySent != null ? !!g.alreadySent : emailedCount > 0;
  return {
    ...g,
    memberCount,
    emailedCount,
    alreadySent,
    countries: safeJson(g.countries, []),
    cities: safeJson(g.cities, []),
    keywords: safeJson(g.keywords, []),
    isPriority: g.method === HIGH_PRIORITY_METHOD,
    progressPct:
      g.totalChunks > 0 ? Math.min(100, Math.round((g.completedChunks / g.totalChunks) * 100)) : 0,
  };
}

export async function listDiscoveryGroups(limit = 50) {
  await ensureHighPriorityRepliesGroup();
  const groups = await (prisma as any).saDiscoveryGroup.findMany({
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: {
      _count: { select: { members: true } },
    },
  });

  const groupIds = groups.map((g: any) => g.id);
  let emailedMap = new Map<number, number>();
  if (groupIds.length) {
    // Lightweight aggregate — do NOT load every member row (that was freezing Outreach)
    const emailed = await (prisma as any).saDiscoveryGroupMember.groupBy({
      by: ['groupId'],
      where: {
        groupId: { in: groupIds },
        company: { emailSentCount: { gt: 0 } },
      },
      _count: { _all: true },
    });
    emailedMap = new Map(
      emailed.map((row: any) => [row.groupId, row._count?._all ?? row._count ?? 0])
    );
  }

  const mapped = groups.map((g: any) =>
    mapGroup({
      ...g,
      emailedCount: emailedMap.get(g.id) || 0,
      alreadySent:
        (emailedMap.get(g.id) || 0) > 0 || String(g.label || '').includes(ALREADY_SENT_MARKER),
    })
  );
  // Priority group always first
  mapped.sort((a: any, b: any) => {
    if (a.isPriority && !b.isPriority) return -1;
    if (!a.isPriority && b.isPriority) return 1;
    return 0;
  });
  return mapped;
}

/**
 * After a campaign emails leads, mark every discovery group that contains them
 * so the UI shows an "Already sent" label (and bump if emailed again).
 */
export async function markDiscoveryGroupsEmailed(companyIds: number[]) {
  const ids = Array.from(new Set(companyIds.map(Number).filter(Boolean)));
  if (!ids.length) return { groupsMarked: 0 };

  const memberships = await (prisma as any).saDiscoveryGroupMember.findMany({
    where: { companyId: { in: ids } },
    select: { groupId: true },
  });
  const groupIds = Array.from(new Set(memberships.map((m: any) => m.groupId)));
  if (!groupIds.length) return { groupsMarked: 0 };

  const groups = await (prisma as any).saDiscoveryGroup.findMany({
    where: { id: { in: groupIds } },
    select: { id: true, label: true, method: true },
  });

  let groupsMarked = 0;
  for (const g of groups) {
    if (g.method === HIGH_PRIORITY_METHOD) continue;
    let label = String(g.label || '');
    // Second (or later) campaign wave: make the label explicit
    if (label.includes(ALREADY_SENT_MARKER)) {
      if (!label.includes(' · Sent again')) {
        label = `${label.replace(ALREADY_SENT_MARKER, '')}${ALREADY_SENT_MARKER} · Sent again`;
        await (prisma as any).saDiscoveryGroup.update({
          where: { id: g.id },
          data: { label },
        });
        groupsMarked++;
      }
    } else {
      await (prisma as any).saDiscoveryGroup.update({
        where: { id: g.id },
        data: { label: `${label}${ALREADY_SENT_MARKER}` },
      });
      groupsMarked++;
    }
  }
  return { groupsMarked, groupIds };
}

function safeJson(raw: unknown, fallback: any) {
  if (!raw) return fallback;
  try {
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
}

export async function getLeadIdsInGroup(groupId: number): Promise<number[]> {
  const members = await (prisma as any).saDiscoveryGroupMember.findMany({
    where: { groupId },
    select: { companyId: true },
  });
  return members.map((m: any) => m.companyId);
}

/** Lead IDs in a group that already have a contactable email (ready for campaigns). */
export async function getGroupLeadIdsWithEmail(groupId: number): Promise<number[]> {
  const ids = await getLeadIdsInGroup(groupId);
  if (!ids.length) return [];
  const rows = await (prisma as any).saLeadCompany.findMany({
    where: {
      id: { in: ids },
      email: { not: null },
      hasEmail: true,
    },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map((r: any) => Number(r.id));
}

/**
 * Merge group leads (with email) into a campaign's selectedLeadIds.
 * Returns which IDs were newly added (useful for round-1 queue of only new leads).
 */
export async function appendGroupLeadsToCampaignSelected(opts: {
  campaignId: number;
  discoveryGroupId: number;
}): Promise<{
  selectedLeadIds: number[];
  addedLeadIds: number[];
  alreadySelected: number;
  groupEmailCount: number;
}> {
  const campaign = await (prisma as any).saCampaign.findUnique({
    where: { id: opts.campaignId },
    select: { id: true, discoveryConfig: true },
  });
  if (!campaign) throw new Error('Campaign not found');

  const group = await (prisma as any).saDiscoveryGroup.findUnique({
    where: { id: opts.discoveryGroupId },
    select: { id: true },
  });
  if (!group) throw new Error('Discovery group not found');

  const withEmail = await getGroupLeadIdsWithEmail(opts.discoveryGroupId);
  let cfg: Record<string, unknown> = {};
  try {
    cfg =
      typeof campaign.discoveryConfig === 'string'
        ? JSON.parse(campaign.discoveryConfig || '{}')
        : campaign.discoveryConfig || {};
  } catch {
    cfg = {};
  }

  const existing = Array.isArray(cfg.selectedLeadIds)
    ? (cfg.selectedLeadIds as unknown[]).map(Number).filter(Boolean)
    : [];
  const existingSet = new Set(existing);
  const addedLeadIds = withEmail.filter((id) => !existingSet.has(id));
  const selectedLeadIds = Array.from(new Set([...existing, ...withEmail]));

  const nextCfg = {
    ...cfg,
    audience: cfg.audience || 'selected_leads',
    skipDiscovery: true,
    selectedLeadIds,
    sourceDiscoveryGroupId: opts.discoveryGroupId,
  };

  await (prisma as any).saCampaign.update({
    where: { id: opts.campaignId },
    data: { discoveryConfig: JSON.stringify(nextCfg) },
  });

  return {
    selectedLeadIds,
    addedLeadIds,
    alreadySelected: existing.length,
    groupEmailCount: withEmail.length,
  };
}
