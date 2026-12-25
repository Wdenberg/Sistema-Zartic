import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { ImageError, type Images } from '../../infra/images/images.js';
import { PdfError, type Pdfs } from '../../infra/pdf/pdf.js';
import { XLSX_MIME, type Spreadsheets } from '../../infra/spreadsheet/spreadsheet.js';
import type { ObjectStorage } from '../../infra/storage/object-storage.js';
import { Errors } from '../../shared/errors.js';
import type { FileDownload } from '../../shared/files.js';
import { toPage, type Page } from '../../shared/pagination.js';
import { zonedWallTime } from '../../shared/time-zone.js';
import type { UserPrincipal } from '../access/principal.js';
import { INTERNAL_WIDTHS, internalSheet } from './export/internal-sheet.js';
import { proposalTemplate } from './export/pdf/proposal-template.js';
import type { LoggerLike } from './project-photos.js';
import { exportDto, parseExportCursor } from './project-exports.js';
import type { ItemRecord, PhotoRecord, ProjectRecord, ProjectsUnitOfWork } from './projects.repository.js';
import { formatProjectNumber, groupByCategory } from './projects.rules.js';
import { MAX_PROPOSAL_PHOTOS, type ExportInput, type ListExportsQuery, type ProjectExportDto } from './projects.schemas.js';

const PROJECT_NOT_FOUND = 'Projeto não encontrado.';
/** Maior lado da foto no PDF: cerca de 200 pontos por polegada na largura útil da página. */
const PDF_PHOTO_SIDE = 1600;
const TIMEOUT_MS = 60_000;

/** RN-163. */
const SUFFIXES = { gold: 'G', premium: 'P', internal: 'INT' } as const;

const PDF_ERRORS = {
  busy: () => Errors.unavailable('Muitas exportações em andamento. Tente novamente em instantes.'),
  too_heavy: () => Errors.unavailable('A exportação passou do limite de tempo ou de memória. Tente novamente com menos fotos.'),
  failed: () => Errors.internal(),
};

export interface ExportsDeps {
  uow: ProjectsUnitOfWork;
  storage: ObjectStorage;
  images: Images;
  pdfs: Pdfs;
  spreadsheets: Spreadsheets;
  log: LoggerLike;
  /** A data do documento é a do fuso da empresa. */
  timeZone: string;
  clock?: () => Date;
}

/** Exportação dos projetos (docs/spec/catalogo-projetos.md, RF-160 a RF-162). Vale em qualquer status (P3). */
export class ProjectExportsService {
  private readonly clock: () => Date;
  constructor(private readonly deps: ExportsDeps) {
    this.clock = deps.clock ?? (() => new Date());
  }

  async list(actor: UserPrincipal, projectId: string, query: ListExportsQuery): Promise<Page<ProjectExportDto>> {
    const { repo } = this.deps.uow;
    if (!(await repo.find(actor.organizationId, projectId))) throw Errors.notFound(PROJECT_NOT_FOUND);
    const rows = await repo.listExports(actor.organizationId, projectId, { take: query.limit + 1, before: parseExportCursor(query.cursor) });
    const page = toPage(rows, query.limit, (e) => [e.createdAt.toISOString(), e.id]);
    return { items: page.items.map(exportDto), nextCursor: page.nextCursor };
  }

  async create(actor: UserPrincipal, projectId: string, { tier, format }: ExportInput): Promise<FileDownload> {
    const org = actor.organizationId;
    const at = this.clock();
    // Travado só durante a leitura: dados, itens e fotos da mesma `revision` (RN-164).
    const { project, items, photos } = await this.deps.uow.run(async ({ repo }) => {
      const found = await repo.find(org, projectId, { forUpdate: true });
      if (!found) throw Errors.notFound(PROJECT_NOT_FOUND);
      return { project: found, items: await repo.listItems(org, projectId), photos: await repo.listPhotos(org, projectId) };
    });
    const number = formatProjectNumber(project.numberYear, project.numberSeq);
    const documentNumber = `${number}-${SUFFIXES[tier]}`;
    const { year, month, day } = zonedWallTime(at.getTime(), this.deps.timeZone);
    const date = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;

    const bytes =
      tier === 'internal' ? await this.internal(project, items, documentNumber, date) : await this.proposal(tier, project, items, photos, documentNumber, date);

    // RN-165: a `revision` é a que foi lida, mesmo que alguém tenha gravado enquanto o arquivo era gerado.
    await this.deps.uow.run(async ({ repo, audit }) => {
      if (!(await repo.find(org, projectId, { forUpdate: true }))) throw Errors.notFound(PROJECT_NOT_FOUND);
      await repo.insertExport({ id: randomUUID(), organizationId: org, projectId, tier, format, documentNumber, projectRevision: project.revision, createdBy: actor.userId, createdAt: at });
      await audit(actor, { action: 'project.exported', entityType: 'project', entityId: projectId, after: { number, document: documentNumber, revision: project.revision } });
    });
    return { body: Readable.from([bytes]), mime: format === 'pdf' ? 'application/pdf' : XLSX_MIME, name: `${documentNumber}.${format}`, size: bytes.length };
  }

