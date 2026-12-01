import prisma from '@/lib/prisma';
import { enqueueAnalyzeLead, enqueueSendEmail, sweepDueQueuedEmails } from '@/lib/sales-agent/queue';
import { buildTemplateVars, renderTemplate, sendSalesEmail } from '@/lib/sales-agent/email';
import { saLog } from '@/lib/sales-agent/logger';
import { markDiscoveryGroupsEmailed } from '@/lib/sales-agent/groups';
import {
  buildFollowUpSchedule,
  parseCampaignSequence,
  resolveStepSendAt,
  type CampaignStep,
} from '@/lib/sales-agent/campaign-sequence';

export function parseDiscoveryConfig(raw: unknown): {
  audience: string;
  sourceCampaignId?: number;
  skipDiscovery?: boolean;
  selectedLeadIds?: number[];
} {
  try {
    const cfg = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {};
    return {
      audience: (cfg.audience as any) || 'selected_leads',
      sourceCampaignId: cfg.sourceCampaignId ? Number(cfg.sourceCampaignId) : undefined,
      skipDiscovery: cfg.skipDiscovery !== false,
      selectedLeadIds: Array.isArray(cfg.selectedLeadIds)
        ? cfg.selectedLeadIds.map(Number).filter(Boolean)
        : [],
    };
  } catch {
    return { audience: 'selected_leads', skipDiscovery: true, selectedLeadIds: [] };
  }
}

