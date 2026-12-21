import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { companyWorkforceHealth } from '@/lib/coowner/worker';
import prisma from '@/lib/prisma';
import { requireCompanyId } from '@/lib/coowner/scope';
import { displayWorkStatus } from '@/lib/coowner/work-deps';
import { listCompanyCollaborations } from '@/lib/coowner/collab-runtime';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const companyId = requireCompanyId(actor.companyId);
    const [company, companyJobs, work, collabs] = await Promise.all([
      companyWorkforceHealth(companyId),
      prisma.coownerJob.findMany({
        where: { companyId },
        orderBy: { id: 'desc' },
        take: 8,
        select: { id: true, status: true, attempts: true, lastError: true, updatedAt: true },
      }),
      prisma.coownerWorkItem.findMany({
        where: { companyId, status: { in: ['pending', 'planning', 'in_progress', 'waiting_approval', 'waiting_collab', 'failed'] } },
        orderBy: { id: 'desc' },
        take: 20,
        select: { id: true, status: true, title: true, evidence: true },
      }),
      listCompanyCollaborations(companyId),
    ]);
    return NextResponse.json({
      success: true,
      data: {
        company,
        platform: company,
        companyJobs,
        failedWork: company.failedWork,
        openWork: company.openWork,
        pauseReason: company.pauseReason,
        work: work.map((row) => ({
          ...row,
          displayStatus: displayWorkStatus({ status: row.status, evidence: row.evidence, paused: company.paused }),
        })),
        collaborations: collabs.map((row) => ({
          id: row.id,
          kind: row.kind,
          status: row.status,
          question: row.question,
          response: row.response,
          from: row.fromAgent.name,
          to: row.toAgent.name,
          createdAt: row.createdAt,
          answeredAt: row.answeredAt,
        })),
      },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
