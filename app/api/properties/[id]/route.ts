import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, requireCompanyScope, isManagerPlusRole } from '@/lib/rbac';
import { checkPlanLimit, requireActiveSubscription } from '@/lib/subscription';
import { UserRole } from '@prisma/client';
import { applyPropertyAccessFromBody } from '@/lib/property-access';
import { stripPropertyAccessSecrets } from '@/lib/property-access-sanitize';

type RouteParams = { params: { id: string } };

export async function GET(request: NextRequest, { params }: RouteParams) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const subscriptionCheck = await requireActiveSubscription(auth.tokenUser);
  if (!subscriptionCheck.allowed) {
    return NextResponse.json({ success: false, message: subscriptionCheck.message }, { status: 403 });
  }

  const id = Number(params.id);
  const role = auth.tokenUser.role as UserRole;
  const companyId = requireCompanyScope(auth.tokenUser) || auth.tokenUser.companyId;

  const property = await prisma.property.findFirst({
    where: {
      id,
      ...(role !== UserRole.SUPER_ADMIN && role !== UserRole.DEVELOPER && companyId
        ? { companyId }
        : {}),
    },
    include: {
      company: { select: { id: true, name: true } },
      tasks: {
        where: { status: { not: 'ARCHIVED' } },
        orderBy: [{ scheduledDate: 'desc' }, { createdAt: 'desc' }],
        take: 50,
        select: {
          id: true,
          title: true,
          status: true,
          scheduledDate: true,
          moveInDate: true,
          assignedUserId: true,
          uniqueIdentifier: true,
          assignedUser: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
        },
      },
    },
  });

  if (!property) {
    return NextResponse.json({ success: false, message: 'Property not found' }, { status: 404 });
  }

  if ((!property.latitude || !property.longitude) && property.address) {
    const { ensurePropertyCoordinates } = await import('@/lib/geocoding');
    const coords = await ensurePropertyCoordinates(property.id);
    if (coords) {
      property.latitude = coords.latitude as any;
      property.longitude = coords.longitude as any;
    }
  }

  const statusGroups = await prisma.task.groupBy({
    by: ['status'],
    where: { propertyId: id, status: { not: 'ARCHIVED' } },
    _count: { _all: true },
  });

  const byStatus: Record<string, number> = {};
  for (const row of statusGroups) {
    byStatus[row.status] = row._count._all;
  }

  const totalTasks = Object.values(byStatus).reduce((sum, n) => sum + n, 0);
  const completedTasks = (byStatus.APPROVED || 0) + (byStatus.COMPLETED || 0);
  const inProgressTasks =
    (byStatus.IN_PROGRESS || 0) +
    (byStatus.SUBMITTED || 0) +
    (byStatus.QA_REVIEW || 0) +
    (byStatus.ASSIGNED || 0);

  const now = new Date();
  const upcomingAssigned = await prisma.task.count({
    where: {
      propertyId: id,
      status: 'ASSIGNED',
      scheduledDate: { gte: now },
    },
  });
  const upcomingTasks =
    (byStatus.PLANNED || 0) + (byStatus.DRAFT || 0) + upcomingAssigned;

  const report = {
    totalTasks,
    completedTasks,
    inProgressTasks,
    upcomingTasks,
    byStatus,
  };

  return NextResponse.json({
    success: true,
    data: { property: stripPropertyAccessSecrets(property), report },
  });
}

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const role = auth.tokenUser.role as UserRole;
  if (!isManagerPlusRole(role)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  const subscriptionCheck = await requireActiveSubscription(auth.tokenUser);
  if (!subscriptionCheck.allowed) {
    return NextResponse.json({ success: false, message: subscriptionCheck.message }, { status: 403 });
  }

  const id = Number(params.id);
  const companyId = requireCompanyScope(auth.tokenUser) || auth.tokenUser.companyId;

  const existing = await prisma.property.findFirst({
    where: {
      id,
      ...(role !== UserRole.SUPER_ADMIN && role !== UserRole.DEVELOPER && companyId
        ? { companyId }
        : {}),
    },
  });

  if (!existing) {
    return NextResponse.json({ success: false, message: 'Property not found' }, { status: 404 });
  }

  const body = await request.json();
  const {
    address,
    postcode,
    latitude,
    longitude,
    propertyType,
    notes,
    clientName,
    clientEmail,
    clientPhone,
    defaultServiceRate,
    unitCount,
    pricePerUnit,
    googleSheetUrl,
    isActive,
  } = body;

  let resolvedLat = latitude !== undefined ? Number(latitude) : undefined;
  let resolvedLng = longitude !== undefined ? Number(longitude) : undefined;

    if ((resolvedLat == null || resolvedLng == null || Number.isNaN(resolvedLat) || Number.isNaN(resolvedLng)) &&
      (address !== undefined ? address : existing.address)) {
    const { geocodeAddress } = await import('@/lib/geocoding');
    const { getCompanyAddressCountry } = await import('@/lib/address-country');
    const countryCode = await getCompanyAddressCountry(existing.companyId);
    const coords = await geocodeAddress(
      address !== undefined ? String(address) : existing.address,
      postcode !== undefined ? String(postcode) : existing.postcode ?? undefined,
      countryCode
    );
    if (coords) {
      resolvedLat = coords.lat;
      resolvedLng = coords.lng;
    }
  }

  if (isActive === true && !existing.isActive) {
    const limit = await checkPlanLimit(existing.companyId, 'properties');
    if (!limit.allowed) {
      return NextResponse.json({ success: false, message: limit.message }, { status: 403 });
    }
  }

  const property = await prisma.property.update({
    where: { id },
    data: {
      ...(address !== undefined ? { address } : {}),
      ...(postcode !== undefined ? { postcode } : {}),
      ...(resolvedLat != null && !Number.isNaN(resolvedLat) ? { latitude: resolvedLat } : {}),
      ...(resolvedLng != null && !Number.isNaN(resolvedLng) ? { longitude: resolvedLng } : {}),
      ...(propertyType !== undefined ? { propertyType } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(clientName !== undefined ? { clientName: clientName || null } : {}),
      ...(clientEmail !== undefined ? { clientEmail: clientEmail || null } : {}),
      ...(clientPhone !== undefined ? { clientPhone: clientPhone || null } : {}),
      ...(defaultServiceRate !== undefined
        ? { defaultServiceRate: defaultServiceRate ? Number(defaultServiceRate) : null }
        : {}),
      ...(unitCount !== undefined ? { unitCount: Number(unitCount) } : {}),
      ...(pricePerUnit !== undefined ? { pricePerUnit: Number(pricePerUnit) } : {}),
      ...(googleSheetUrl !== undefined ? { googleSheetUrl: googleSheetUrl || null } : {}),
      ...(isActive !== undefined ? { isActive: !!isActive } : {}),
    },
  });

  try {
    await applyPropertyAccessFromBody(id, body, {
      userId: auth.tokenUser.userId,
      companyId: existing.companyId,
      role,
    });
  } catch (accessErr: any) {
    return NextResponse.json(
      { success: false, message: accessErr?.message || 'Invalid access code' },
      { status: 400 }
    );
  }

  return NextResponse.json({
    success: true,
    data: { property: stripPropertyAccessSecrets(property) },
  });
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const role = auth.tokenUser.role as UserRole;
  if (!isManagerPlusRole(role)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  const id = Number(params.id);
  const companyId = requireCompanyScope(auth.tokenUser) || auth.tokenUser.companyId;

  const existing = await prisma.property.findFirst({
    where: {
      id,
      ...(role !== UserRole.SUPER_ADMIN && role !== UserRole.DEVELOPER && companyId
        ? { companyId }
        : {}),
    },
  });

  if (!existing) {
    return NextResponse.json({ success: false, message: 'Property not found' }, { status: 404 });
  }

  await prisma.property.delete({ where: { id } });

  return NextResponse.json({ success: true, message: 'Property deleted' });
}
