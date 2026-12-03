/**
 * TidyFlow Cleaning Service Report — PDFKit layout.
 * Visual source: TidyFlow cleaning report sample (WeasyPrint reference).
 * Called only from generateTaskPDF; does not change public APIs.
 */
import PDFDocument from 'pdfkit'
import path from 'path'
import fs from 'fs'
import type { Photo, Note, ChecklistItem } from '@prisma/client'

const MM = 72 / 25.4

const C = {
  navy: '#17294F',
  amber: '#F5B817',
  amberSoft: '#FDF6DB',
  amberText: '#AF7E00',
  text: '#44506A',
  muted: '#8A94A8',
  border: '#E3E7EF',
  surface: '#F5F7FA',
  white: '#FFFFFF',
  success: '#1D8E59',
  danger: '#BF382A',
  greenBg: '#E8F7EF',
  redSoft: '#FDF0EE',
  greyPill: '#EEF1F6',
  greyText: '#5B657A',
}

type ReportPhoto = {
  photo: Photo
  buffer: Buffer | null
  sectionIndex: number
}

export type TaskReportDrawInput = {
  taskId: number
  title: string
  status: string
  scheduledDate?: Date | string | null
  propertyAddress?: string | null
  cleanerName?: string | null
  notes: Note[]
  checklists: ChecklistItem[]
  before: ReportPhoto[]
  after: ReportPhoto[]
  pdfType: 'before' | 'after' | 'combined'
  generatedAt?: Date
}

function resolveAsset(...parts: string[]) {
  const candidates = [
    path.join(process.cwd(), ...parts),
    path.join(process.cwd(), 'web', ...parts),
    typeof __dirname === 'string' ? path.join(__dirname, ...parts) : '',
    typeof __dirname === 'string' ? path.join(__dirname, '..', ...parts) : '',
  ].filter(Boolean)
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return null
}

function registerFonts(doc: PDFKit.PDFDocument) {
  const regular =
    resolveAsset('assets', 'fonts', 'NotoSans-Regular.ttf') ||
    resolveAsset('assets', 'fonts', 'Inter-Regular.ttf')
  const bold =
    resolveAsset('assets', 'fonts', 'NotoSans-Bold.ttf') ||
    resolveAsset('assets', 'fonts', 'Inter-Bold.ttf')
  try {
    if (regular) doc.registerFont('TF', regular)
    if (bold) doc.registerFont('TF-Bold', bold)
  } catch (e) {
    console.warn('[pdf-task-report] font register failed', e)
  }
  return {
    regular: regular ? 'TF' : 'Helvetica',
    bold: bold ? 'TF-Bold' : 'Helvetica-Bold',
  }
}

function logoPath() {
  return (
    resolveAsset('assets', 'branding', 'tidyflow-logo.png') ||
    resolveAsset('assets', 'branding', 'tidyflow-logo-icon.png') ||
    resolveAsset('public', 'assets', 'logot-transparent.png')
  )
}

function escapeText(value: unknown): string {
  return String(value ?? '')
    .replace(/\u0000/g, '')
    .trim()
}

function fmtDateLong(d?: Date | string | null): string {
  if (!d) return 'Not recorded'
  const dt = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(dt.getTime())) return 'Not recorded'
  return dt.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function fmtTime(d?: Date | string | null): string {
  if (!d) return ''
  const dt = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(dt.getTime())) return ''
  return dt.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function fmtGenerated(d: Date): string {
  return `${fmtDateLong(d)} · ${fmtTime(d)}`
}

function statusStyle(status: string) {
  const s = String(status || '').toUpperCase()
  if (['APPROVED', 'COMPLETED'].includes(s)) {
    return { bg: C.greenBg, text: C.success }
  }
  if (['REJECTED', 'FAILED', 'CANCELLED', 'CANCELED'].includes(s)) {
    return { bg: C.redSoft, text: C.danger }
  }
  if (['PENDING', 'IN_PROGRESS', 'PLANNED', 'ASSIGNED', 'SUBMITTED', 'QA_REVIEW', 'DRAFT'].includes(s)) {
    return { bg: C.amberSoft, text: C.amberText }
  }
  return { bg: C.greyPill, text: C.greyText }
}

