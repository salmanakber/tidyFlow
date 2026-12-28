import { v2 as cloudinary } from 'cloudinary';

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export function getCloudinarySignature(paramsToSign: Record<string, any>) {
  return cloudinary.utils.api_sign_request(paramsToSign, process.env.CLOUDINARY_API_SECRET);
}

/** Extract Cloudinary public_id from a delivery URL (best-effort). */
export function extractPublicIdFromUrl(
  url: string,
  options?: { keepExtension?: boolean }
): string | null {
  if (!url) return null
  try {
    const match = url.match(/\/(?:image|raw|video)\/upload\/(?:v\d+\/)?(.+)$/)
    if (!match?.[1]) return null
    let path = decodeURIComponent(match[1])
    // Drop transformation prefixes (e.g. f_jpg,q_auto/…)
    const parts = path.split("/")
    const start = parts.findIndex((p) => !/[,_=]/.test(p) || p.includes("mayaops") || p.startsWith("task-"))
    if (start > 0) path = parts.slice(start).join("/")
    if (!options?.keepExtension) {
      path = path.replace(/\.[a-zA-Z0-9]+$/, "")
    }
    return path
  } catch {
    return null
  }
}

export interface CloudinaryUploadResult {
  success: boolean;
  url?: string;
  publicId?: string;
  error?: string;
  secureUrl?: string;
}

export type PhotoUploadSignPayload = {
  cloudName: string
  apiKey: string
  timestamp: number
  folder: string
  publicId: string
  signature: string
  context: string
}

/**
 * Signed params for browser → Cloudinary direct upload (primary path).
 * Uses getCloudinarySignature from this module.
 */
