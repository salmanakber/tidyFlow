/**
 * Offline autopilot: after a discovery group finishes, optionally
 * analyze leads and queue emails into the configured campaign —
 * no third-party sales tools required.
 */
import prisma from '@/lib/prisma';
import { getSalesAgentAIConfig, getSetting } from './config';
import { enqueueBulkAnalyze } from './queue';
import { appendGroupLeadsToCampaignSelected } from './groups';
import { queueCampaignEmails } from './campaign-queue';
import { saLog } from './logger';

export async function getAutopilotCampaignId(): Promise<number | null> {
  const cfg = await getSalesAgentAIConfig();
  if (cfg.autopilotCampaignId && cfg.autopilotCampaignId > 0) return cfg.autopilotCampaignId;
  const raw = await getSetting('autopilot_campaign_id');
  const id = Number(raw || 0);
  return id > 0 ? id : null;
}

export async function runAutopilotForCompletedGroup(groupId: number): Promise<{
  analyzed: number;
  emailed: boolean;
  campaignId: number | null;
  queueSummary?: unknown;
}> {
  const ai = await getSalesAgentAIConfig();
  const result: {
    analyzed: number;
    emailed: boolean;
    campaignId: number | null;
    queueSummary?: unknown;
  } = { analyzed: 0, emailed: false, campaignId: null };

  const members = await (prisma as any).saDiscoveryGroupMember.findMany({
    where: { groupId },
    select: {
      company: {
        select: {
          id: true,
          hasWebsite: true,
          website: true,
          email: true,
          leadScore: true,
          crawlStatus: true,
        },
      },
    },
    take: 2000,
  });

  const leads = members.map((m: any) => m.company).filter(Boolean);

  if (ai.autoAnalyze) {
    const toAnalyze = leads
      .filter(
        (l: any) =>
          (l.hasWebsite || l.website) &&
          l.leadScore == null &&
          l.crawlStatus !== 'running'
      )
      .map((l: any) => l.id);
    if (toAnalyze.length) {
      await enqueueBulkAnalyze(toAnalyze.slice(0, 80));
      result.analyzed = Math.min(toAnalyze.length, 80);
    }
  }

  if (ai.autoEmailGeneration) {
    const campaignId = await getAutopilotCampaignId();
    result.campaignId = campaignId;
    if (campaignId) {
      try {
        await appendGroupLeadsToCampaignSelected({
          campaignId,
          discoveryGroupId: groupId,
        });
        const queueSummary = await queueCampaignEmails(campaignId, 0, {
          onlyMissing: true,
        });
        result.emailed = true;
        result.queueSummary = queueSummary;
      } catch (err: any) {
        await saLog({
          level: 'warn',
          category: 'campaign',
          action: 'autopilot_email_failed',
          message: err?.message || 'Autopilot email queue failed',
          entityType: 'SaDiscoveryGroup',
          entityId: groupId,
          success: false,
          details: { campaignId },
        });
      }
    }
  }

  await saLog({
    category: 'job',
    action: 'autopilot_group_complete',
    message: `Autopilot after group ${groupId}: analyze=${result.analyzed} email=${result.emailed}`,
    entityType: 'SaDiscoveryGroup',
    entityId: groupId,
    details: result,
  });

  return result;
}