function approvalLabel(status: string): string | null {
  const s = String(status || '').toUpperCase()
  if (['APPROVED', 'COMPLETED'].includes(s)) return 'Approved'
  if (['SUBMITTED', 'QA_REVIEW'].includes(s)) return 'Pending Review'
  if (s === 'REJECTED') return 'Rejected'
  return null
}

function roundedRect(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  doc.roundedRect(x, y, w, h, r)
}

export async function drawCleaningServiceReport(
  input: TaskReportDrawInput
): Promise<Buffer> {
  const generatedAt = input.generatedAt || new Date()
  const marginX = 14 * MM
  const marginBottom = 20 * MM
  const headerH = 22 * MM
  const footerH = 14 * MM
  const gap = 5 * MM
  const cardRadius = 3 * MM
  const accentBar = 1 * MM
  const maxImgH = 96 * MM

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      bufferPages: true,
      autoFirstPage: true,
    })
    const chunks: Buffer[] = []
    doc.on('data', (c) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const fonts = registerFonts(doc)
    const logo = logoPath()
    const pageW = doc.page.width
    const pageH = doc.page.height
    const contentW = pageW - marginX * 2
    const contentBottom = pageH - marginBottom - footerH

    const propertyLabel = escapeText(input.propertyAddress) || 'Not recorded'
    const cleanerLabel = escapeText(input.cleanerName) || 'Unassigned'
    const statusLabel = escapeText(input.status || 'UNKNOWN').replace(/_/g, ' ').toUpperCase()
    const taskChip = `#${input.taskId}`
    const issues = (input.notes || []).filter((n) => n.noteType === 'issue')
    const checklists = input.checklists || []
    const before = input.before || []
    const after = input.after || []
    const showBefore = input.pdfType === 'combined' || input.pdfType === 'before'
    const showAfter = input.pdfType === 'combined' || input.pdfType === 'after'

    let isCover = true

    const ensureSpace = (needed: number) => {
      if (doc.y + needed <= contentBottom) return
      doc.addPage()
      isCover = false
      doc.y = headerH + 8
    }

    const drawLogoWordmark = (x: number, y: number, iconSize = 18) => {
      if (logo) {
        try {
          doc.image(logo, x, y, { width: iconSize, height: iconSize })
        } catch {
          /* ignore */
        }
      } else {
        roundedRect(doc, x, y, iconSize, iconSize, 4)
        doc.fill(C.navy)
      }
      const textX = x + iconSize + 6
      doc
        .font(fonts.bold)
        .fontSize(13)
        .fillColor(C.navy)
        .text('Tidy', textX, y + 2, { continued: true, lineBreak: false })
      doc.fillColor(C.amber).text('Flow', { lineBreak: false })
      doc.fillColor(C.text)
    }

    const drawCoverHeader = () => {
      drawLogoWordmark(marginX, 14 * MM, 20)

      // Task chip + status
      const st = statusStyle(input.status)
      doc.font(fonts.bold).fontSize(8)
      const statusW = doc.widthOfString(statusLabel) + 16
      doc.font(fonts.regular).fontSize(8)
      const idLabel = `Task ID `
      const idVal = taskChip
      const idW = doc.widthOfString(idLabel) + doc.font(fonts.bold).widthOfString(idVal) + 16

      let rightX = pageW - marginX - statusW
      roundedRect(doc, rightX, 15 * MM, statusW, 18, 9)
      doc.fill(st.bg)
      doc
        .font(fonts.bold)
        .fontSize(8)
        .fillColor(st.text)
        .text(statusLabel, rightX, 15 * MM + 5, { width: statusW, align: 'center' })

      rightX -= idW + 8
      roundedRect(doc, rightX, 15 * MM, idW, 18, 9)
      doc.fill(C.greyPill)
      doc
        .font(fonts.regular)
        .fontSize(8)
        .fillColor(C.muted)
        .text(idLabel, rightX + 8, 15 * MM + 5, { continued: true, lineBreak: false })
      doc.font(fonts.bold).fillColor(C.navy).text(idVal, { lineBreak: false })
    }

    const drawRunningHeader = () => {
      drawLogoWordmark(marginX, 10 * MM, 16)
      doc
        .font(fonts.regular)
        .fontSize(8)
        .fillColor(C.muted)
        .text('Cleaning Service Report · ', pageW - marginX - 220, 13 * MM, {
          continued: true,
          lineBreak: false,
          width: 220,
          align: 'right',
        })
      doc.font(fonts.bold).fillColor(C.navy).text(`Task #${input.taskId}`, {
        lineBreak: false,
      })
      doc
        .moveTo(marginX, headerH - 4)
        .lineTo(pageW - marginX, headerH - 4)
        .lineWidth(0.75)
        .strokeColor(C.border)
        .stroke()
    }

    const drawFooters = () => {
      const range = doc.bufferedPageRange()
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(range.start + i)
        const y = pageH - marginBottom - 2
        doc
          .moveTo(marginX, y - 10)
          .lineTo(pageW - marginX, y - 10)
          .lineWidth(0.75)
          .strokeColor(C.border)
          .stroke()
        if (logo) {
          try {
            doc.image(logo, marginX, y - 4, { width: 10, height: 10 })
          } catch {
            /* ignore */
          }
        }
        doc
          .font(fonts.regular)
          .fontSize(7.5)
          .fillColor(C.muted)
          .text(`Generated by TidyFlow · ${fmtGenerated(generatedAt)}`, marginX + 14, y - 3, {
            lineBreak: false,
          })
        doc.text(`Page ${i + 1} of ${range.count}`, marginX, y - 3, {
          width: contentW,
          align: 'right',
          lineBreak: false,
        })
      }
    }

    // ---- Cover title block ----
    drawCoverHeader()
    let y = 32 * MM
    doc.font(fonts.bold).fontSize(8).fillColor(C.amber).text('PHOTO EVIDENCE', marginX, y, {
      characterSpacing: 1.2,
    })
    y += 14
    doc
      .font(fonts.bold)
      .fontSize(22)
      .fillColor(C.navy)
      .text('Cleaning Service Report', marginX, y, { width: contentW })
    y = doc.y + 4
    doc
      .font(fonts.regular)
      .fontSize(10)
      .fillColor(C.text)
      .text(propertyLabel, marginX, y, { width: contentW })
    y = doc.y + 6
    doc.rect(marginX, y, 28, 2.5).fill(C.amber)
    y += 14

    // Snapshot strip
    const stripH = 42
    roundedRect(doc, marginX, y, contentW, stripH, 6)
    doc.fillAndStroke(C.surface, C.border)
    const colW = contentW / 3
    const stripItems = [
      { label: 'SERVICE DATE', value: fmtDateLong(input.scheduledDate) },
      { label: 'CLEANER', value: cleanerLabel },
      {
        label: 'PHOTO EVIDENCE',
        value: `${before.length} before · ${after.length} after`,
      },
    ]
    stripItems.forEach((item, i) => {
      const x = marginX + colW * i
      if (i > 0) {
        doc
          .moveTo(x, y + 10)
          .lineTo(x, y + stripH - 10)
          .lineWidth(0.75)
          .strokeColor(C.border)
          .stroke()
      }
      doc
        .font(fonts.bold)
        .fontSize(7)
        .fillColor(C.muted)
        .text(item.label, x + 12, y + 10, { width: colW - 20, characterSpacing: 0.4 })
      doc
        .font(fonts.bold)
        .fontSize(9.5)
        .fillColor(C.navy)
        .text(item.value, x + 12, y + 22, { width: colW - 20 })
    })
    doc.y = y + stripH + 18
    isCover = true

    const cardW = (contentW - gap) / 2
    const metaH = 22
    const framePad = 8
    const cardH = accentBar + metaH + framePad + maxImgH + framePad

    const drawSectionHeading = (
      title: string,
      count: number,
      variant: 'before' | 'after'
    ) => {
      // Keep heading with at least one photo row (or empty-state box)
      ensureSpace(count > 0 ? cardH + 40 : 70)
      const yy = doc.y
      const barColor = variant === 'before' ? C.navy : C.amber
      doc.rect(marginX, yy, 3.5, 14).fill(barColor)
      doc
        .font(fonts.bold)
        .fontSize(12)
        .fillColor(C.navy)
        .text(title, marginX + 10, yy - 1, { continued: false, lineBreak: false })
      const titleW = doc.widthOfString(title)
      const pill = `${count} photo${count === 1 ? '' : 's'}`
      doc.font(fonts.bold).fontSize(8)
      const pillW = doc.widthOfString(pill) + 14
      const pillX = marginX + 10 + titleW + 10
      roundedRect(doc, pillX, yy - 1, pillW, 16, 8)
      if (variant === 'after') {
        doc.fillAndStroke(C.amberSoft, C.amber)
        doc.fillColor(C.amberText)
      } else {
        doc.fill(C.greyPill)
        doc.fillColor(C.greyText)
      }
      doc.font(fonts.bold).fontSize(8).text(pill, pillX, yy + 3, {
        width: pillW,
        align: 'center',
      })
      doc
        .moveTo(pillX + pillW + 8, yy + 7)
        .lineTo(pageW - marginX, yy + 7)
        .lineWidth(0.75)
        .strokeColor(C.border)
        .stroke()
      doc.y = yy + 22
    }

    const drawEmptyState = (message: string) => {
      ensureSpace(48)
      const yy = doc.y
      roundedRect(doc, marginX, yy, contentW, 40, 6)
      doc.lineWidth(1).dash(3, { space: 2 }).strokeColor(C.border).fillColor(C.surface)
      doc.fillAndStroke()
      doc.undash()
      doc
        .font(fonts.regular)
        .fontSize(9.5)
        .fillColor(C.muted)
        .text(message, marginX + 14, yy + 14, { width: contentW - 28 })
      doc.y = yy + 52
    }

    const drawPhotoCard = (
      x: number,
      y0: number,
      item: ReportPhoto | null,
      variant: 'before' | 'after',
      summary?: { count: number; first?: string; last?: string; label: string }
    ) => {
      const accent = variant === 'before' ? C.navy : C.amber
      roundedRect(doc, x, y0, cardW, cardH, cardRadius)
      doc.fillAndStroke(C.white, C.border)
      // top accent
      doc.save()
      doc.rect(x, y0, cardW, accentBar).fill(accent)
      doc.restore()

      if (summary) {
        // dashed summary tile filling odd slot
        roundedRect(doc, x + 1, y0 + 1, cardW - 2, cardH - 2, cardRadius - 1)
        doc.lineWidth(1).dash(3, { space: 2 }).strokeColor(C.border).fillColor(C.surface)
        doc.fillAndStroke()
        doc.undash()
        const midY = y0 + cardH / 2 - 18
        doc
          .font(fonts.bold)
          .fontSize(22)
          .fillColor(C.navy)
          .text(String(summary.count), x + 10, midY, { width: cardW - 20, align: 'center' })
        doc
          .font(fonts.bold)
          .fontSize(8)
          .fillColor(C.navy)
          .text(summary.label, x + 10, midY + 26, {
            width: cardW - 20,
            align: 'center',
            characterSpacing: 0.3,
          })
        if (summary.first || summary.last) {
          const lines = [
            summary.first ? `First ${summary.first}` : '',
            summary.last ? `Last ${summary.last}` : '',
          ].filter(Boolean)
          doc
            .font(fonts.regular)
            .fontSize(7.5)
            .fillColor(C.muted)
            .text(lines.join('\n'), x + 10, midY + 42, { width: cardW - 20, align: 'center' })
        }
        return
      }

      if (!item) return

      const pill = `Photo ${item.sectionIndex}`
      doc.font(fonts.bold).fontSize(8)
      const pillW = Math.max(48, doc.widthOfString(pill) + 14)
      roundedRect(doc, x + 8, y0 + accentBar + 5, pillW, 14, 7)
      doc.fill(accent)
      doc
        .font(fonts.bold)
        .fontSize(8)
        .fillColor(C.white)
        .text(pill, x + 8, y0 + accentBar + 8, { width: pillW, align: 'center' })

      const captured = `Captured · ${fmtTime(item.photo.takenAt) || '—'}`
      doc
        .font(fonts.regular)
        .fontSize(7.5)
        .fillColor(C.muted)
        .text(captured, x + 8 + pillW + 6, y0 + accentBar + 8, {
          width: cardW - pillW - 22,
          align: 'right',
        })

      const imgX = x + framePad
      const imgY = y0 + accentBar + metaH
      const imgBoxW = cardW - framePad * 2
      const imgBoxH = maxImgH
      roundedRect(doc, imgX, imgY, imgBoxW, imgBoxH, 4)
      doc.fillAndStroke(C.surface, C.border)

      if (item.buffer) {
        try {
          doc.image(item.buffer, imgX + 2, imgY + 2, {
            fit: [imgBoxW - 4, imgBoxH - 4],
            align: 'center',
            valign: 'center',
          })
        } catch (e) {
          console.error('PDF image embed failed', e)
          drawUnavailable(doc, imgX, imgY, imgBoxW, imgBoxH, item.sectionIndex, fonts)
        }
      } else {
        drawUnavailable(doc, imgX, imgY, imgBoxW, imgBoxH, item.sectionIndex, fonts)
      }
    }

    const drawPhotoSection = (
      title: string,
      items: ReportPhoto[],
      variant: 'before' | 'after'
    ) => {
      drawSectionHeading(title, items.length, variant)
      if (items.length === 0) {
        drawEmptyState(
          variant === 'before'
            ? 'No before photos were recorded for this job.'
            : 'No after photos were recorded for this job.'
        )
        return
      }

      const firstTs = fmtTime(items[0]?.photo.takenAt)
      const lastTs = fmtTime(items[items.length - 1]?.photo.takenAt)
      const summaryLabel =
        variant === 'before'
          ? items.length === 1
            ? 'BEFORE PHOTO CAPTURED'
            : 'BEFORE PHOTOS CAPTURED'
          : items.length === 1
            ? 'AFTER PHOTO CAPTURED'
            : 'AFTER PHOTOS CAPTURED'

      for (let i = 0; i < items.length; i += 2) {
        ensureSpace(cardH + 12)
        // Keep heading with first row already handled; for new pages just draw cards
        if (!isCover && doc.y < headerH + 10) doc.y = headerH + 8
        const y0 = doc.y
        const left = items[i]
        const right = items[i + 1]
        drawPhotoCard(marginX, y0, left, variant)
        if (right) {
          drawPhotoCard(marginX + cardW + gap, y0, right, variant)
        } else {
          drawPhotoCard(marginX + cardW + gap, y0, null, variant, {
            count: items.length,
            first: firstTs,
            last: lastTs,
            label: summaryLabel,
          })
        }
        doc.y = y0 + cardH + 12
        isCover = false
      }

      // Even count: still show a compact summary strip? Sample shows summary only as odd-slot filler.
      // Spec: "If a section has an odd photo count, fill the empty slot..." — even = no filler. OK.
    }

    const drawPairedComparison = () => {
      const pairCount = Math.max(before.length, after.length)
      drawSectionHeading('Before & after', pairCount, 'before')
      if (pairCount === 0) {
        drawEmptyState('No before or after photos were recorded for this job.')
        return
      }
      for (let i = 0; i < pairCount; i++) {
        ensureSpace(cardH + 12)
        if (!isCover && doc.y < headerH + 10) doc.y = headerH + 8
        const y0 = doc.y
        const left = before[i]
          ? { ...before[i], sectionIndex: i + 1 }
          : null
        const right = after[i]
          ? { ...after[i], sectionIndex: i + 1 }
          : null
        if (left) {
          drawPhotoCard(marginX, y0, left, 'before')
        } else {
          drawPhotoCard(marginX, y0, null, 'before', {
            count: i + 1,
            label: 'NO BEFORE PHOTO',
          })
        }
        if (right) {
          drawPhotoCard(marginX + cardW + gap, y0, right, 'after')
        } else {
          drawPhotoCard(marginX + cardW + gap, y0, null, 'after', {
            count: i + 1,
            label: 'NO AFTER PHOTO',
          })
        }
        doc.y = y0 + cardH + 12
        isCover = false
      }
    }

    if (input.pdfType === 'combined') {
      drawPairedComparison()
    } else {
      if (showBefore) drawPhotoSection('Before Photos', before, 'before')
      if (showAfter) drawPhotoSection('After Photos', after, 'after')
    }

    // ---- Final summary page ----
    doc.addPage()
    isCover = false
    doc.y = headerH + 10

    doc.font(fonts.bold).fontSize(8).fillColor(C.amber).text('JOB SUMMARY', marginX, doc.y, {
      characterSpacing: 1.2,
    })
    doc.moveDown(0.35)
    doc.font(fonts.bold).fontSize(20).fillColor(C.navy).text('Cleaning Report', marginX, doc.y)
    const titleBottom = doc.y + 4
    doc.rect(marginX, titleBottom, 28, 2.5).fill(C.amber)
    doc.y = titleBottom + 16

    // Job Information
    const drawSubHead = (label: string) => {
      ensureSpace(28)
      const yy = doc.y
      doc.rect(marginX, yy, 3.5, 12).fill(C.amber)
      doc.font(fonts.bold).fontSize(11).fillColor(C.navy).text(label, marginX + 10, yy - 1)
      doc.y = yy + 18
    }

    drawSubHead('Job Information')
    const approval = approvalLabel(input.status)
    const infoRows: Array<{ label: string; value: string; badge?: boolean; full?: boolean }> = [
      { label: 'TASK ID', value: taskChip },
      { label: 'SERVICE DATE', value: fmtDateLong(input.scheduledDate) },
      { label: 'PROPERTY', value: propertyLabel, full: true },
      { label: 'CLEANER', value: cleanerLabel },
      { label: 'JOB STATUS', value: statusLabel, badge: true },
    ]
    if (approval) infoRows.push({ label: 'APPROVAL STATUS', value: approval })

    const infoPad = 12
    let infoY = doc.y
    // measure height roughly
    const infoH = 18 + infoRows.filter((r) => r.full).length * 36 + Math.ceil(infoRows.filter((r) => !r.full).length / 2) * 40 + 8
    ensureSpace(infoH + 8)
    infoY = doc.y
    roundedRect(doc, marginX, infoY, contentW, infoH, 6)
    doc.fillAndStroke(C.white, C.border)

    let cursorY = infoY + infoPad
    let i = 0
    while (i < infoRows.length) {
      const row = infoRows[i]
      if (row.full) {
        doc
          .font(fonts.bold)
          .fontSize(7)
          .fillColor(C.muted)
          .text(row.label, marginX + infoPad, cursorY, { characterSpacing: 0.4 })
        doc
          .font(fonts.bold)
          .fontSize(9.5)
          .fillColor(C.navy)
          .text(row.value, marginX + infoPad, cursorY + 11, { width: contentW - infoPad * 2 })
        cursorY = doc.y + 10
        i += 1
        continue
      }
      const left = infoRows[i]
      const right = infoRows[i + 1] && !infoRows[i + 1].full ? infoRows[i + 1] : null
      const half = (contentW - infoPad * 2 - 12) / 2
      const drawInfoCell = (cell: typeof left, x: number) => {
        if (!cell) return
        doc
          .font(fonts.bold)
          .fontSize(7)
          .fillColor(C.muted)
          .text(cell.label, x, cursorY, { characterSpacing: 0.4 })
        if (cell.badge) {
          const st = statusStyle(input.status)
          doc.font(fonts.bold).fontSize(8)
          const bw = doc.widthOfString(cell.value) + 14
          roundedRect(doc, x, cursorY + 11, bw, 16, 8)
          doc.fill(st.bg)
          doc
            .font(fonts.bold)
            .fontSize(8)
            .fillColor(st.text)
            .text(cell.value, x, cursorY + 14, { width: bw, align: 'center' })
        } else {
          doc
            .font(fonts.bold)
            .fontSize(9.5)
            .fillColor(C.navy)
            .text(cell.value, x, cursorY + 11, { width: half })
        }
      }
      drawInfoCell(left, marginX + infoPad)
      if (right) drawInfoCell(right, marginX + infoPad + half + 12)
      cursorY += 38
      i += right ? 2 : 1
    }
    doc.y = infoY + infoH + 16

    // Completion Summary
    drawSubHead('Completion Summary')
    const totalPhotos =
      (showBefore ? before.length : 0) + (showAfter ? after.length : 0)
    const metrics = [
      {
        label: 'TOTAL PHOTOS',
        value: String(totalPhotos),
        hero: true,
        accent: C.navy,
      },
      { label: 'BEFORE', value: String(before.length), accent: C.navy },
      { label: 'AFTER', value: String(after.length), accent: C.amber },
      { label: 'ISSUES', value: String(issues.length), accent: C.border },
      { label: 'CHECKLIST ITEMS', value: String(checklists.length), accent: C.border },
    ]
    const mGap = 6
    const mW = (contentW - mGap * 4) / 5
    const mH = 58
    ensureSpace(mH + 12)
    const mY = doc.y
    metrics.forEach((m, idx) => {
      const x = marginX + idx * (mW + mGap)
      roundedRect(doc, x, mY, mW, mH, 5)
      if (m.hero) {
        doc.fill(C.navy)
        doc.font(fonts.bold).fontSize(20).fillColor(C.amber).text(m.value, x, mY + 12, {
          width: mW,
          align: 'center',
        })
        doc
          .font(fonts.bold)
          .fontSize(6.5)
          .fillColor(C.white)
          .text(m.label, x + 4, mY + 40, { width: mW - 8, align: 'center', characterSpacing: 0.3 })
      } else {
        doc.fillAndStroke(C.white, C.border)
        doc.rect(x, mY + mH - 3, mW, 3).fill(m.accent)
        doc.font(fonts.bold).fontSize(18).fillColor(C.navy).text(m.value, x, mY + 12, {
          width: mW,
          align: 'center',
        })
        doc
          .font(fonts.bold)
          .fontSize(6.5)
          .fillColor(C.muted)
          .text(m.label, x + 4, mY + 38, { width: mW - 8, align: 'center', characterSpacing: 0.3 })
      }
    })
    doc.y = mY + mH + 16

    // Issues
    drawSubHead('Issues Reported')
    if (issues.length === 0) {
      ensureSpace(40)
      const yy = doc.y
      roundedRect(doc, marginX, yy, contentW, 36, 6)
      doc.fillAndStroke(C.greenBg, '#C8EBD8')
      doc.circle(marginX + 16, yy + 18, 5).fill(C.success)
      doc
        .font(fonts.bold)
        .fontSize(9.5)
        .fillColor(C.success)
        .text('No issues reported', marginX + 28, yy + 13)
      doc.y = yy + 48
    } else {
      ensureSpace(40)
      const yy = doc.y
      let h = 12
      issues.forEach((issue) => {
        const title = escapeText(issue.content).split('\n')[0].slice(0, 80) || 'Issue'
        const body = escapeText(issue.content)
        doc.font(fonts.bold).fontSize(9.5)
        h += 14
        doc.font(fonts.regular).fontSize(8.5)
        h += doc.heightOfString(body, { width: contentW - 36 }) + 12
      })
      ensureSpace(h)
      const boxY = doc.y
      roundedRect(doc, marginX, boxY, contentW, h, 6)
      doc.fillAndStroke(C.white, C.border)
      let iy = boxY + 10
      issues.forEach((issue) => {
        const body = escapeText(issue.content) || 'No description'
        const title = body.split('\n')[0].slice(0, 100)
        const desc = body.includes('\n') ? body.split('\n').slice(1).join(' ').trim() : ''
        doc.circle(marginX + 14, iy + 5, 3.5).fill(C.danger)
        doc
          .font(fonts.bold)
          .fontSize(9.5)
          .fillColor(C.navy)
          .text(title, marginX + 24, iy, { width: contentW - 40 })
        iy = doc.y + 2
        if (desc) {
          doc
            .font(fonts.regular)
            .fontSize(8.5)
            .fillColor(C.text)
            .text(desc, marginX + 24, iy, { width: contentW - 40 })
          iy = doc.y + 8
        } else {
          iy += 10
        }
      })
      doc.y = boxY + h + 14
    }

    // Checklist
    drawSubHead('Cleaning Checklist')
    if (checklists.length === 0) {
      drawEmptyState('No checklist items were recorded for this job.')
    } else {
      const done = checklists.filter((c) => c.isCompleted).length
      ensureSpace(30 + checklists.length * 28)
      const yy = doc.y
      const boxH = 28 + checklists.length * 26
      roundedRect(doc, marginX, yy, contentW, boxH, 6)
      doc.fillAndStroke(C.white, C.border)
      doc
        .font(fonts.bold)
        .fontSize(8.5)
        .fillColor(C.muted)
        .text(`${done} of ${checklists.length} items completed`, marginX + 12, yy + 10)
      let cy = yy + 28
      checklists.forEach((item) => {
        const doneItem = !!item.isCompleted
        if (doneItem) {
          roundedRect(doc, marginX + 12, cy, 12, 12, 3)
          doc.fill(C.navy)
          doc.font(fonts.bold).fontSize(8).fillColor(C.white).text('✓', marginX + 14, cy + 1)
        } else {
          roundedRect(doc, marginX + 12, cy, 12, 12, 3)
          doc.fillAndStroke(C.white, C.border)
        }
        doc
          .font(fonts.regular)
          .fontSize(9.5)
          .fillColor(C.navy)
          .text(escapeText(item.title) || 'Checklist item', marginX + 32, cy, {
            width: contentW - 140,
          })
        doc
          .font(fonts.bold)
          .fontSize(8)
          .fillColor(doneItem ? C.success : C.muted)
          .text(doneItem ? 'COMPLETED' : 'NOT COMPLETED', marginX, cy + 1, {
            width: contentW - 14,
            align: 'right',
          })
        cy += 26
      })
      doc.y = yy + boxH + 10
    }

    // Running headers on pages 2+
    const range = doc.bufferedPageRange()
    for (let p = 0; p < range.count; p++) {
      doc.switchToPage(range.start + p)
      if (p === 0) continue
      drawRunningHeader()
    }
    drawFooters()
    doc.end()
  })
}

function drawUnavailable(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  h: number,
  photoNum: number,
  fonts: { regular: string; bold: string }
) {
  doc.save()
  roundedRect(doc, x + 4, y + 4, w - 8, h - 8, 4)
  doc.lineWidth(1).dash(3, { space: 2 }).strokeColor(C.border).fillColor(C.white)
  doc.fillAndStroke()
  doc.undash()
  doc
    .font(fonts.bold)
    .fontSize(10)
    .fillColor(C.navy)
    .text('Photo unavailable', x + 12, y + h / 2 - 18, { width: w - 24, align: 'center' })
  doc
    .font(fonts.regular)
    .fontSize(8)
    .fillColor(C.muted)
    .text(
      `The image could not be loaded. It is still recorded as Photo ${photoNum}.`,
      x + 16,
      y + h / 2 + 2,
      { width: w - 32, align: 'center' }
    )
  doc.restore()
}
