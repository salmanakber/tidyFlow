import { Task, Photo, Note, ChecklistItem, Property, User } from '@prisma/client';
import PDFDocument from 'pdfkit';
import path from 'path';
import fs from 'fs';
import { resolvePhotoDisplayUrl } from '@/lib/photo-watermark';
import prisma from '@/lib/prisma';
import { drawCleaningServiceReport } from '@/lib/pdf-task-report-draw';

export interface PDFTaskData extends Task {
  property: Property | null;
  assignedUser: (User & { firstName: string | null; lastName: string | null; email: string }) | null;
  photos: Photo[];
  notes: Note[];
  checklists: ChecklistItem[];
}

export interface PDFGenerationResult {
  success: boolean;
  pdfUrl?: string;
  pdfBuffer?: Buffer;
  checksum?: string;
  error?: string;
  generatedAt: Date;
}

export async function generateTaskPDF(
  task: PDFTaskData,
  pdfType: 'before' | 'after' | 'combined' = 'combined'
): Promise<PDFGenerationResult> {
  const startTime = Date.now();

  try {
    const [adminConfig, company] = await Promise.all([
      prisma.adminConfiguration.findUnique({
        where: { companyId: task.companyId },
        select: { watermarkEnabled: true },
      }),
      prisma.company.findUnique({
        where: { id: task.companyId },
        select: { name: true },
      }),
    ]);
    const watermarkSettings = {
      watermarkEnabled: adminConfig?.watermarkEnabled ?? false,
      companyName: company?.name ?? null,
    };

    // Get photos (allow any number - no minimum requirement)
    const beforePhotos = task.photos.filter(p => p.photoType === 'before');
    const afterPhotos = task.photos.filter(p => p.photoType === 'after');
    
    // Filter photos based on pdfType (business rules unchanged)
    if (pdfType === 'before') {
      if (beforePhotos.length === 0) {
        return {
          success: false,
          error: `No before photos available for PDF generation`,
          generatedAt: new Date(),
        };
      }
    } else if (pdfType === 'after') {
      if (afterPhotos.length === 0) {
        return {
          success: false,
          error: `No after photos available for PDF generation`,
          generatedAt: new Date(),
        };
      }
    } else if (task.photos.length === 0) {
        return {
          success: false,
          error: `No photos available for PDF generation`,
          generatedAt: new Date(),
        };
      }

    const sortPhotos = (list: Photo[]) =>
      [...list].sort((a, b) => {
        const ta = new Date(
          (a as any).takenAt || (a as any).createdAt || 0
        ).getTime();
        const tb = new Date(
          (b as any).takenAt || (b as any).createdAt || 0
        ).getTime();
        if (ta !== tb) return ta - tb;
        return Number(a.id) - Number(b.id);
      });

    const beforeSorted = sortPhotos(beforePhotos);
    const afterSorted = sortPhotos(afterPhotos);

    // Configure PDFKit font path for Next.js serverless compatibility
    try {
      const possiblePaths = [
        path.resolve(process.cwd(), 'node_modules/pdfkit/js/data'),
        path.resolve(__dirname, '../../node_modules/pdfkit/js/data'),
        path.resolve(__dirname, '../../../node_modules/pdfkit/js/data'),
      ];
      let actualFontPath: string | undefined;
      for (const testPath of possiblePaths) {
        if (fs.existsSync(testPath)) {
          actualFontPath = testPath;
          break;
        }
      }
      if (actualFontPath) {
        const originalReadFileSync = fs.readFileSync;
        fs.readFileSync = function (filePath: string | Buffer | URL, ...args: any[]) {
          const filePathStr = filePath.toString();
          if (
            filePathStr.includes('Helvetica.afm') ||
            (filePathStr.includes('data/') && filePathStr.endsWith('.afm'))
          ) {
            const fileName = path.basename(filePathStr);
            const actualPath = path.join(actualFontPath!, fileName);
            if (fs.existsSync(actualPath)) {
              return originalReadFileSync.call(this, actualPath, ...args);
            }
          }
          return originalReadFileSync.call(this, filePath, ...args);
        } as typeof fs.readFileSync;
        setTimeout(() => {
          fs.readFileSync = originalReadFileSync;
        }, 5000);
      }
    } catch (error) {
      console.warn('Could not configure PDFKit font path:', error);
    }

    const normalizeCloudinaryUrl = (url: string): string => {
      if (!url) return url;
      const watermarked = resolvePhotoDisplayUrl(url, watermarkSettings, { jpeg: true });
      let normalizedUrl = watermarked.replace(/^http:\/\//, 'https://');
      if (normalizedUrl.includes('res.cloudinary.com')) {
        if (!normalizedUrl.includes('/image/upload/')) {
          const cloudNameMatch = normalizedUrl.match(/res\.cloudinary\.com\/([^\/]+)\//);
          if (cloudNameMatch) {
            const cloudName = cloudNameMatch[1];
            const pathAfterCloudName = normalizedUrl.split(`res.cloudinary.com/${cloudName}/`)[1];
            if (pathAfterCloudName && !pathAfterCloudName.startsWith('image/upload/')) {
              normalizedUrl = `https://res.cloudinary.com/${cloudName}/image/upload/${pathAfterCloudName}`;
            }
          }
        }
        if (!normalizedUrl.includes('/f_') && !normalizedUrl.includes('/fl_') && !normalizedUrl.includes('f_jpg')) {
          const parts = normalizedUrl.split('/image/upload/');
          if (parts.length === 2) {
            const publicIdPart = parts[1];
            if (publicIdPart.includes(',')) {
              normalizedUrl = `${parts[0]}/image/upload/f_jpg,${publicIdPart}`;
            } else {
              normalizedUrl = `${parts[0]}/image/upload/f_jpg/${publicIdPart}`;
            }
          }
        }
      }
      return normalizedUrl;
    };

    const fetchImageBuffer = async (url: string): Promise<Buffer | null> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const normalizedUrl = normalizeCloudinaryUrl(url);
        const response = await fetch(normalizedUrl, {
          headers: { 'User-Agent': 'TidyFlow-PDF-Generator/1.0' },
          signal: controller.signal,
        });
        if (!response.ok) {
          if (normalizedUrl !== url) {
            const retryResponse = await fetch(url, {
              headers: { 'User-Agent': 'TidyFlow-PDF-Generator/1.0' },
              signal: controller.signal,
            });
            if (retryResponse.ok) {
              return Buffer.from(await retryResponse.arrayBuffer());
            }
          }
          return null;
        }
        return Buffer.from(await response.arrayBuffer());
      } catch (error) {
        console.error(`Error fetching image from ${url}:`, error);
        return null;
      } finally {
        clearTimeout(timer);
      }
    };

    // Sequential fetch — safer for large reports / memory
    const loadSection = async (photos: Photo[]) => {
      const out: { photo: Photo; buffer: Buffer | null; sectionIndex: number }[] = [];
      for (let i = 0; i < photos.length; i++) {
        const photo = photos[i];
          const buffer = await fetchImageBuffer(photo.url);
          if (!buffer) {
          console.error(`Failed to fetch photo ${i + 1} (${photo.photoType}) from URL: ${photo.url}`);
        }
        out.push({ photo, buffer, sectionIndex: i + 1 });
      }
      return out;
    };

    const beforeForReport =
      pdfType === 'after' ? [] : await loadSection(beforeSorted);
    const afterForReport =
      pdfType === 'before' ? [] : await loadSection(afterSorted);

    const cleanerName = task.assignedUser
      ? (
          `${task.assignedUser.firstName || ''} ${task.assignedUser.lastName || ''}`.trim() ||
          task.assignedUser.email
        )
      : null;

    const pdfBuffer = await drawCleaningServiceReport({
      taskId: task.id,
      title: task.title,
      status: String(task.status || ''),
      scheduledDate: task.scheduledDate,
      propertyAddress: task.property?.address || null,
      cleanerName,
      notes: task.notes || [],
      checklists: task.checklists || [],
      before: beforeForReport,
      after: afterForReport,
      pdfType,
      generatedAt: new Date(),
    });
    
    // Generate checksum for immutable storage
    const checksum = await generateImmutableChecksum(pdfBuffer);
    
    // Upload to Cloudinary and get URL
    const { uploadPDFToCloudinary } = await import("@/lib/cloudinary");
    const uploadResult = await uploadPDFToCloudinary(pdfBuffer, task.id, checksum);
    
    if (!uploadResult.success || !uploadResult.url) {
      throw new Error("Failed to upload PDF to Cloudinary: " + (uploadResult.error || "Unknown error"));
    }
    
    const pdfUrl = uploadResult.url;
    const fileSize = pdfBuffer.length;

    // Store PDF record with checksum in database
    await prisma.pDFRecord.create({
      data: {
        taskId: task.id,
        url: pdfUrl,
        checksum,
        fileSize,
        pdfType,
        generatedAt: new Date(),
      },
    });

    const duration = Date.now() - startTime;
    console.log(`✅ PDF generated for task ${task.id} in ${duration}ms (checksum: ${checksum})`);

    // Ensure generation is under 60 seconds requirement
    if (duration > 60000) {
      console.warn(`⚠️ PDF generation took ${duration}ms (exceeds 60s requirement)`);
    }



    return {
      success: true,
      pdfUrl,
      pdfBuffer,
      checksum,
      generatedAt: new Date(),
    };
  } catch (error) {
    console.error('PDF generation error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    const errorStack = error instanceof Error ? error.stack : undefined;
    console.error('PDF generation error stack:', errorStack);
    return {
      success: false,
      error: errorMessage,
      generatedAt: new Date(),
    };
  }
}























export function validatePhotoRequirements(photos: Photo[], minCount: number = 20): {
  valid: boolean;
  beforeCount: number;
  afterCount: number;
  errors: string[];
} {
  const beforePhotos = photos.filter(p => p.photoType === 'before');
  const afterPhotos = photos.filter(p => p.photoType === 'after');
  const errors: string[] = [];

  if (beforePhotos.length < minCount) {
    errors.push(`Insufficient before photos: ${beforePhotos.length}/${minCount}`);
  }

  if (afterPhotos.length < minCount) {
    errors.push(`Insufficient after photos: ${afterPhotos.length}/${minCount}`);
  }

  return {
    valid: errors.length === 0,
    beforeCount: beforePhotos.length,
    afterCount: afterPhotos.length,
    errors,
  };
}

/**
 * Generate invoice PDF for billing record
 * (Design intentionally left unchanged — only the MayaOps -> TidyFlow rebrand applied.)
 */
export async function generateBillingInvoicePDF(
  billingRecord: {
    id: number;
    company: { name: string };
    amountPaid: number;
    amountDue: number;
    billingDate: Date | null;
    propertyCount: number;
    status: string;
    subscriptionId?: string | null;
  }
): Promise<PDFGenerationResult> {
  const startTime = Date.now();

  try {
    const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 50 });
      const chunks: Buffer[] = [];

      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Header
      doc.fontSize(24).font('Helvetica-Bold').text('INVOICE', { align: 'center' });
      doc.moveDown();
      doc.fontSize(12).font('Helvetica').text('TidyFlow', { align: 'center' });
      doc.moveDown(2);

      // Invoice details
      doc.fontSize(10).font('Helvetica');
      doc.text(`Invoice Number: INV-${billingRecord.id.toString().padStart(6, '0')}`);
      doc.text(`Invoice Date: ${billingRecord.billingDate ? new Date(billingRecord.billingDate).toLocaleDateString('en-GB') : 'N/A'}`);
      doc.text(`Status: ${billingRecord.status.toUpperCase()}`);
      if (billingRecord.subscriptionId) {
        doc.text(`Subscription ID: ${billingRecord.subscriptionId}`);
      }
      doc.moveDown();

      // Bill to
      doc.fontSize(12).font('Helvetica-Bold').text('Bill To:');
      doc.fontSize(10).font('Helvetica');
      doc.text(billingRecord.company.name);
      doc.moveDown();

      // Items table
      doc.fontSize(12).font('Helvetica-Bold').text('Invoice Details');
      doc.moveDown(0.5);
      
      const tableTop = doc.y;
      doc.fontSize(10).font('Helvetica-Bold');
      doc.text('Description', 50, tableTop);
      doc.text('Quantity', 350, tableTop);
      doc.text('Amount', 450, tableTop);
      
      doc.moveDown(0.5);
      doc.lineWidth(1).strokeColor('#000000');
      doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
      
      doc.fontSize(10).font('Helvetica');
      doc.text('Base Subscription', 50, doc.y + 5);
      doc.text('1', 350, doc.y);
      doc.text(`£${billingRecord.amountPaid.toFixed(2)}`, 450, doc.y);
      
      doc.moveDown();
      doc.text(`Properties (${billingRecord.propertyCount} properties)`, 50, doc.y);
      doc.text(`${billingRecord.propertyCount}`, 350, doc.y);
      doc.text(`£${(billingRecord.propertyCount * 1).toFixed(2)}`, 450, doc.y);
      
      doc.moveDown(2);
      doc.lineWidth(1).strokeColor('#000000');
      doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.5);
      
      doc.fontSize(12).font('Helvetica-Bold');
      doc.text('Total Amount:', 350, doc.y);
      doc.text(`£${billingRecord.amountPaid.toFixed(2)}`, 450, doc.y);
      
      if (billingRecord.amountDue > 0) {
        doc.moveDown();
        doc.fontSize(10).font('Helvetica');
        doc.text(`Amount Due: £${billingRecord.amountDue.toFixed(2)}`, 350, doc.y);
      }

      // Footer
      doc.moveDown(4);
      doc.fontSize(8).font('Helvetica').text('Thank you for your business!', { align: 'center' });
      doc.text('Generated by TidyFlow', { align: 'center' });
      doc.text(`Generated: ${new Date().toLocaleString()}`, { align: 'center' });

      doc.end();
    });

    const checksum = await generateImmutableChecksum(pdfBuffer);
    
    // Upload with invoice-specific public ID
    const publicId = `mayaops/invoices/billing-${billingRecord.id}_${checksum.substring(0, 16)}.pdf`;
    const base64PDF = pdfBuffer.toString('base64');
    const dataUri = `data:application/pdf;base64,${base64PDF}`;
    
    const { v2: cloudinary } = await import("cloudinary");
    const uploadResult = await cloudinary.uploader.upload(dataUri, {
      public_id: publicId,
      folder: 'mayaops/invoices',
      resource_type: 'raw',
      overwrite: false,
    });

    if (!uploadResult.secure_url) {
      throw new Error('Failed to upload invoice PDF to Cloudinary');
    }

    return {
      success: true,
      pdfUrl: uploadResult.secure_url,
      pdfBuffer,
      checksum,
      generatedAt: new Date(),
    };
  } catch (error) {
    console.error('Invoice PDF generation error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      generatedAt: new Date(),
    };
  }
}

/**
 * Generate invoice PDF for payroll record (styled payslip — see payroll-invoice.ts)
 */
export async function generatePayrollInvoicePDF(
  payrollRecord: Parameters<typeof import('@/lib/payroll-invoice').generatePayrollInvoicePDF>[0]
): Promise<PDFGenerationResult> {
  const { generatePayrollInvoicePDF: generateStyled } = await import('@/lib/payroll-invoice');
  return generateStyled(payrollRecord);
}

// Legacy inline implementation removed — replaced by web/lib/payroll-invoice.ts

export async function generateImmutableChecksum(pdfBuffer: Buffer): Promise<string> {
  const crypto = await import('crypto');
  return crypto.createHash('sha256').update(pdfBuffer).digest('hex');
}