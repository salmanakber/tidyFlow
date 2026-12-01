import prisma from '@/lib/prisma';
import { saLog } from './logger';

export type WipeResult = {
  replies: number;
  sentEmails: number;
  analyses: number;
  contacts: number;
  groupMembers: number;
  groups: number;
  leads: number;
  campaigns: number;
  templateVersions: number;
  templates: number;
  schedulerRuns: number;
  schedulerJobs: number;
  logs: number;
  usageLogs: number;
  settings: number;
};

/** Wipe all AI Sales Agent operational data (FK-safe order). */
export async function wipeSalesAgentData(opts?: {
  keepSettings?: boolean;
  userId?: number;
}): Promise<WipeResult> {
  const keepSettings = opts?.keepSettings !== false;

  const [
    replies,
    sentEmails,
    analyses,
    contacts,
    groupMembers,
    groups,
  ] = await Promise.all([
    (prisma as any).saReply.deleteMany({}),
    (prisma as any).saSentEmail.deleteMany({}),
    (prisma as any).saAiAnalysis.deleteMany({}),
    (prisma as any).saContact.deleteMany({}),
    (prisma as any).saDiscoveryGroupMember.deleteMany({}),
    (prisma as any).saDiscoveryGroup.deleteMany({}),
  ]);

  // Clear campaign FK on leads before deleting leads/campaigns
  await (prisma as any).saLeadCompany.updateMany({ data: { campaignId: null } });
  const leads = await (prisma as any).saLeadCompany.deleteMany({});

  await (prisma as any).saCampaign.updateMany({ data: { templateId: null } });
  const campaigns = await (prisma as any).saCampaign.deleteMany({});

  const templateVersions = await (prisma as any).saEmailTemplateVersion.deleteMany({});
  // Children templates first (parentId cascade usually handles, but be explicit)
  const templates = await (prisma as any).saEmailTemplate.deleteMany({});

  const schedulerRuns = await (prisma as any).saSchedulerRun.deleteMany({});
  const schedulerJobs = await (prisma as any).saSchedulerJob.deleteMany({});
  const logs = await (prisma as any).saSystemLog.deleteMany({});
  const usageLogs = await (prisma as any).saAiUsageLog.deleteMany({});

  let settings = { count: 0 };
  if (!keepSettings) {
    settings = await (prisma as any).saModuleSetting.deleteMany({});
  }

  const result: WipeResult = {
    replies: replies.count,
    sentEmails: sentEmails.count,
    analyses: analyses.count,
    contacts: contacts.count,
    groupMembers: groupMembers.count,
    groups: groups.count,
    leads: leads.count,
    campaigns: campaigns.count,
    templateVersions: templateVersions.count,
    templates: templates.count,
    schedulerRuns: schedulerRuns.count,
    schedulerJobs: schedulerJobs.count,
    logs: logs.count,
    usageLogs: usageLogs.count,
    settings: settings.count,
  };

  try {
    await saLog({
      category: 'user',
      action: 'sales_agent_wiped',
      message: 'AI Sales Agent data wiped for clean restart',
      userId: opts?.userId,
      details: result,
    });
  } catch {
    /* log table may be empty after wipe */
  }

  return result;
}
