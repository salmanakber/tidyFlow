import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { requireCompanyId } from '@/lib/coowner/scope';
import { getRoleTemplate } from '@/lib/coowner/roles';

export const dynamic = 'force-dynamic';

function verifiedCount(rows: Array<{ evidence: unknown }>) {
  return rows.filter((row) => Boolean(row.evidence && typeof row.evidence === 'object' && (row.evidence as { verified?: boolean }).verified === true)).length;
}

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const companyId = requireCompanyId(actor.companyId);
    const agents = await prisma.coownerAgent.findMany({
      where: { companyId, status: { not: 'archived' }, name: { not: 'TidyFlow MCP' } },
      orderBy: { id: 'asc' },
    });
    const monthStart = new Date(new Date().toISOString().slice(0, 8) + '01');
    const data = [];
    for (const agent of agents) {
      const [completedRows, inProgress, pendingApprovals, failed, failedActions, unresolved, resolved, usage, current, lastAction] =
        await Promise.all([
          prisma.coownerWorkItem.findMany({
            where: { companyId, agentId: agent.id, status: 'completed' },
            select: { evidence: true },
          }),
          prisma.coownerWorkItem.count({
            where: {
              companyId,
              agentId: agent.id,
              status: { in: ['pending', 'planning', 'in_progress', 'waiting_approval', 'waiting_collab'] },
            },
          }),
          prisma.coownerApproval.count({ where: { companyId, agentId: agent.id, status: 'pending' } }),
          prisma.coownerWorkItem.count({ where: { companyId, agentId: agent.id, status: 'failed' } }),
          prisma.coownerAction.count({ where: { companyId, agentId: agent.id, status: 'failed' } }),
          prisma.coownerAttentionItem.count({ where: { companyId, agentId: agent.id, status: { in: ['open', 'acked'] } } }),
          prisma.coownerAttentionItem.count({ where: { companyId, agentId: agent.id, status: 'resolved' } }),
          prisma.coownerUsageDaily.aggregate({
            where: { companyId, agentId: agent.id, date: { gte: monthStart } },
            _sum: { creditsUsed: true, callCount: true, estimatedCostCents: true },
          }),
          prisma.coownerWorkItem.findFirst({
            where: { companyId, agentId: agent.id, status: { in: ['planning', 'in_progress', 'waiting_approval', 'waiting_collab'] } },
            orderBy: { updatedAt: 'desc' },
            select: { id: true, title: true, status: true },
          }),
          prisma.coownerAction.findFirst({
            where: { companyId, agentId: agent.id },
            orderBy: { id: 'desc' },
            select: { createdAt: true, resultSummary: true, toolName: true, status: true },
          }),
        ]);
      data.push({
        id: agent.id,
        name: agent.name,
        role: agent.role,
        roleLabel: getRoleTemplate(agent.role).label,
        status: agent.status,
        currentTask: current,
        completed: completedRows.length,
        verified: verifiedCount(completedRows),
        inProgress,
        pendingApprovals,
        failed,
        failedActions,
        unresolved,
        resolved,
        creditsUsed: usage._sum.creditsUsed || 0,
        costCents: usage._sum.estimatedCostCents || 0,
        lastActivity: lastAction,
      });
    }
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