  // ───────────────────────────── apoio ─────────────────────────────

  private async internal(project: ProjectRecord, items: ItemRecord[], documentNumber: string, date: string): Promise<Buffer> {
    if (!items.length) throw Errors.unprocessable('O projeto não tem nenhum item para exportar.');
    return this.deps.spreadsheets.write(documentNumber, internalSheet(project, items, documentNumber, date), INTERNAL_WIDTHS);
  }

  private async proposal(tier: 'gold' | 'premium', project: ProjectRecord, items: ItemRecord[], photos: PhotoRecord[], documentNumber: string, date: string): Promise<Buffer> {
    const gold = tier === 'gold';
    const included = items.filter((i) => (gold ? i.includedGold : i.includedPremium));
    if (!included.length) throw Errors.unprocessable(`O pacote ${gold ? 'Gold' : 'Premium'} não tem nenhum item.`);
    // P1: recusa em vez de cortar, para ninguém enviar ao cliente uma proposta com fotos a menos sem perceber.
    const marked = photos.filter((p) => p.includeInProposal);
    if (marked.length > MAX_PROPOSAL_PHOTOS) {
      throw Errors.unprocessable(`A proposta aceita até ${MAX_PROPOSAL_PHOTOS} fotos, e há ${marked.length} marcadas. Desmarque algumas antes de exportar.`);
    }
    const total = (i: ItemRecord) => (gold ? i.totalGoldCents : i.totalPremiumCents);
    const document = proposalTemplate({
      tier,
      documentNumber,
      date,
      projectName: project.name,
      customer: {
        name: project.customerName,
        address: project.customerAddress,
        contact: project.customerContact,
        attention: project.customerAttention,
        email: project.customerEmail,
        apartmentsCount: project.apartmentsCount,
      },
      groups: groupByCategory(included).map((g) => ({
        categoryName: g.categoryName,
        items: g.items.map((i) => ({ description: i.productName, quantity: i.quantity, unitPriceCents: i.unitPriceCents, totalCents: total(i) })),
      })),
      totalCents: included.reduce((sum, i) => sum + total(i), 0),
      photos: await this.pdfPhotos(marked),
    });
    try {
      return await this.deps.pdfs.render(document);
    } catch (error) {
      if (!(error instanceof PdfError)) throw error;
      this.deps.log.error({ err: error, projectId: project.id, photos: marked.length, items: included.length }, 'project_export_failed');
      throw PDF_ERRORS[error.problem]();
    }
  }

  /** Uma por vez: só a foto reduzida fica na memória. */
  private async pdfPhotos(photos: PhotoRecord[]): Promise<Uint8Array[]> {
    const deadline = this.clock().getTime() + TIMEOUT_MS;
    const out: Uint8Array[] = [];
    for (const photo of photos) {
      if (this.clock().getTime() > deadline) throw PDF_ERRORS.too_heavy();
      out.push(await this.pdfPhoto(photo));
    }
    return out;
  }

  private async pdfPhoto(photo: PhotoRecord): Promise<Uint8Array> {
    let original: Buffer | undefined;
    try {
      const object = await this.deps.storage.get(photo.objectKey);
      original = object ? await buffer(object.body) : undefined;
    } catch (err) {
      this.deps.log.error({ err, photoId: photo.id }, 'project_photo_storage_failed');
      throw Errors.unavailable('Armazenamento de arquivos indisponível. Tente novamente.');
    }
    if (original) {
      try {
        return await this.deps.images.toJpeg(original, PDF_PHOTO_SIDE);
      } catch (error) {
        if (!(error instanceof ImageError)) throw error;
        if (error.code === 'busy') throw PDF_ERRORS.busy();
        this.deps.log.error({ err: error, photoId: photo.id }, 'project_export_photo_unreadable');
      }
    } else {
      this.deps.log.warn({ photoId: photo.id }, 'project_photo_object_missing');
    }
    throw Errors.unprocessable(`A foto "${photo.fileName}" não está disponível. Desmarque-a ou envie de novo.`);
  }
}