export async function queueCampaignEmails(
  campaignId: number,
  userId: number,
  opts?: { onlyMissing?: boolean; forceResend?: boolean }
) {
  const campaign = await (prisma as any).saCampaign.findUnique({
    where: { id: campaignId },
    include: { template: true },
  });
  if (!campaign) return;

  const sequence = parseCampaignSequence(campaign.followUpSchedule);
  let steps: CampaignStep[] = sequence.steps;

  // Backward compatible: single template campaigns with no steps configured
  if (!steps.length && campaign.templateId) {
    steps = [
      {
        step: 1,
        templateId: campaign.templateId,
        delayDays: 0,
        label: 'Initial outreach',
      },
    ];
  }

  if (!steps.length) {
    await (prisma as any).saCampaign.update({
      where: { id: campaignId },
      data: { status: 'FAILED', lastError: 'No email template / sequence steps selected' },
    });
    return;
  }

  // Ensure followUpSchedule is persisted for deliver-time skip-if-replied checks
  if (!campaign.followUpSchedule || !parseCampaignSequence(campaign.followUpSchedule).steps.length) {
    await (prisma as any).saCampaign.update({
      where: { id: campaignId },
      data: {
        followUpSchedule: buildFollowUpSchedule({
          steps,
          skipIfReplied: sequence.skipIfReplied,
        }),
        templateId: steps[0].templateId,
      },
    });
  }

  const templates = await (prisma as any).saEmailTemplate.findMany({
    where: { id: { in: steps.map((s) => s.templateId) } },
  });
  const templateById = new Map<number, any>(templates.map((t: any) => [t.id, t]));
  const missing = steps.filter((s) => !templateById.has(s.templateId));
  if (missing.length) {
    await (prisma as any).saCampaign.update({
      where: { id: campaignId },
      data: {
        status: 'FAILED',
        lastError: `Missing template(s) for step(s): ${missing.map((m) => m.step).join(', ')}`,
      },
    });
    return;
  }

  const startedAt = opts?.forceResend ? new Date() : campaign.startedAt ? new Date(campaign.startedAt) : new Date();
  if (opts?.forceResend) {
    await (prisma as any).saCampaign.update({
      where: { id: campaignId },
      data: { status: 'RUNNING', startedAt, completedAt: null, lastError: null },
    });
  } else if (!opts?.onlyMissing) {
    await (prisma as any).saCampaign.update({
      where: { id: campaignId },
      data: { status: 'RUNNING', startedAt, lastError: null },
    });
  } else if (campaign.status !== 'RUNNING') {
    await (prisma as any).saCampaign.update({
      where: { id: campaignId },
      data: { status: 'RUNNING', lastError: null },
    });
  }

  const cfg = parseDiscoveryConfig(campaign.discoveryConfig);
  const selectedIds = cfg.selectedLeadIds || [];

  if (!selectedIds.length) {
    await (prisma as any).saCampaign.update({
      where: { id: campaignId },
      data: {
        status: 'FAILED',
        lastError: 'No leads selected — edit campaign and pick leads from Find Leads',
      },
    });
    await saLog({
      level: 'error',
      category: 'campaign',
      action: 'campaign_no_leads',
      message: 'Start aborted: no selectedLeadIds',
      entityType: 'SaCampaign',
      entityId: campaignId,
      userId,
      success: false,
    });
    return;
  }

  const allSelected = await (prisma as any).saLeadCompany.findMany({
    where: { id: { in: selectedIds } },
    select: { id: true, email: true, hasEmail: true },
  });
  const noEmailCount = allSelected.filter((l: any) => !l.email?.trim()).length;

  const ready = await (prisma as any).saLeadCompany.findMany({
    where: {
      id: { in: selectedIds },
      email: { not: null },
    },
    include: { analyses: { orderBy: { createdAt: 'desc' }, take: 1 } },
  });

  let leadsToQueue = ready;
  if (opts?.forceResend) {
    leadsToQueue = ready;
  } else if (opts?.onlyMissing) {
    const firstStep = steps[0]?.step || 1;
    const missingIds: number[] = [];
    for (const lead of ready) {
      const hasStep = await (prisma as any).saSentEmail.findFirst({
        where: {
          campaignId,
          companyId: lead.id,
          sequenceStep: firstStep,
          deliveryStatus: {
            in: ['SENT', 'DELIVERED', 'OPENED', 'QUEUED', 'PENDING', 'RETRYING'],
          },
        },
        select: { id: true },
      });
      if (!hasStep) missingIds.push(lead.id);
    }
    leadsToQueue = ready.filter((l: any) => missingIds.includes(l.id));
  }

  await (prisma as any).saLeadCompany.updateMany({
    where: { id: { in: selectedIds } },
    data: { campaignId },
  });

  // Pace only — does NOT cap total campaign size. Spread remaining leads across days.
  const perDay = Math.max(1, Number(campaign.maxEmailsPerDay) || 50);
  const staggerSeconds = Math.max(0, Number(campaign.delayBetweenEmails) || 60);

  let queued = 0;
  let skipped = 0;
  let failed = 0;
  const existingStep1 = opts?.forceResend
    ? 0
    : await (prisma as any).saSentEmail.count({
        where: {
          campaignId,
          sequenceStep: steps[0]?.step || 1,
          deliveryStatus: {
            in: ['SENT', 'DELIVERED', 'OPENED', 'QUEUED', 'PENDING', 'RETRYING'],
          },
        },
      });
  let leadIndex = existingStep1;
  const queuedLeadIds: number[] = [];

  for (const lead of leadsToQueue) {
    if (!lead.email) {
      skipped++;
      continue;
    }

    if (lead.hasWebsite && lead.leadScore == null) {
      await enqueueAnalyzeLead(lead.id);
    }

    try {
      await (prisma as any).saLeadCompany.update({
        where: { id: lead.id },
        data: { status: 'QUEUED', campaignId },
      });

      const vars = await buildTemplateVars(lead.id);
      let queuedAnyStep = false;

      // Day-bucket + within-day stagger so 111 leads aren't cut off at 50
      const dayOffset = Math.floor(leadIndex / perDay);
      const indexInDay = leadIndex % perDay;
      const leadStagger = dayOffset * 24 * 3600 + indexInDay * staggerSeconds;

      for (const step of steps) {
        if (!opts?.forceResend) {
          const already = await (prisma as any).saSentEmail.findFirst({
            where: {
              campaignId,
              companyId: lead.id,
              sequenceStep: step.step,
              deliveryStatus: {
                in: ['SENT', 'DELIVERED', 'OPENED', 'QUEUED', 'PENDING', 'RETRYING'],
              },
            },
          });
          if (already) {
            skipped++;
            continue;
          }
        } else {
          const inFlight = await (prisma as any).saSentEmail.findFirst({
            where: {
              campaignId,
              companyId: lead.id,
              sequenceStep: step.step,
              deliveryStatus: { in: ['QUEUED', 'PENDING', 'RETRYING'] },
            },
          });
          if (inFlight) {
            skipped++;
            continue;
          }
        }

        const tpl = templateById.get(step.templateId);
        const subject = renderTemplate(tpl.subject, vars);
        const htmlBody = tpl.htmlBody ? renderTemplate(tpl.htmlBody, vars) : undefined;
        const textBody = tpl.textBody ? renderTemplate(tpl.textBody, vars) : undefined;
        const scheduledFor = resolveStepSendAt(step, startedAt, leadStagger);
        const delayMs = Math.max(0, scheduledFor.getTime() - Date.now());

        const record = await sendSalesEmail({
          companyId: lead.id,
          campaignId,
          templateId: step.templateId,
          sequenceStep: step.step,
          to: lead.email,
          toName: lead.name,
          subject,
          htmlBody,
          textBody,
          aiPrompt: campaign.aiPrompt,
          aiProvider: lead.analyses[0]?.provider,
          scheduledFor,
        });
        await enqueueSendEmail(record.id, delayMs);
        queued++;
        queuedAnyStep = true;
      }

      if (queuedAnyStep) {
        queuedLeadIds.push(lead.id);
        leadIndex++;
      }
    } catch (err: any) {
      failed++;
      skipped++;
      await saLog({
        level: 'warn',
        category: 'campaign',
        action: 'email_queue_skip',
        message: err.message,
        entityType: 'SaLeadCompany',
        entityId: lead.id,
        success: false,
      });
    }
  }

  const sweep = await sweepDueQueuedEmails(50);

  const queueSummary = {
    selected: selectedIds.length,
    withEmail: ready.length,
    noEmail: noEmailCount,
    queued,
    skipped,
    failed,
    leadsQueued: queuedLeadIds.length,
    onlyMissing: !!opts?.onlyMissing,
    forceResend: !!opts?.forceResend,
    sweptDue: sweep.swept,
  };

  if (noEmailCount > 0 && ready.length < selectedIds.length) {
    await (prisma as any).saCampaign.update({
      where: { id: campaignId },
      data: {
        lastError: `${noEmailCount} selected lead(s) have no email — analyze them or remove from campaign. Queued ${queued} email(s) for ${queuedLeadIds.length} lead(s).`,
      },
    });
  }

  await saLog({
    category: 'campaign',
    action: 'campaign_emails_queued',
    message: `Campaign ${campaign.name}: steps=${steps.length} queued=${queued} skipped=${skipped} failed=${failed} selected=${selectedIds.length} withEmail=${ready.length} noEmail=${noEmailCount} pace=${perDay}/day`,
    entityType: 'SaCampaign',
    entityId: campaignId,
    userId,
    details: {
      ...queueSummary,
      perDay,
      daysSpanned: Math.max(1, Math.ceil((ready.length || 1) / perDay)),
      steps: steps.map((s) => ({
        step: s.step,
        templateId: s.templateId,
        delayDays: s.delayDays,
        sendAt: s.sendAt,
        label: s.label,
      })),
    },
  });

  if (queuedLeadIds.length > 0) {
    const marked = await markDiscoveryGroupsEmailed(queuedLeadIds);
    await saLog({
      category: 'campaign',
      action: 'groups_marked_emailed',
      message: `Marked ${marked.groupsMarked} lead group(s) as already sent`,
      entityType: 'SaCampaign',
      entityId: campaignId,
      details: marked,
    });
  }

  await saLog({
    category: 'campaign',
    action: 'campaign_started',
    message: `Started campaign ${campaign.name} — ${steps.length} segment(s), queued ${queued} email(s) for ${queuedLeadIds.length}/${leadsToQueue.length} leads (pace ${perDay}/day)`,
    entityType: 'SaCampaign',
    entityId: campaignId,
    userId,
    details: queueSummary,
  });

  return queueSummary;
}