export function createPhotoUploadSignature(
  taskId: number,
  userId: number,
  photoType: 'before' | 'after'
): PhotoUploadSignPayload | { error: string } {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME
  const apiKey = process.env.CLOUDINARY_API_KEY
  if (!cloudName || !apiKey || !process.env.CLOUDINARY_API_SECRET) {
    return { error: 'Cloudinary credentials are not configured' }
  }

  const timestamp = Math.floor(Date.now() / 1000)
  const folder = `mayaops/photos/task-${taskId}/${photoType}`
  const publicId = `${userId}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  const context = `taskId=${taskId}|userId=${userId}|photoType=${photoType}`

  // Only sign the params we will send (Cloudinary signed upload rules)
  const paramsToSign: Record<string, string | number> = {
    context,
    folder,
    public_id: publicId,
    timestamp,
  }
  const signature = getCloudinarySignature(paramsToSign)

  return {
    cloudName,
    apiKey,
    timestamp,
    folder,
    publicId,
    signature,
    context,
  }
}

function buildPhotoTransformations(watermarkText?: string | null) {
  const transformations: Record<string, unknown>[] = [
    { quality: 'auto' },
    { fetch_format: 'auto' },
  ]
  const watermark = watermarkText?.trim()
  if (watermark) {
    transformations.push({
      overlay: {
        font_family: 'Arial',
        font_size: 36,
        font_weight: 'bold',
        text: watermark.slice(0, 80),
      },
      opacity: 45,
      gravity: 'south_east',
      x: 24,
      y: 24,
    })
    transformations.push({ flags: 'layer_apply' })
  }
  return transformations
}

/**
 * Upload photo buffer to Cloudinary (server path).
 * Primary: upload_stream. Fallback: uploader.upload(data URI) if stream fails.
 */
export async function uploadPhotoToCloudinary(
  photoBuffer: Buffer,
  taskId: number,
  userId: number,
  photoType: 'before' | 'after',
  timestamp: Date,
  options?: { watermarkText?: string | null }
): Promise<CloudinaryUploadResult> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return {
        success: false,
        error: 'Cloudinary credentials are not configured',
      };
    }

    // Basename only — folder provides the path. Include random suffix so bulk
    // uploads in the same millisecond never collide (overwrite:false used to drop them).
    const folder = `mayaops/photos/task-${taskId}/${photoType}`;
    const publicId = `${userId}_${timestamp.getTime()}_${Math.random().toString(36).slice(2, 10)}`;
    const transformations = buildPhotoTransformations(options?.watermarkText);
    const uploadOptions = {
      public_id: publicId,
      folder,
      resource_type: 'image' as const,
      overwrite: false,
      unique_filename: false,
      transformation: transformations,
      context: {
        taskId: taskId.toString(),
        userId: userId.toString(),
        photoType: photoType,
        uploadedAt: timestamp.toISOString(),
      },
    };

    // Primary: stream upload
    try {
      const result = await new Promise<any>((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          uploadOptions,
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(photoBuffer);
      });

      return {
        success: true,
        url: result.secure_url,
        secureUrl: result.secure_url,
        publicId: result.public_id,
      };
    } catch (streamErr) {
      console.warn('Cloudinary stream upload failed, retrying with data URI…', streamErr);
    }

    // Fallback inside cloudinary.ts: base64 data-URI upload
    const dataUri = `data:image/jpeg;base64,${photoBuffer.toString('base64')}`;
    const result = await cloudinary.uploader.upload(dataUri, {
      ...uploadOptions,
      public_id: `${publicId}_fb`,
    });

    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Cloudinary upload failed',
    };
  }
}

/**
 * Upload user avatar/profile image to Cloudinary
 */
export async function uploadAvatarToCloudinary(
  photoBuffer: Buffer,
  userId: number,
  timestamp: Date
): Promise<CloudinaryUploadResult> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return {
        success: false,
        error: 'Cloudinary credentials are not configured',
      };
    }

    // Create a unique public ID for the avatar
    const publicId = `mayaops/avatars/user-${userId}_${timestamp.getTime()}`;

    // Use upload_stream for better memory efficiency with large files
    const result = await new Promise<any>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          folder: `mayaops/avatars`,
          resource_type: 'image',
          overwrite: true, // Allow overwriting old avatars
          // Transformations for profile images (square, optimized)
          transformation: [
            { width: 400, height: 400, crop: 'fill', gravity: 'face' },
            { quality: 'auto' },
            { fetch_format: 'auto' },
          ],
          // Add context/metadata
          context: {
            userId: userId.toString(),
            uploadedAt: timestamp.toISOString(),
            type: 'avatar',
          },
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      );
      
      // Write buffer to stream and end
      uploadStream.end(photoBuffer);
    });

    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary avatar upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Cloudinary avatar upload failed',
    };
  }
}

/**
 * Upload partner portal profile image to Cloudinary.
 */
export async function uploadPartnerAvatarToCloudinary(
  photoBuffer: Buffer,
  partnerId: number,
  timestamp: Date
): Promise<CloudinaryUploadResult> {
  try {
    if (
      !process.env.CLOUDINARY_CLOUD_NAME ||
      !process.env.CLOUDINARY_API_KEY ||
      !process.env.CLOUDINARY_API_SECRET
    ) {
      return {
        success: false,
        error: 'Cloudinary credentials are not configured',
      };
    }

    const folder = 'mayaops/partner-avatars';
    const publicId = `partner-${partnerId}_${timestamp.getTime()}`;

    const result = await new Promise<any>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          folder,
          resource_type: 'image',
          overwrite: true,
          transformation: [
            { width: 400, height: 400, crop: 'fill', gravity: 'face' },
            { quality: 'auto' },
            { fetch_format: 'auto' },
          ],
          context: {
            partnerId: partnerId.toString(),
            uploadedAt: timestamp.toISOString(),
            type: 'partner_avatar',
          },
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      );
      uploadStream.end(photoBuffer);
    });

    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary partner avatar upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Cloudinary partner avatar upload failed',
    };
  }
}

/**
 * Upload an AI Workforce agent profile photo.
 */
export async function uploadCoownerAvatarToCloudinary(
  photoBuffer: Buffer,
  companyId: number,
  agentId: number,
  timestamp: Date
): Promise<CloudinaryUploadResult> {
  try {
    if (
      !process.env.CLOUDINARY_CLOUD_NAME ||
      !process.env.CLOUDINARY_API_KEY ||
      !process.env.CLOUDINARY_API_SECRET
    ) {
      return {
        success: false,
        error: 'Cloudinary credentials are not configured',
      };
    }

    const folder = 'mayaops/coowner-avatars';
    const publicId = `company-${companyId}-agent-${agentId}_${timestamp.getTime()}`;
    const baseOptions = {
      public_id: publicId,
      folder,
      resource_type: 'image' as const,
      overwrite: true,
      context: {
        companyId: companyId.toString(),
        agentId: agentId.toString(),
        uploadedAt: timestamp.toISOString(),
        type: 'coowner_avatar',
      },
    };
    const faceCrop = [
      { width: 400, height: 400, crop: 'fill', gravity: 'face' },
      { quality: 'auto' },
      { fetch_format: 'auto' },
    ];
    const squareCrop = [
      { width: 400, height: 400, crop: 'fill', gravity: 'auto' },
      { quality: 'auto' },
      { fetch_format: 'auto' },
    ];

    const uploadWith = async (transformation: typeof faceCrop, id = publicId) => {
      try {
        return await new Promise<any>((resolve, reject) => {
          const uploadStream = cloudinary.uploader.upload_stream(
            { ...baseOptions, public_id: id, transformation },
            (error, result) => {
              if (error) reject(error);
              else resolve(result);
            }
          );
          uploadStream.end(photoBuffer);
        });
      } catch (streamErr) {
        console.warn('Cloudinary co-owner stream upload failed, retrying with data URI…', streamErr);
        const dataUri = `data:image/jpeg;base64,${photoBuffer.toString('base64')}`;
        return cloudinary.uploader.upload(dataUri, {
          ...baseOptions,
          public_id: `${id}_fb`,
          transformation,
        });
      }
    };

    let result;
    try {
      result = await uploadWith(faceCrop);
    } catch (faceErr) {
      console.warn('Cloudinary co-owner face crop failed, retrying with a square crop…', faceErr);
      result = await uploadWith(squareCrop, `${publicId}_sq`);
    }

    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary co-owner avatar upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Cloudinary avatar upload failed',
    };
  }
}

/**
 * Upload company logo for invoice PDFs
 */
export async function uploadCompanyLogoToCloudinary(
  photoBuffer: Buffer,
  companyId: number
): Promise<CloudinaryUploadResult> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return { success: false, error: 'Cloudinary credentials are not configured' };
    }

    const publicId = `mayaops/company-logos/company-${companyId}_${Date.now()}`;

    const result = await new Promise<any>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          folder: 'mayaops/company-logos',
          resource_type: 'image',
          overwrite: true,
          transformation: [
            { width: 400, height: 200, crop: 'limit' },
            { quality: 'auto' },
            { fetch_format: 'auto' },
          ],
          context: {
            companyId: companyId.toString(),
            type: 'invoice_logo',
          },
        },
        (error, res) => {
          if (error) reject(error);
          else resolve(res);
        }
      );
      uploadStream.end(photoBuffer);
    });

    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary logo upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Logo upload failed',
    };
  }
}

/**
 * Upload PDF buffer to Cloudinary
 */
export async function uploadPDFToCloudinary(
  pdfBuffer: Buffer,
  taskId: number,
  checksum: string
): Promise<CloudinaryUploadResult> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return {
        success: false,
        error: 'Cloudinary credentials are not configured',
      };
    }

    // Validate PDF buffer - PDF files start with %PDF
    if (!pdfBuffer || pdfBuffer.length === 0) {
      return {
        success: false,
        error: 'PDF buffer is empty',
      };
    }

    // Check if buffer starts with PDF magic bytes
    const pdfHeader = pdfBuffer.slice(0, 4).toString();
    if (pdfHeader !== '%PDF') {
      console.warn('PDF buffer does not start with PDF magic bytes. Header:', pdfHeader);
      // Continue anyway as PDFKit might generate valid PDFs that don't start with %PDF in some cases
    }

    // Create a unique public ID for the PDF (just filename, folder is set separately to avoid duplication)
    const publicId = `task-${taskId}_${checksum.substring(0, 16)}.pdf`;

    // Use upload_stream for better compatibility with Cloudinary (same approach as photos/avatars)
    // Add explicit authentication and access settings to avoid "untrusted" error
    const result = await new Promise<any>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          folder: `mayaops/pdfs`, // Folder path is set here, not in public_id (avoids duplication)
          resource_type: 'raw', // PDFs are uploaded as raw files
          overwrite: false,
          use_filename: false,
          // Explicit authentication and access settings
          type: 'upload', // Explicit upload type
          access_mode: 'public', // Ensure public access
          // Add context/metadata
          context: {
            taskId: taskId.toString(),
            checksum: checksum,
            generatedAt: new Date().toISOString(),
            contentType: 'application/pdf',
          },
        },
        (error, result) => {
          if (error) {
            console.error('Cloudinary upload_stream error:', error);
            reject(error);
          } else {
            resolve(result);
          }
        }
      );
      
      // Write buffer to stream and end
      uploadStream.end(pdfBuffer);
    });

    // Use the secure_url as-is - Cloudinary already handles the correct URL format
    // The .pdf extension in public_id ensures proper content-type
    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary PDF upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Cloudinary PDF upload failed',
    };
  }
}

/**
 * Upload CSV buffer to Cloudinary
 */
export async function uploadCSVToCloudinary(
  csvBuffer: Buffer,
  companyId: number,
  fileName: string
): Promise<CloudinaryUploadResult> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return {
        success: false,
        error: 'Cloudinary credentials are not configured',
      };
    }

    // Create a unique public ID for the CSV
    const timestamp = Date.now();
    const publicId = `mayaops/exports/company-${companyId}/properties-export-${timestamp}.csv`;

    // Convert buffer to base64 data URI for Cloudinary
    const base64CSV = csvBuffer.toString('base64');
    const dataUri = `data:text/csv;base64,${base64CSV}`;

    // Upload to Cloudinary as raw file
    const result = await cloudinary.uploader.upload(dataUri, {
      public_id: publicId,
      folder: `mayaops/exports/company-${companyId}`,
      resource_type: 'raw', // CSV files are uploaded as raw files
      overwrite: false,
      context: {
        companyId: companyId.toString(),
        fileName: fileName,
        exportedAt: new Date().toISOString(),
        type: 'property_export',
      },
    });

    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary CSV upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Cloudinary CSV upload failed',
    };
  }
}

/**
 * Upload voice note buffer to Cloudinary (audio stored as video resource type).
 */
export async function uploadVoiceNoteToCloudinary(
  audioBuffer: Buffer,
  taskId: number,
  userId: number,
  timestamp: Date
): Promise<CloudinaryUploadResult> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return {
        success: false,
        error: 'Cloudinary credentials are not configured',
      };
    }

    const publicId = `mayaops/chat/task-${taskId}/voice-${userId}_${timestamp.getTime()}`;

    const result = await new Promise<any>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          folder: `mayaops/chat/task-${taskId}`,
          resource_type: 'video',
          overwrite: false,
          context: {
            taskId: taskId.toString(),
            userId: userId.toString(),
            type: 'voice_note',
            uploadedAt: timestamp.toISOString(),
          },
        },
        (error, res) => {
          if (error) reject(error);
          else resolve(res);
        }
      );
      uploadStream.end(audioBuffer);
    });

    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary voice upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Voice upload failed',
    };
  }
}

/**
 * Upload booking-widget / public booking page logo
 */
export async function uploadBookingLogoToCloudinary(
  photoBuffer: Buffer,
  companyId: number
): Promise<CloudinaryUploadResult> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return { success: false, error: 'Cloudinary credentials are not configured' };
    }

    const publicId = `mayaops/booking-logos/company-${companyId}_${Date.now()}`;

    const result = await new Promise<any>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          folder: 'mayaops/booking-logos',
          resource_type: 'image',
          overwrite: true,
          transformation: [
            { width: 512, height: 512, crop: 'limit' },
            { quality: 'auto' },
            { fetch_format: 'auto' },
          ],
          context: {
            companyId: companyId.toString(),
            type: 'booking_logo',
          },
        },
        (error, res) => {
          if (error) reject(error);
          else resolve(res);
        }
      );
      uploadStream.end(photoBuffer);
    });

    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary booking logo upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Booking logo upload failed',
    };
  }
}

/**
 * Delete a file from Cloudinary by public ID
 */
export async function deleteFromCloudinary(
  publicId: string,
  resourceType: 'image' | 'raw' | 'video' | 'auto' = 'image'
): Promise<boolean> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      console.error('Cloudinary credentials are not configured');
      return false;
    }

    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
    });
    if (result.result === 'ok' || result.result === 'not found') return true;

    // Retry as raw (PDFs) when image destroy misses
    if (resourceType === 'image') {
      const raw = await cloudinary.uploader.destroy(publicId, { resource_type: 'raw' });
      return raw.result === 'ok' || raw.result === 'not found';
    }
    return false;
  } catch (error) {
    console.error('Cloudinary delete error:', error);
    return false;
  }
}

/**
 * Get a Cloudinary URL with transformations
 */
export function getCloudinaryUrl(
  publicId: string,
  transformations?: {
    width?: number;
    height?: number;
    quality?: string | number;
    format?: string;
    crop?: string;
  }
): string {
  if (!process.env.CLOUDINARY_CLOUD_NAME) {
    console.error('Cloudinary cloud name is not configured');
    return '';
  }

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  let transformationString = '';

  if (transformations) {
    const transforms: string[] = [];
    if (transformations.width) transforms.push(`w_${transformations.width}`);
    if (transformations.height) transforms.push(`h_${transformations.height}`);
    if (transformations.quality) transforms.push(`q_${transformations.quality}`);
    if (transformations.format) transforms.push(`f_${transformations.format}`);
    if (transformations.crop) transforms.push(`c_${transformations.crop}`);
    
    if (transforms.length > 0) {
      transformationString = transforms.join(',') + '/';
    }
  }

  return `https://res.cloudinary.com/${cloudName}/image/upload/${transformationString}${publicId}`;
}

