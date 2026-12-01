import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSalesAgentAdmin, jsonOk, jsonError } from '@/lib/sales-agent/auth';
import { saLog } from '@/lib/sales-agent/logger';
import { appendGroupLeadsToCampaignSelected } from '@/lib/sales-agent/groups';
import { queueCampaignEmails } from '@/lib/sales-agent/campaign-queue';
import { buildFollowUpSchedule } from '@/lib/sales-agent/campaign-sequence';

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const gate = await requireSalesAgentAdmin(_request);
  if (gate instanceof NextResponse) return gate;

  const campaign = await (prisma as any).saCampaign.findUnique({
    where: { id: parseInt(params.id, 10) },
    include: {
      template: true,
      _count: { select: { leads: true, sentEmails: true } },
    },
  });
  if (!campaign) return jsonError('Campaign not found', 404);

  const emails = await (prisma as any).saSentEmail.findMany({
    where: { campaignId: campaign.id },
    select: {
      id: true,
      sequenceStep: true,
      deliveryStatus: true,
      scheduledFor: true,
      sentAt: true,
      recipientEmail: true,
      company: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });

  const byStatus: Record<string, number> = {};
  const byStep: Record<
    number,
    { sent: number; queued: number; failed: number; canceled: number; total: number }
  > = {};
  for (const e of emails) {
    const st = String(e.deliveryStatus || 'UNKNOWN');
    byStatus[st] = (byStatus[st] || 0) + 1;
    const step = Math.max(1, Number(e.sequenceStep) || 1);
    if (!byStep[step]) byStep[step] = { sent: 0, queued: 0, failed: 0, canceled: 0, total: 0 };
    byStep[step].total++;
    if (['SENT', 'DELIVERED', 'OPENED'].includes(st)) byStep[step].sent++;
    else if (['QUEUED', 'PENDING', 'RETRYING'].includes(st)) byStep[step].queued++;
    else if (['FAILED', 'BOUNCED'].includes(st)) byStep[step].failed++;
    else if (st === 'CANCELED') byStep[step].canceled++;
  }

  let selectedLeadIds: number[] = [];
  try {
    const cfg = campaign.discoveryConfig ? JSON.parse(campaign.discoveryConfig) : {};
    selectedLeadIds = Array.isArray(cfg.selectedLeadIds) ? cfg.selectedLeadIds.map(Number) : [];
  } catch {
    /* ignore */
  }

  const { buildCampaignSequenceProgress } = await import('@/lib/sales-agent/campaign-sequence');
  const sequenceProgress = buildCampaignSequenceProgress({
    followUpSchedule: campaign.followUpSchedule,
    templateId: campaign.templateId,
    startedAt: campaign.startedAt,
    status: campaign.status,
    emails,
  });

  return jsonOk({
    ...campaign,
    selectedLeadCount: selectedLeadIds.length,
    sequenceProgress,
    dashboard: {
      totalEmails: emails.length,
      byStatus,
      byStep,
      recent: emails.slice(0, 25),
      sent: (byStatus.SENT || 0) + (byStatus.DELIVERED || 0) + (byStatus.OPENED || 0),
      queued: (byStatus.QUEUED || 0) + (byStatus.PENDING || 0) + (byStatus.RETRYING || 0),
      failed: (byStatus.FAILED || 0) + (byStatus.BOUNCED || 0),
      canceled: byStatus.CANCELED || 0,
    },
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const gate = await requireSalesAgentAdmin(request);
  if (gate instanceof NextResponse) return gate;

  const id = parseInt(params.id, 10);
  const body = await request.json();
  const data: Record<string, unknown> = {};
  const fields = [
    'name',
    'language',
    'country',
    'templateId',
    'aiPrompt',
    'sendingLimit',
    'delayBetweenEmails',
    'maxEmailsPerDay',
    'discoveryMethod',
    'status',
  ];
  for (const f of fields) {
    if (body[f] !== undefined) {
      data[f] = body[f] === '' ? null : body[f];
    }
  }
  if (body.cities !== undefined) {
    data.cities = Array.isArray(body.cities) ? JSON.stringify(body.cities) : body.cities;
  }
  if (body.keywords !== undefined) {
    data.keywords = Array.isArray(body.keywords) ? JSON.stringify(body.keywords) : body.keywords;
  }
  if (body.followUpSchedule !== undefined) {
    data.followUpSchedule =
      typeof body.followUpSchedule === 'string'
        ? body.followUpSchedule
        : JSON.stringify(body.followUpSchedule);
  } else if (body.steps !== undefined) {
    data.followUpSchedule = buildFollowUpSchedule({
      steps: body.steps,
      fallbackTemplateId: body.templateId,
      skipIfReplied: body.skipIfReplied !== false,
    });
    try {
      const parsed = JSON.parse(String(data.followUpSchedule));
      if (parsed.steps?.[0]?.templateId) {
        data.templateId = Number(parsed.steps[0].templateId);
      }
    } catch {
      /* ignore */
    }
  }
  if (body.discoveryConfig !== undefined) {
    data.discoveryConfig =
      typeof body.discoveryConfig === 'string'
        ? body.discoveryConfig
        : JSON.stringify(body.discoveryConfig);
  }

  if (body.status === 'RUNNING') {
    data.startedAt = new Date();
    data.completedAt = null;
    data.lastError = null;
  }
  if (body.status === 'COMPLETED') data.completedAt = new Date();
  if (body.status === 'FAILED' && body.lastError) data.lastError = body.lastError;

  // Actions that don't need a field patch first
  if (body.action === 'queue_remaining') {
    if (Object.keys(data).length) {
      await (prisma as any).saCampaign.update({ where: { id }, data });
    }
    const result = await queueCampaignEmails(id, gate.userId, { onlyMissing: true });
    const campaign = await (prisma as any).saCampaign.findUnique({ where: { id } });
    return jsonOk({ ...campaign, queueResult: result });
  }

  /** Re-queue every sequence round for all leads (second pass through the full campaign). */
  if (body.action === 'resend_all_rounds') {
    if (Object.keys(data).length) {
      await (prisma as any).saCampaign.update({ where: { id }, data });
    }
    const result = await queueCampaignEmails(id, gate.userId, { forceResend: true });
    const campaign = await (prisma as any).saCampaign.findUnique({ where: { id } });
    return jsonOk({
      ...campaign,
      queueResult: result,
      message: result?.queued
        ? `Resend queued — ${result.queued} email(s) across all rounds for ${result.leadsQueued ?? 0} lead(s).`
        : 'No emails queued for resend.',
    });
  }

  /**
   * Expand flow: after finding more leads in a group, pull new email-ready leads
   * into this campaign and queue them starting at round 1 (sequence step 1+).
   * Already-queued leads are skipped via onlyMissing.
   */
  if (body.action === 'append_group_and_queue') {
    const discoveryGroupId = Number(body.discoveryGroupId);
    if (!discoveryGroupId) {
      return jsonError('discoveryGroupId is required', 400);
    }
    try {
      if (Object.keys(data).length) {
        await (prisma as any).saCampaign.update({ where: { id }, data });
      }
      const appended = await appendGroupLeadsToCampaignSelected({
        campaignId: id,
        discoveryGroupId,
      });
      const result = await queueCampaignEmails(id, gate.userId, { onlyMissing: true });
      await saLog({
        category: 'campaign',
        action: 'append_group_and_queue',
        message: `Campaign ${id}: added ${appended.addedLeadIds.length} new group leads, queued ${result?.queued ?? 0}`,
        entityType: 'SaCampaign',
        entityId: id,
        userId: gate.userId,
        details: { discoveryGroupId, appended, queueResult: result },
      });
      const refreshed = await (prisma as any).saCampaign.findUnique({ where: { id } });
      return jsonOk({
        ...refreshed,
        appendResult: appended,
        queueResult: result,
        message:
          appended.addedLeadIds.length > 0
            ? `Added ${appended.addedLeadIds.length} new lead(s) from group and queued from round 1.`
            : appended.groupEmailCount === 0
              ? 'No leads with email in that group yet. Expand discovery first, then sync again.'
              : 'No new leads to add — queued any remaining from existing selection.',
      });
    } catch (err: any) {
      return jsonError(err.message || 'Failed to append group leads', 400);
    }
  }

  const campaign = await (prisma as any).saCampaign.update({ where: { id }, data });

  if (body.status === 'RUNNING' || body.action === 'start') {
    await queueCampaignEmails(id, gate.userId);
  }

  return jsonOk(campaign);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const gate = await requireSalesAgentAdmin(request);
  if (gate instanceof NextResponse) return gate;

  const id = parseInt(params.id, 10);
  const campaign = await (prisma as any).saCampaign.findUnique({ where: { id } });
  if (!campaign) return jsonError('Not found', 404);
  if (campaign.status === 'RUNNING') {
    return jsonError('Pause the campaign before deleting');
  }

  const hard = request.nextUrl.searchParams.get('hard') === '1';

  if (hard) {
    // Keep historical emails/leads; only remove the campaign row
    await (prisma as any).saLeadCompany.updateMany({
      where: { campaignId: id },
      data: { campaignId: null },
    });
    await (prisma as any).saSentEmail.updateMany({
      where: { campaignId: id },
      data: { campaignId: null },
    });
    await (prisma as any).saCampaign.delete({ where: { id } });
    await saLog({
      category: 'campaign',
      action: 'campaign_deleted',
      message: `Deleted campaign ${campaign.name}`,
      entityType: 'SaCampaign',
      entityId: id,
      userId: gate.userId,
    });
    return jsonOk({ deleted: true });
  }

  await (prisma as any).saCampaign.update({
    where: { id },
    data: { status: 'COMPLETED', completedAt: new Date() },
  });
  return jsonOk({ archived: true });
}
