import prisma from '@/lib/prisma';
import { applyTaskAssigneesFromSheet } from '@/lib/google-sheets';
import { reconcileTaskAssignments } from '@/lib/task-assignments';
import { recordJobStart } from '@/lib/task-time-log';

const stamp = `assign-reconcile-${Date.now()}`;

async function seed() {
  const company = await prisma.company.create({
    data: { name: stamp },
  });
  const property = await prisma.property.create({
    data: {
      companyId: company.id,
      address: '1 Test Street',
      propertyType: 'apartment',
    },
  });
  const manager = await prisma.user.create({
    data: {
      email: `${stamp}-manager@example.test`,
      passwordHash: 'test',
      role: 'COMPANY_ADMIN',
      companyId: company.id,
      firstName: 'Manager',
    },
  });
  const cleanerA = await prisma.user.create({
    data: {
      email: `${stamp}-a@example.test`,
      passwordHash: 'test',
      role: 'CLEANER',
      companyId: company.id,
      firstName: 'A',
    },
  });
  const cleanerB = await prisma.user.create({
    data: {
      email: `${stamp}-b@example.test`,
      passwordHash: 'test',
      role: 'CLEANER',
      companyId: company.id,
      firstName: 'B',
    },
  });
  const task = await prisma.task.create({
    data: {
      companyId: company.id,
      propertyId: property.id,
      title: stamp,
      status: 'IN_PROGRESS',
      assignedUserId: cleanerA.id,
    },
  });
  const assignment = await prisma.taskAssignment.create({
    data: {
      taskId: task.id,
      userId: cleanerA.id,
      startedAt: new Date('2026-12-28T12:40:54.000Z'),
      trackerActive: true,
    },
  });
  return { company, property, manager, cleanerA, cleanerB, task, assignment };
}

async function cleanup(companyId: number) {
  await prisma.notification.deleteMany({
    where: { user: { companyId } },
  });
  await prisma.task.deleteMany({ where: { companyId } });
  await prisma.property.deleteMany({ where: { companyId } });
  await prisma.user.deleteMany({ where: { companyId } });
  await prisma.company.delete({ where: { id: companyId } });
}

