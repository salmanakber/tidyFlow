import { broadcastRealtimeEvent } from './socket-io';

export type RealtimeEventType =
  | 'task:created'
  | 'task:updated'
  | 'task:status'
  | 'task:photo'
  | 'task:checklist'
  | 'task:note'
  | 'task:issue'
  | 'task:supply'
  | 'property:created'
  | 'property:updated'
  | 'sheet:sync'
  | 'company:currency'
  | 'notification:new'
  | 'cleaner:location'
  | 'task:tracker'
  | 'task:geofence'
  | 'safety:sos'
  | 'safety:sos:cleared'
  | 'chat:message';

export interface RealtimeEvent {
  type: RealtimeEventType;
  /** Required for company-scoped broadcasts — must match task/property company. */
  companyId?: number;
  taskId?: number;
  propertyId?: number;
  userId?: number;
  payload?: Record<string, unknown>;
}

/** In-process emit via Socket.io (same Next.js server port). */
export async function emitRealtimeEvent(event: RealtimeEvent): Promise<void> {
  if (!event.companyId && !event.userId) {
    console.warn('[realtime] skipped event without companyId or userId:', event.type);
    return;
  }
  broadcastRealtimeEvent(event);
}

export async function emitTaskEvent(
  type: RealtimeEventType,
  companyId: number,
  taskId: number,
  payload: Record<string, unknown> = {}
): Promise<void> {
  await emitRealtimeEvent({ type, companyId, taskId, payload });
}

export async function emitPropertyEvent(
  type: 'property:created' | 'property:updated',
  companyId: number,
  propertyId: number,
  payload: Record<string, unknown> = {}
): Promise<void> {
  await emitRealtimeEvent({ type, companyId, propertyId, payload });
}

export async function emitCompanyCurrency(companyId: number, currency: string): Promise<void> {
  await emitCompanyEvent('company:currency', companyId, { currency });
}

export async function emitCompanyEvent(
  type: RealtimeEventType,
  companyId: number,
  payload: Record<string, unknown> = {}
): Promise<void> {
  await emitRealtimeEvent({ type, companyId, payload });
}

export interface TaskSyncChangeDetail {
  taskId: number;
  changed: Record<string, unknown>;
}

export interface SheetSyncDelta {
  companyId: number;
  tasksCreated: number[];
  tasksUpdated: number[];
  tasksUpdatedDetails?: TaskSyncChangeDetail[];
  propertiesCreated: number[];
  propertiesUpdated: number[];
  stats?: Record<string, unknown>;
}

/** Emit per-record socket events after Google Sheet sync (company-scoped). */
export async function emitSheetSyncDelta(delta: SheetSyncDelta): Promise<void> {
  const {
    companyId,
    tasksCreated,
    tasksUpdated,
    tasksUpdatedDetails = [],
    propertiesCreated,
    propertiesUpdated,
    stats,
  } = delta;

  const hasRecordChanges =
    tasksCreated.length > 0 ||
    tasksUpdated.length > 0 ||
    propertiesCreated.length > 0 ||
    propertiesUpdated.length > 0;

  if (hasRecordChanges) {
    await emitCompanyEvent('sheet:sync', companyId, {
      ...stats,
      companyId,
      tasksCreated: tasksCreated.length,
      tasksUpdated: tasksUpdated.length,
      propertiesCreated: propertiesCreated.length,
      propertiesUpdated: propertiesUpdated.length,
      source: 'google_sheet',
    });
  }

  const detailedIds = new Set(tasksUpdatedDetails.map((d) => d.taskId));
  for (const detail of tasksUpdatedDetails) {
    const payload = { ...detail.changed, source: 'google_sheet' };
    if (detail.changed.status !== undefined) {
      await emitTaskEvent('task:status', companyId, detail.taskId, payload);
    }
    await emitTaskEvent('task:updated', companyId, detail.taskId, payload);
  }

  await Promise.all(
    tasksUpdated
      .filter((taskId) => !detailedIds.has(taskId))
      .map((taskId) => emitTaskEvent('task:updated', companyId, taskId, { source: 'google_sheet' }))
  );

  await Promise.all(
    tasksCreated.map((taskId) =>
      emitTaskEvent('task:created', companyId, taskId, { source: 'google_sheet' })
    )
  );

  for (const propertyId of propertiesCreated) {
    await emitPropertyEvent('property:created', companyId, propertyId, { source: 'google_sheet' });
  }
  for (const propertyId of propertiesUpdated) {
    await emitPropertyEvent('property:updated', companyId, propertyId, { source: 'google_sheet' });
  }
}
