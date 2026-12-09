import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { extractText, parseDataUrl, fetchAndExtract } from '../proposal-checker/text-extract';
import { MEETING_DOC_TYPES, MEETING_LABEL_COLORS } from './dto';

const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;

type AttachmentInput = { source: string; title?: string; dataUrl?: string; fileName?: string; url?: string };

/**
 * Meeting notes & documents — a board-curated document library. The board uploads documents (a file
 * and/or a link such as a shared Google Doc) with a type and labels; everyone reads them. There is
 * NO vote / hash / lifecycle (unlike §27 Rule Documents) — this is a plain, tagged library.
 * Mutations are board-only (enforced by BoardGuard in the controller); reads are public.
 */
@Injectable()
export class MeetingNotesService {
  constructor(private readonly prisma: PrismaService) {}

  private normType(t: string): string {
    return (MEETING_DOC_TYPES as readonly string[]).includes(t) ? t : 'MEETING_NOTES';
  }

  private labelChip(l: { id: string; name: string; color: string }) {
    return { id: l.id, name: l.name, color: l.color };
  }

  // ---- labels (board-managed taxonomy) ----

  async listLabels() {
    const rows = await this.prisma.meetingLabel.findMany({ orderBy: { name: 'asc' } });
    return rows.map((l) => this.labelChip(l));
  }

  async createLabel(dto: { name: string; color?: string }) {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('label name is required');
    const color = (MEETING_LABEL_COLORS as readonly string[]).includes(dto.color ?? '') ? (dto.color as string) : 'neutral';
    const existing = await this.prisma.meetingLabel.findUnique({ where: { name } });
    if (existing) throw new BadRequestException('a label with this name already exists');
    const l = await this.prisma.meetingLabel.create({ data: { name, color } });
    return this.labelChip(l);
  }

  async updateLabel(id: string, dto: { name?: string; color?: string }) {
    const l = await this.prisma.meetingLabel.findUnique({ where: { id } });
    if (!l) throw new NotFoundException('label not found');
    const name = dto.name?.trim();
    if (name && name !== l.name) {
      const clash = await this.prisma.meetingLabel.findUnique({ where: { name } });
      if (clash) throw new BadRequestException('a label with this name already exists');
    }
    const color = dto.color && (MEETING_LABEL_COLORS as readonly string[]).includes(dto.color) ? dto.color : undefined;
    const updated = await this.prisma.meetingLabel.update({
      where: { id },
      data: { ...(name ? { name } : {}), ...(color ? { color } : {}) },
    });
    return this.labelChip(updated);
  }

  async deleteLabel(id: string) {
    const l = await this.prisma.meetingLabel.findUnique({ where: { id } });
    if (!l) throw new NotFoundException('label not found');
    // The join rows cascade-delete, so the label simply disappears from any documents it was on.
    await this.prisma.meetingLabel.delete({ where: { id } });
    return { ok: true };
  }

  // ---- documents ----

