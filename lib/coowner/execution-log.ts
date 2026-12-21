import prisma from '@/lib/prisma';
import { requireCompanyId } from './scope';

export async function logExecution(input: {
  companyId: number;
  jobId?: number | null;
  workItemId?: number | null;
  agentId?: number | null;
  event: string;
  detail?: Record<string, unknown>;
}) {
  await prisma.coownerExecutionLog.create({
    data: {
      companyId: requireCompanyId(input.companyId),
      jobId: input.jobId ?? null,
      workItemId: input.workItemId ?? null,
      agentId: input.agentId ?? null,
      event: input.event,
      detail: input.detail as object | undefined,
    },
  });
}
