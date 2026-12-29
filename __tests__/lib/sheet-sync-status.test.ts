process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = 'sheet-status@example.test';
process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = 'dummy-key';

const mockSheet = {
  mode: 'master' as 'master' | 'mapped',
  taskStatus: 'ASSIGNED',
  propertyId: 'P1',
  action: 'add',
  cleanerEmail: 'sheet-status-cleaner@example.test',
  failWrites: false,
  writes: [] as Array<{ range: string; value: unknown }>,
};

jest.mock('googleapis', () => {
  const headersFor = (range: string) => {
    if (range.includes('Properties')) {
      return [['Property ID', 'Address', 'Postcode', 'Property Type', 'Unit Count', 'Active']];
    }
    if (mockSheet.mode === 'mapped') {
      return [['Property Ref', 'Job Title', 'Job Status', 'Cleaner', 'Row Action', 'Job Key']];
    }
    return [[
      'Task ID',
      'Property ID',
      'Title',
      'Description',
      'Scheduled Date',
      'Move In Date',
      'Status',
      'Assigned User Email',
      'Budget',
      'Unique ID',
    ]];
  };

  const valuesGet = async ({ range }: { range: string }) => {
    if (range.includes('!1:1')) {
      return { data: { values: headersFor(range) } };
    }
    if (range.includes('Properties')) {
      return {
        data: {
          values: [
            ['P1', '1 Test Street', 'AB1 2CD', 'apartment', '1', 'yes'],
            ['P2', '2 Other Street', 'AB1 2CE', 'apartment', '1', 'yes'],
          ],
        },
      };
    }
    if (mockSheet.mode === 'mapped') {
      return {
        data: {
          values: [[
            mockSheet.propertyId,
            'Sheet status job',
            mockSheet.taskStatus,
            mockSheet.cleanerEmail,
            mockSheet.action,
            'T-STATUS',
          ]],
        },
      };
    }
    return {
      data: {
        values: [[
          'T-STATUS',
          mockSheet.propertyId,
          'Sheet status job',
          '',
          '',
          '',
          mockSheet.taskStatus,
          mockSheet.cleanerEmail,
          '',
          'T-STATUS',
        ]],
      },
    };
  };

  return {
    google: {
      auth: { GoogleAuth: class GoogleAuth {} },
      sheets: () => ({
        spreadsheets: {
          values: {
            get: valuesGet,
            batchUpdate: async ({
              requestBody,
            }: {
              requestBody: { data: Array<{ range: string; values: unknown[][] }> };
            }) => {
              if (mockSheet.failWrites) {
                throw new Error('sheet write failed');
              }
              for (const item of requestBody.data || []) {
                const value = item.values?.[0]?.[0];
                mockSheet.writes.push({ range: item.range, value });
                if (value === 'IN_PROGRESS' || value === 'SUBMITTED' || value === 'ASSIGNED') {
                  mockSheet.taskStatus = String(value);
                }
              }
              return { data: {} };
            },
          },
        },
      }),
      drive: () => ({}),
    },
  };
});

import prisma from '@/lib/prisma';
import { handleTrackerAction } from '@/lib/task-tracker';
import { syncCompanyGoogleSheet } from '@/lib/google-sheets';
import { getPendingSheetStatusWrite } from '@/lib/sheet-sync-guards';

const stamp = `sheet-status-${Date.now()}`;

async function waitOutOutboundGuard() {
  await new Promise((resolve) => setTimeout(resolve, 1900));
}

