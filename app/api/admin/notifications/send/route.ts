import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/rbac';
import { UserRole } from '@prisma/client';
import { createNotification } from '@/lib/notifications';
import { sendExpoPushNotification } from '@/lib/expo-push';
import { sendFCMPushNotification } from '@/lib/fcm-push';

/**
 * POST /api/admin/notifications/send
 * Broadcast promotional / system notifications (in-app + Expo + FCM).
 */
export async function POST(request: NextRequest) {
  try {
    const auth = requireAuth(request);
    if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

    const { tokenUser } = auth;
    const role = tokenUser.role as UserRole;

    if (
      role !== UserRole.SUPER_ADMIN &&
      role !== UserRole.OWNER &&
      role !== UserRole.DEVELOPER &&
      role !== UserRole.COMPANY_ADMIN
    ) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const body = await request.json();
    const { title, message, targetRole, companyId, userIds, broadcastKind } = body;
    const notificationType =
      broadcastKind === 'promo'
        ? 'promotional'
        : broadcastKind === 'upgrade'
          ? 'system_upgrade'
          : broadcastKind === 'system'
            ? 'system_notice'
            : 'announcement';

    if (!title || !message) {
      return NextResponse.json({ success: false, error: 'Title and message are required' }, { status: 400 });
    }

    let targetCompanyId: number | null = null;
    if (role === UserRole.SUPER_ADMIN || role === UserRole.DEVELOPER || role === UserRole.OWNER) {
      if (companyId !== null && companyId !== undefined && companyId !== '') {
        targetCompanyId = Number(companyId);
        if (isNaN(targetCompanyId)) {
          return NextResponse.json({ success: false, error: 'Invalid companyId' }, { status: 400 });
        }
      }
    } else if (role === UserRole.COMPANY_ADMIN) {
      targetCompanyId = tokenUser.companyId || null;
      if (!targetCompanyId) {
        return NextResponse.json({ success: false, error: 'No company scope' }, { status: 403 });
      }
    }

    const where: any = { isActive: true };
    if (targetCompanyId !== null && targetCompanyId !== undefined) {
      where.companyId = targetCompanyId;
    }
    if (targetRole && targetRole !== 'all' && targetRole !== 'ALL') {
      where.role = targetRole;
    }
    if (userIds && Array.isArray(userIds) && userIds.length > 0) {
      where.id = { in: userIds.map((id: any) => Number(id)) };
    }

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
      },
    });

    if (users.length === 0) {
      return NextResponse.json({ success: false, error: 'No users found matching criteria' }, { status: 404 });
    }

    const pushData = {
      type: notificationType,
      sentBy: tokenUser.userId,
      broadcastKind: broadcastKind || 'info',
      screenRoute: 'Notifications',
    };

    const results = [];
    let expoOk = 0;
    let fcmOk = 0;

    for (const user of users) {
      try {
        // In-app + realtime; push sent explicitly below (Expo + FCM for Android)
        await createNotification({
          userId: user.id,
          title,
          message,
          type: notificationType,
          screenRoute: 'Notifications',
          skipPush: true,
          metadata: {
            sentBy: tokenUser.userId,
            targetRole,
            companyId: targetCompanyId,
            broadcastKind: broadcastKind || 'info',
          },
        });

        const expoSent = await sendExpoPushNotification(user.id, title, message, pushData).catch(() => false);
        if (expoSent) expoOk += 1;

        const fcmSent = await sendFCMPushNotification(user.id, title, message, pushData).catch(() => false);
        if (fcmSent) fcmOk += 1;

        results.push({
          userId: user.id,
          email: user.email,
          success: true,
          expoSent: !!expoSent,
          fcmSent: !!fcmSent,
        });
      } catch (error: any) {
        console.error(`Broadcast failed for user ${user.id}:`, error);
        results.push({
          userId: user.id,
          email: user.email,
          success: false,
          error: error.message || String(error),
        });
      }
    }

    const successCount = results.filter((r) => r.success).length;

    return NextResponse.json({
      success: true,
      data: {
        sent: successCount,
        total: users.length,
        expoDeliveries: expoOk,
        fcmDeliveries: fcmOk,
        results,
      },
    });
  } catch (error) {
    console.error('Error sending notifications:', error);
    return NextResponse.json({ success: false, error: 'Failed to send notifications' }, { status: 500 });
  }
}
