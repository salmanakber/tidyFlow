import prisma from '@/lib/prisma';
import { validateGeofence, type Coordinates } from '@/lib/geolocation';
import { ensurePropertyCoordinates } from '@/lib/geocoding';
import { notifyGeofenceExitIfNeeded } from '@/lib/geofence-alerts';
import { verificationStatusFromGeofence, type VerificationStatus } from '@/lib/compensation';

export interface LocationCheckInput {
  taskId: number;
  userId: number;
  companyId: number;
  latitude: number;
  longitude: number;
  checkType: 'start' | 'complete' | 'check';
}

export interface LocationCheckResult {
  isWithinGeofence: boolean | null;
  distance: number | null;
  geofenceRadius: number;
  flagged: boolean;
  verificationStatus: VerificationStatus;
}

export async function performLocationCheck(
  input: LocationCheckInput
): Promise<LocationCheckResult> {
  const task = await prisma.task.findUnique({
    where: { id: input.taskId },
    select: {
      id: true,
      title: true,
      property: { select: { id: true, latitude: true, longitude: true, address: true } },
    },
  });

  if (!task) {
    return {
      isWithinGeofence: null,
      distance: null,
      geofenceRadius: 150,
      flagged: false,
      verificationStatus: 'unverified',
    };
  }

  if (task.property?.id && (!task.property.latitude || !task.property.longitude) && task.property.address) {
    const coords = await ensurePropertyCoordinates(task.property.id);
    if (coords) {
      task.property.latitude = coords.latitude as any;
      task.property.longitude = coords.longitude as any;
    }
  }

  const config = await prisma.adminConfiguration.findUnique({
    where: { companyId: input.companyId },
    select: { geofenceRadius: true },
  });

  const geofenceRadius = config?.geofenceRadius ?? 150;
  const hasPropertyCoords = !!(task.property?.latitude && task.property.longitude);

  let validation: { isWithinGeofence: boolean | null; distance: number | null; geofenceRadius: number } = {
    isWithinGeofence: null,
    distance: null,
    geofenceRadius,
  };

  if (hasPropertyCoords) {
    const result = validateGeofence(
      { latitude: input.latitude, longitude: input.longitude },
      {
        latitude: Number(task.property!.latitude),
        longitude: Number(task.property!.longitude),
      },
      geofenceRadius
    );
    validation = {
      isWithinGeofence: result.isWithinGeofence,
      distance: result.distance,
      geofenceRadius: result.geofenceRadius,
    };
  }

  await prisma.locationLog.create({
    data: {
      taskId: input.taskId,
      userId: input.userId,
      latitude: input.latitude,
      longitude: input.longitude,
      distanceFromProperty: validation.distance,
      ...(validation.isWithinGeofence != null ? { withinGeofence: validation.isWithinGeofence } : {}),
      checkType: input.checkType,
    },
  });

  const flagged = hasPropertyCoords && validation.isWithinGeofence === false;
  const verificationStatus = verificationStatusFromGeofence(
    hasPropertyCoords,
    validation.isWithinGeofence
  );

  if (flagged && task.property && validation.distance != null) {
    const cleaner = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { firstName: true, lastName: true },
    });
    const cleanerName = `${cleaner?.firstName || ''} ${cleaner?.lastName || ''}`.trim() || 'Cleaner';

    await notifyGeofenceExitIfNeeded({
      userId: input.userId,
      companyId: input.companyId,
      taskId: input.taskId,
      distance: validation.distance,
      withinGeofence: validation.isWithinGeofence,
      cleanerName,
      propertyAddress: task.property.address,
      taskTitle: task.title,
    });
  }

  return {
    isWithinGeofence: validation.isWithinGeofence,
    distance: validation.distance,
    geofenceRadius: validation.geofenceRadius,
    flagged,
    verificationStatus,
  };
}

export type { Coordinates };