async function waitForSheetWrite(value: string) {
  for (let i = 0; i < 40; i++) {
    if (mockSheet.writes.some((row) => row.value === value)) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Sheet write for ${value} did not happen`);
}

describe('sheet sync status guards', () => {
  let companyId = 0;
  let managerId = 0;
  let cleanerId = 0;
  let property1Id = 0;
  let property2Id = 0;
  let taskId = 0;

  async function seed(mode: 'master' | 'mapped') {
    mockSheet.mode = mode;
    mockSheet.taskStatus = 'ASSIGNED';
    mockSheet.propertyId = 'P1';
    mockSheet.action = 'add';
    mockSheet.failWrites = false;
    mockSheet.writes = [];
    mockSheet.cleanerEmail = `${stamp}-${mode}-cleaner@example.test`;

    const company = await prisma.company.create({ data: { name: `${stamp}-${mode}` } });
    companyId = company.id;
    const property1 = await prisma.property.create({
      data: {
        companyId,
        address: '1 Test Street',
        propertyType: 'apartment',
        notes: 'sheet:P1',
        latitude: 51.5,
        longitude: -0.1,
      },
    });
    const property2 = await prisma.property.create({
      data: {
        companyId,
        address: '2 Other Street',
        propertyType: 'apartment',
        notes: 'sheet:P2',
        latitude: 51.51,
        longitude: -0.11,
      },
    });
    property1Id = property1.id;
    property2Id = property2.id;
    const manager = await prisma.user.create({
      data: {
        email: `${stamp}-${mode}-manager@example.test`,
        passwordHash: 'test',
        role: 'COMPANY_ADMIN',
        companyId,
        firstName: 'Manager',
      },
    });
    managerId = manager.id;
    const cleaner = await prisma.user.create({
      data: {
        email: mockSheet.cleanerEmail,
        passwordHash: 'test',
        role: 'CLEANER',
        companyId,
        firstName: 'Cleaner',
      },
    });
    cleanerId = cleaner.id;
    const task = await prisma.task.create({
      data: {
        companyId,
        propertyId: property1.id,
        title: 'Sheet status job',
        status: 'ASSIGNED',
        uniqueIdentifier: 'T-STATUS',
        assignedUserId: cleaner.id,
        checklistAcknowledgedAt: new Date(),
      },
    });
    taskId = task.id;
    await prisma.taskAssignment.create({ data: { taskId, userId: cleaner.id } });
    await prisma.companyGoogleSheet.create({
      data:
        mode === 'master'
          ? {
              companyId,
              spreadsheetId: `${stamp}-master`,
              spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${stamp}-master`,
              propertiesTab: 'Properties',
              tasksTab: 'Tasks',
              syncEnabled: true,
            }
          : {
              companyId,
              spreadsheetId: `${stamp}-mapped`,
              spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${stamp}-mapped`,
              tasksTab: 'Jobs',
              propertyIdColumn: 'Property Ref',
              actionColumn: 'Row Action',
              tasksMapping: JSON.stringify({
                columnMapping: {
                  'Job Title': 'title',
                  'Job Status': 'status',
                  Cleaner: 'assignedUserEmail',
                  'Job Key': 'uniqueIdentifier',
                },
              }),
              syncEnabled: true,
            },
    });
  }

  async function cleanup() {
    if (!companyId) return;
    await prisma.workingHoursSubmission.deleteMany({ where: { companyId } });
    await prisma.timeAuditEvent.deleteMany({ where: { companyId } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { user: { companyId } } });
    await prisma.task.deleteMany({ where: { companyId } });
    await prisma.property.deleteMany({ where: { companyId } });
    await prisma.user.deleteMany({ where: { companyId } });
    await prisma.companyGoogleSheet.deleteMany({ where: { companyId } });
    await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
    companyId = 0;
  }

  afterEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('writes tracker start and submit to a master sheet and keeps SUBMITTED after sync', async () => {
    await seed('master');
    await handleTrackerAction({
      taskId,
      userId: cleanerId,
      companyId,
      action: 'start',
      cleanerName: 'Cleaner',
    });
    await waitForSheetWrite('IN_PROGRESS');
    expect(mockSheet.writes.every((row) => row.value === 'IN_PROGRESS')).toBe(true);

    await handleTrackerAction({
      taskId,
      userId: cleanerId,
      companyId,
      action: 'submit',
      cleanerName: 'Cleaner',
    });
    await waitForSheetWrite('SUBMITTED');
    expect(mockSheet.writes.every((row) => row.value === 'IN_PROGRESS' || row.value === 'SUBMITTED')).toBe(true);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).status).toBe('SUBMITTED');

    mockSheet.taskStatus = 'ASSIGNED';
    await waitOutOutboundGuard();
    await syncCompanyGoogleSheet(companyId);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).status).toBe('SUBMITTED');
  });

  it('does not change status, including ARCHIVED, or property while a shift is open', async () => {
    await seed('master');
    await handleTrackerAction({
      taskId,
      userId: cleanerId,
      companyId,
      action: 'start',
      cleanerName: 'Cleaner',
    });

    mockSheet.taskStatus = 'ARCHIVED';
    mockSheet.propertyId = 'P2';
    await waitOutOutboundGuard();
    await syncCompanyGoogleSheet(companyId);
    await syncCompanyGoogleSheet(companyId);

    const task = await prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    expect(task.status).toBe('IN_PROGRESS');
    expect(task.propertyId).toBe(property1Id);
    expect(task.propertyId).not.toBe(property2Id);

    const notes = await prisma.notification.findMany({
      where: { userId: managerId, type: 'sheet_sync_warning' },
    });
    const openShiftNotes = notes.filter((row) =>
      String(row.metadata || '').includes('"sheetOpenShiftBlocked":true')
    );
    expect(openShiftNotes).toHaveLength(1);
  });

  it('keeps the database status when the sheet write fails', async () => {
    await seed('master');
    mockSheet.failWrites = true;
    await handleTrackerAction({
      taskId,
      userId: cleanerId,
      companyId,
      action: 'start',
      cleanerName: 'Cleaner',
    });
    await handleTrackerAction({
      taskId,
      userId: cleanerId,
      companyId,
      action: 'submit',
      cleanerName: 'Cleaner',
    });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).status).toBe('SUBMITTED');
    expect((await getPendingSheetStatusWrite(taskId))?.status).toBe('SUBMITTED');

    mockSheet.taskStatus = 'ASSIGNED';
    await syncCompanyGoogleSheet(companyId);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).status).toBe('SUBMITTED');
  });

  it('applies the same start, submit, and backward-status protection in mapped mode', async () => {
    await seed('mapped');
    await handleTrackerAction({
      taskId,
      userId: cleanerId,
      companyId,
      action: 'start',
      cleanerName: 'Cleaner',
    });
    await waitForSheetWrite('IN_PROGRESS');

    mockSheet.taskStatus = 'ARCHIVED';
    mockSheet.propertyId = 'P2';
    mockSheet.action = 'add';
    await waitOutOutboundGuard();
    await syncCompanyGoogleSheet(companyId);
    let task = await prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    expect(task.status).toBe('IN_PROGRESS');
    expect(task.propertyId).toBe(property1Id);

    await handleTrackerAction({
      taskId,
      userId: cleanerId,
      companyId,
      action: 'submit',
      cleanerName: 'Cleaner',
    });
    await waitForSheetWrite('SUBMITTED');

    mockSheet.taskStatus = 'ASSIGNED';
    await waitOutOutboundGuard();
    await syncCompanyGoogleSheet(companyId);
    task = await prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    expect(task.status).toBe('SUBMITTED');
  });
});