describe('task assignment reconcile', () => {
  let ctx: Awaited<ReturnType<typeof seed>>;

  beforeAll(async () => {
    ctx = await seed();
  });

  afterAll(async () => {
    if (ctx?.company.id) await cleanup(ctx.company.id);
    await prisma.$disconnect();
  });

  it('keeps assignment id and started_at across repeated no-op syncs', async () => {
    await applyTaskAssigneesFromSheet(ctx.task.id, [ctx.cleanerA.id]);
    await applyTaskAssigneesFromSheet(ctx.task.id, [ctx.cleanerA.id]);
    const row = await prisma.taskAssignment.findUniqueOrThrow({
      where: { taskId_userId: { taskId: ctx.task.id, userId: ctx.cleanerA.id } },
    });
    expect(row.id).toBe(ctx.assignment.id);
    expect(row.startedAt?.toISOString()).toBe('2026-12-28T12:40:54.000Z');
    expect(row.trackerActive).toBe(true);
  });

  it('adds a cleaner without replacing the running assignment', async () => {
    await applyTaskAssigneesFromSheet(ctx.task.id, [ctx.cleanerA.id, ctx.cleanerB.id]);
    const rows = await prisma.taskAssignment.findMany({
      where: { taskId: ctx.task.id },
      orderBy: { userId: 'asc' },
    });
    expect(rows).toHaveLength(2);
    const original = rows.find((row) => row.userId === ctx.cleanerA.id);
    expect(original?.id).toBe(ctx.assignment.id);
    expect(original?.startedAt?.toISOString()).toBe('2026-12-28T12:40:54.000Z');
  });

  it('does not delete a running shift when that cleaner is removed or replaced', async () => {
    await applyTaskAssigneesFromSheet(ctx.task.id, [ctx.cleanerB.id]);
    const kept = await prisma.taskAssignment.findUnique({
      where: { taskId_userId: { taskId: ctx.task.id, userId: ctx.cleanerA.id } },
    });
    const added = await prisma.taskAssignment.findUnique({
      where: { taskId_userId: { taskId: ctx.task.id, userId: ctx.cleanerB.id } },
    });
    expect(kept?.id).toBe(ctx.assignment.id);
    expect(kept?.startedAt?.toISOString()).toBe('2026-12-28T12:40:54.000Z');
    expect(added).not.toBeNull();

    const flagged = await prisma.notification.findFirst({
      where: { userId: ctx.manager.id, type: 'assignment_retained' },
    });
    expect(flagged).not.toBeNull();
  });

  it('leaves assignments unchanged when the sheet cleaner cell is empty', async () => {
    const before = await prisma.taskAssignment.findMany({ where: { taskId: ctx.task.id } });
    await applyTaskAssigneesFromSheet(ctx.task.id, []);
    const after = await prisma.taskAssignment.findMany({ where: { taskId: ctx.task.id } });
    expect(after.map((row) => row.id).sort()).toEqual(before.map((row) => row.id).sort());
    expect(after.find((row) => row.userId === ctx.cleanerA.id)?.startedAt?.toISOString()).toBe(
      '2026-12-28T12:40:54.000Z'
    );
  });

  it('removes a cleaner who has no work data', async () => {
    await prisma.taskAssignment.update({
      where: { taskId_userId: { taskId: ctx.task.id, userId: ctx.cleanerB.id } },
      data: {
        startedAt: null,
        endedAt: null,
        trackerActive: false,
        onBreak: false,
        breakStartedAt: null,
        totalBreakMinutes: 0,
        durationMinutes: null,
        editedDurationMinutes: null,
        workSessions: undefined,
      },
    });
    await reconcileTaskAssignments({
      taskId: ctx.task.id,
      companyId: ctx.company.id,
      cleanerIds: [ctx.cleanerA.id],
      reason: 'test_remove_blank',
    });
    const gone = await prisma.taskAssignment.findUnique({
      where: { taskId_userId: { taskId: ctx.task.id, userId: ctx.cleanerB.id } },
    });
    expect(gone).toBeNull();
  });

  it('keeps started_at if Start commits while a sync tries to drop that cleaner', async () => {
    for (let i = 0; i < 8; i++) {
      await prisma.taskAssignment.deleteMany({
        where: { taskId: ctx.task.id, userId: ctx.cleanerB.id },
      });
      await prisma.taskAssignment.create({
        data: { taskId: ctx.task.id, userId: ctx.cleanerB.id },
      });
      const startedAt = new Date(`2026-12-28T13:00:0${i}.000Z`);
      const startWrite = recordJobStart({
        taskId: ctx.task.id,
        userId: ctx.cleanerB.id,
        companyId: ctx.company.id,
        at: startedAt,
      });
      const syncWrite = reconcileTaskAssignments({
        taskId: ctx.task.id,
        companyId: ctx.company.id,
        cleanerIds: [ctx.cleanerA.id],
        reason: 'test_race',
      });
      await Promise.allSettled([startWrite, syncWrite]);
      const row = await prisma.taskAssignment.findUnique({
        where: { taskId_userId: { taskId: ctx.task.id, userId: ctx.cleanerB.id } },
      });
      if (row?.startedAt) {
        expect(row.startedAt.toISOString()).toBe(startedAt.toISOString());
      }
    }
    const original = await prisma.taskAssignment.findUniqueOrThrow({
      where: { taskId_userId: { taskId: ctx.task.id, userId: ctx.cleanerA.id } },
    });
    expect(original.id).toBe(ctx.assignment.id);
    expect(original.startedAt?.toISOString()).toBe('2026-12-28T12:40:54.000Z');
  });

  it('keeps assignment id and started_at when Start races a no-op sheet sync', async () => {
    await prisma.taskAssignment.update({
      where: { id: ctx.assignment.id },
      data: {
        startedAt: null,
        endedAt: null,
        trackerActive: false,
        onBreak: false,
        breakStartedAt: null,
        totalBreakMinutes: 0,
        durationMinutes: null,
        workSessions: [],
      },
    });
    const startedAt = new Date('2026-12-28T14:00:00.000Z');
    await Promise.all([
      recordJobStart({
        taskId: ctx.task.id,
        userId: ctx.cleanerA.id,
        companyId: ctx.company.id,
        at: startedAt,
      }),
      applyTaskAssigneesFromSheet(ctx.task.id, [ctx.cleanerA.id]),
      applyTaskAssigneesFromSheet(ctx.task.id, [ctx.cleanerA.id]),
    ]);
    const row = await prisma.taskAssignment.findUniqueOrThrow({
      where: { taskId_userId: { taskId: ctx.task.id, userId: ctx.cleanerA.id } },
    });
    expect(row.id).toBe(ctx.assignment.id);
    expect(row.startedAt?.toISOString()).toBe(startedAt.toISOString());
    expect(row.trackerActive).toBe(true);
  });
});
