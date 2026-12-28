import { NextRequest, NextResponse } from 'next/server';
import { uploadChatFileToCloudinary } from '@/lib/cloudinary';
import {
  assertTaskChatAccess,
  buildFileMessage,
  sendTaskThreadMessage,
} from '@/lib/task-chat';
import { requireAuth } from '@/lib/rbac';
import prisma from '@/lib/prisma';

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_PREFIXES = ['image/', 'application/pdf', 'text/'];
const ALLOWED_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'text/plain',
  'text/csv',
]);

function isAllowedFile(mime: string, name: string) {
  if (ALLOWED_PREFIXES.some((prefix) => mime.startsWith(prefix))) return true;
  if (ALLOWED_TYPES.has(mime)) return true;
  return /\.(png|jpe?g|gif|webp|heic|pdf|docx?|xlsx?|pptx?|txt|csv|zip)$/i.test(name);
}

export async function POST(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  const { tokenUser } = auth;

  try {
    const formData = await request.formData();
    const taskId = Number(formData.get('taskId'));
    const file = formData.get('file') as File | null;

    if (!taskId || !file) {
      return NextResponse.json(
        { success: false, message: 'taskId and file are required' },
        { status: 400 }
      );
    }

    const access = await assertTaskChatAccess(request, tokenUser, taskId);
    if (!access.ok) {
      return NextResponse.json({ success: false, message: access.message }, { status: access.status });
    }

    const mimeType = file.type || 'application/octet-stream';
    const fileName = file.name || `attachment-${Date.now()}`;
    if (!isAllowedFile(mimeType, fileName)) {
      return NextResponse.json(
        { success: false, message: 'That file type is not supported in chat' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!buffer.length) {
      return NextResponse.json({ success: false, message: 'Empty file' }, { status: 400 });
    }
    if (buffer.length > MAX_BYTES) {
      return NextResponse.json(
        { success: false, message: 'Files must be 10 MB or smaller' },
        { status: 400 }
      );
    }

    const upload = await uploadChatFileToCloudinary(
      buffer,
      taskId,
      tokenUser.userId,
      fileName,
      mimeType
    );
    if (!upload.success || !upload.secureUrl) {
      return NextResponse.json(
        { success: false, message: upload.error || 'File upload failed' },
        { status: 500 }
      );
    }

    const sender = await prisma.user.findUnique({
      where: { id: tokenUser.userId },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
    });
    if (!sender) {
      return NextResponse.json({ success: false, message: 'User not found' }, { status: 404 });
    }

    const fileText = buildFileMessage({
      url: upload.secureUrl,
      name: fileName,
      mimeType,
      size: buffer.length,
      publicId: upload.publicId,
    });

    const result = await sendTaskThreadMessage({
      taskId,
      senderId: tokenUser.userId,
      companyId: access.companyId,
      messageText: fileText,
      senderRole: sender.role,
      senderName: [sender.firstName, sender.lastName].filter(Boolean).join(' ').trim() || sender.email,
    });

    if (!result.ok) {
      return NextResponse.json({ success: false, message: result.message }, { status: result.status });
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          mode: 'task',
          taskId,
          messages: result.messages,
          sent: result.sent,
          fileUrl: upload.secureUrl,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Chat file POST error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}