  /** Public list: newest first, with type + labels + attachment count (no heavy body/file data). */
  async list(filterType?: string) {
    const where = filterType && (MEETING_DOC_TYPES as readonly string[]).includes(filterType) ? { docType: filterType } : {};
    const docs = await this.prisma.meetingDocument.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        labels: { include: { label: true } },
        _count: { select: { attachments: true } },
      },
    });
    return docs.map((d) => ({
      id: d.id,
      title: d.title,
      docType: d.docType,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
      attachmentCount: d._count.attachments,
      hasBody: d.bodyMd.trim().length > 0,
      labels: d.labels.map((x) => this.labelChip(x.label)),
    }));
  }

  async getOne(id: string) {
    const doc = await this.prisma.meetingDocument.findUnique({
      where: { id },
      include: {
        labels: { include: { label: true } },
        attachments: { orderBy: { sortIdx: 'asc' } },
      },
    });
    if (!doc) throw new NotFoundException('document not found');
    return {
      id: doc.id,
      title: doc.title,
      docType: doc.docType,
      bodyMd: doc.bodyMd,
      displayFilesInline: doc.displayFilesInline,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      labels: doc.labels.map((x) => this.labelChip(x.label)),
      attachments: doc.attachments.map((a) => ({
        id: a.id,
        source: a.source,
        title: a.title,
        sourceUrl: a.sourceUrl,
        fileName: a.fileName,
        mimeType: a.mimeType,
        extractedText: a.extractedText,
        hasFile: !!a.fileDataUrl,
      })),
    };
  }

  /** Ingest one attachment — UPLOAD (store the data URL + best-effort extracted text) or LINK (store
   *  the URL + best-effort fetched text). Mirrors the Rule Documents ingestion. */
  private async ingestAttachment(documentId: string, dto: AttachmentInput, sortIdx: number) {
    if (dto.source === 'UPLOAD') {
      const parsed = parseDataUrl(dto.dataUrl ?? '');
      if (!parsed) throw new BadRequestException('invalid file data');
      if (parsed.buffer.length > MAX_UPLOAD_BYTES) {
        throw new BadRequestException(`file too large (max ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB)`);
      }
      const { text, note } = await extractText(parsed.buffer, parsed.mime, dto.fileName).catch(() => ({ text: '', note: 'no extractable text' as const }));
      return this.prisma.meetingDocumentAttachment.create({
        data: {
          documentId,
          source: 'UPLOAD',
          title: (dto.title || dto.fileName || 'Document').trim().slice(0, 300),
          fileName: dto.fileName?.slice(0, 300) ?? null,
          mimeType: parsed.mime,
          fileDataUrl: dto.dataUrl,
          extractedText: text + (note ? `\n\n[${note}]` : ''),
          sortIdx,
        },
      });
    }
    const url = (dto.url ?? '').trim();
    if (!/^https?:\/\//i.test(url)) throw new BadRequestException('enter a valid http(s) link');
    const got = await fetchAndExtract(url).catch(() => null);
    return this.prisma.meetingDocumentAttachment.create({
      data: {
        documentId,
        source: 'LINK',
        title: (dto.title || url).trim().slice(0, 300),
        sourceUrl: url,
        mimeType: got?.mime ?? null,
        extractedText: got ? got.text + (got.note ? `\n\n[${got.note}]` : '') : '',
        sortIdx,
      },
    });
  }

  /** Set the document's labels to exactly `labelIds` (ignores unknown ids). */
  private async setLabels(documentId: string, labelIds: string[] | undefined) {
    if (labelIds === undefined) return;
    const valid = await this.prisma.meetingLabel.findMany({ where: { id: { in: labelIds } }, select: { id: true } });
    const ids = valid.map((v) => v.id);
    await this.prisma.$transaction([
      this.prisma.meetingDocumentLabelLink.deleteMany({ where: { documentId } }),
      ...(ids.length ? [this.prisma.meetingDocumentLabelLink.createMany({ data: ids.map((labelId) => ({ documentId, labelId })) })] : []),
    ]);
  }

  async create(userId: string, dto: { title: string; docType: string; bodyMd?: string; displayFilesInline?: boolean; attachments?: AttachmentInput[]; labelIds?: string[] }) {
    const doc = await this.prisma.meetingDocument.create({
      data: {
        title: dto.title.trim(),
        docType: this.normType(dto.docType),
        bodyMd: dto.bodyMd ?? '',
        displayFilesInline: dto.displayFilesInline ?? true,
        createdByUserId: userId,
      },
    });
    const items = dto.attachments ?? [];
    for (let i = 0; i < items.length; i++) await this.ingestAttachment(doc.id, items[i], i);
    await this.setLabels(doc.id, dto.labelIds);
    return this.getOne(doc.id);
  }

  async update(id: string, dto: { title?: string; docType?: string; bodyMd?: string; displayFilesInline?: boolean; labelIds?: string[] }) {
    const doc = await this.prisma.meetingDocument.findUnique({ where: { id } });
    if (!doc) throw new NotFoundException('document not found');
    await this.prisma.meetingDocument.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.docType !== undefined ? { docType: this.normType(dto.docType) } : {}),
        ...(dto.bodyMd !== undefined ? { bodyMd: dto.bodyMd } : {}),
        ...(dto.displayFilesInline !== undefined ? { displayFilesInline: dto.displayFilesInline } : {}),
      },
    });
    await this.setLabels(id, dto.labelIds);
    return this.getOne(id);
  }

  async remove(id: string) {
    const doc = await this.prisma.meetingDocument.findUnique({ where: { id }, select: { id: true } });
    if (!doc) throw new NotFoundException('document not found');
    await this.prisma.meetingDocument.delete({ where: { id } }); // attachments + label links cascade
    return { ok: true };
  }

  async addAttachment(id: string, dto: AttachmentInput) {
    const doc = await this.prisma.meetingDocument.findUnique({ where: { id }, select: { id: true } });
    if (!doc) throw new NotFoundException('document not found');
    const count = await this.prisma.meetingDocumentAttachment.count({ where: { documentId: id } });
    await this.ingestAttachment(id, dto, count);
    return this.getOne(id);
  }

  async removeAttachment(id: string, attachmentId: string) {
    const att = await this.prisma.meetingDocumentAttachment.findUnique({ where: { id: attachmentId } });
    if (!att || att.documentId !== id) throw new NotFoundException('attachment not found');
    await this.prisma.meetingDocumentAttachment.delete({ where: { id: attachmentId } });
    return this.getOne(id);
  }

  async renameAttachment(id: string, attachmentId: string, title: string) {
    const att = await this.prisma.meetingDocumentAttachment.findUnique({ where: { id: attachmentId } });
    if (!att || att.documentId !== id) throw new NotFoundException('attachment not found');
    await this.prisma.meetingDocumentAttachment.update({ where: { id: attachmentId }, data: { title: title.trim().slice(0, 300) } });
    return this.getOne(id);
  }

  /** Download an uploaded attachment's original file. Meeting documents are public, so is the file. */
  async getAttachmentFile(id: string, attachmentId: string) {
    const att = await this.prisma.meetingDocumentAttachment.findUnique({ where: { id: attachmentId } });
    if (!att || att.documentId !== id || !att.fileDataUrl) throw new NotFoundException('file not found');
    return { fileName: att.fileName, mimeType: att.mimeType, dataUrl: att.fileDataUrl };
  }

  /** Probe a link while composing: can we fetch + read it? Returns a short preview. */
  async probeLink(url: string) {
    const u = (url || '').trim();
    if (!/^https?:\/\//i.test(u)) throw new BadRequestException('enter a valid http(s) link');
    try {
      const { text, note, mime } = await fetchAndExtract(u);
      return { ok: true, chars: text.length, mime, note: note ?? null, preview: text.slice(0, 2000) };
    } catch (e) {
      return { ok: false, chars: 0, mime: null, note: e instanceof Error ? e.message : 'could not read the link', preview: '' };
    }
  }
}