/** Upload compliance PDF/image documents to Cloudinary */
export async function uploadDocumentToCloudinary(
  fileBuffer: Buffer,
  companyId: number,
  docType: string,
  fileName: string,
  mimeType?: string | null
): Promise<CloudinaryUploadResult> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return {
        success: false,
        error: 'Cloudinary credentials are not configured',
      };
    }

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const resourceType = mimeType?.startsWith('image/') ? 'image' : 'raw';
    const publicId = `mayaops/compliance/company-${companyId}/${docType}/${Date.now()}_${safeName}`;

    const result = await new Promise<any>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          folder: `mayaops/compliance/company-${companyId}/${docType}`,
          resource_type: resourceType,
          overwrite: false,
          context: {
            companyId: companyId.toString(),
            docType,
            fileName: safeName,
          },
        },
        (error, uploadResult) => {
          if (error) reject(error);
          else resolve(uploadResult);
        }
      );

      uploadStream.end(fileBuffer);
    });

    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary document upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Cloudinary upload failed',
    };
  }
}

/** Upload a chat attachment (image or raw file) to Cloudinary. */
export async function uploadChatFileToCloudinary(
  fileBuffer: Buffer,
  taskId: number,
  userId: number,
  fileName: string,
  mimeType?: string | null
): Promise<CloudinaryUploadResult> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return { success: false, error: 'Cloudinary credentials are not configured' };
    }

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'file';
    const resourceType = mimeType?.startsWith('image/') ? 'image' : 'raw';
    const publicId = `mayaops/chat/task-${taskId}/file-${userId}_${Date.now()}_${safeName}`;

    const result = await new Promise<any>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          folder: `mayaops/chat/task-${taskId}`,
          resource_type: resourceType,
          overwrite: false,
          context: {
            taskId: String(taskId),
            userId: String(userId),
            type: 'chat_file',
            fileName: safeName,
          },
        },
        (error, uploadResult) => {
          if (error) reject(error);
          else resolve(uploadResult);
        }
      );
      uploadStream.end(fileBuffer);
    });

    return {
      success: true,
      url: result.secure_url,
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (error) {
    console.error('Cloudinary chat file upload error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Chat file upload failed',
    };
  }
}

export async function uploadCoownerModelToCloudinary(
  modelBuffer: Buffer,
  companyId: number,
  agentId: number
): Promise<CloudinaryUploadResult> {
  try {
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return { success: false, error: 'Cloudinary credentials are not configured' };
    }
    const result = await new Promise<any>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: 'mayaops/coowner-models',
          public_id: `company-${companyId}-agent-${agentId}-model`,
          resource_type: 'raw',
          overwrite: true,
          context: { companyId: String(companyId), agentId: String(agentId), type: 'coowner_model' },
        },
        (error, uploaded) => {
          if (error) reject(error);
          else resolve(uploaded);
        }
      );
      uploadStream.end(modelBuffer);
    });
    return { success: true, url: result.secure_url, secureUrl: result.secure_url, publicId: result.public_id };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Could not store that model' };
  }
}

