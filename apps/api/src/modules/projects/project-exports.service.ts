import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { ImageError, type Images } from '../../infra/images/images.js';
import { PdfError, type Pdfs } from '../../infra/pdf/pdf.js';
import { XLSX_MIME } from '../../infra/spreadsheet/spreadsheet.js';
import { TemplateError, type WorkbookTemplate } from '../../infra/spreadsheet/workbook-template.js';
import type { ObjectStorage } from '../../infra/storage/object-storage.js';
import { Errors } from '../../shared/errors.js';
import type { FileDownload } from '../../shared/files.js';
import { toPage, type Page } from '../../shared/pagination.js';
import type { QuoteBlock } from '../../shared/quote-blocks.js';
import { zonedWallTime } from '../../shared/time-zone.js';
import type { UserPrincipal } from '../access/principal.js';
import { proposalTemplate } from './export/pdf/proposal-template.js';
import { blockFullMessage, QUOTE_LAYOUT, QuoteBlockFullError, quoteCells, quoteFileName } from './export/quote-sheet.js';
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
const TIERS = { gold: { suffix: 'G', label: 'Gold' }, premium: { suffix: 'P', label: 'Premium' } } as const;
type Tier = keyof typeof TIERS;
type CalendarDate = { year: number; month: number; day: number };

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
  /** O modelo da cotação, com senha (RN-167). */
  quotes: WorkbookTemplate;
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
    const { project, items, photos, blocks } = await this.deps.uow.run(async ({ repo }) => {
      const found = await repo.find(org, projectId, { forUpdate: true });
      if (!found) throw Errors.notFound(PROJECT_NOT_FOUND);
      return { project: found, items: await repo.listItems(org, projectId), photos: await repo.listPhotos(org, projectId), blocks: await repo.quoteBlocks(org, projectId) };
    });
    const number = formatProjectNumber(project.numberYear, project.numberSeq);
    const { suffix, label } = TIERS[tier];
    const documentNumber = `${number}-${suffix}`;
    const included = items.filter((i) => (tier === 'gold' ? i.includedGold : i.includedPremium));
    if (!included.length) throw Errors.unprocessable(`O pacote ${label} não tem nenhum item.`);
    const today = zonedWallTime(at.getTime(), this.deps.timeZone);

    const bytes =
      format === 'xlsx'
        ? await this.quote(tier, project, included, blocks, documentNumber, today, actor.name)
        : await this.proposal(tier, project, included, photos, documentNumber, today);

    // RN-165: a `revision` é a que foi lida, mesmo que alguém tenha gravado enquanto o arquivo era gerado.
    await this.deps.uow.run(async ({ repo, audit }) => {
      if (!(await repo.find(org, projectId, { forUpdate: true }))) throw Errors.notFound(PROJECT_NOT_FOUND);
      await repo.insertExport({ id: randomUUID(), organizationId: org, projectId, tier, format, documentNumber, projectRevision: project.revision, createdBy: actor.userId, createdAt: at });
      await audit(actor, { action: 'project.exported', entityType: 'project', entityId: projectId, after: { number, document: documentNumber, format, revision: project.revision } });
    });
    const body = { body: Readable.from([bytes]), size: bytes.length };
    return format === 'pdf'
      ? { ...body, mime: 'application/pdf', name: `${documentNumber}.pdf` }
      : { ...body, mime: XLSX_MIME, name: quoteFileName(number, project.customerName, label) };
  }

  // ───────────────────────────── apoio ─────────────────────────────

  /** RN-162: o modelo da empresa, preenchido. O bloco de cada item é o da categoria dele hoje (RN-168). */
  private async quote(tier: Tier, project: ProjectRecord, included: ItemRecord[], blocks: ReadonlyMap<string, QuoteBlock | null>, documentNumber: string, date: CalendarDate, consultant: string): Promise<Buffer> {
    const groups = groupByCategory(included).map((g) => ({ ...g, block: blocks.get(g.categoryId) ?? null }));
    const unset = groups.filter((g) => !g.block).map((g) => g.categoryName);
    if (unset.length) throw Errors.unprocessable(`Escolha o "Bloco na cotação" destas categorias, em Catálogo › Categorias: ${unset.join(', ')}.`);
    try {
      const cells = quoteCells({
        documentNumber,
        date,
        consultant,
        version: TIERS[tier].label,
        customer: { name: project.customerName, address: project.customerAddress, attention: project.customerAttention, apartmentsCount: project.apartmentsCount },
        items: groups.flatMap(({ block, items }) =>
          items.map((i) => ({
            block: block!,
            description: i.productName,
            quantity: i.quantity,
            unitCostCents: i.unitCostCents,
            unitPriceCents: i.unitPriceCents,
            supplierName: i.supplierName,
            supplierCode: i.supplierCode,
          })),
        ),
      });
      return await this.deps.quotes.fill(QUOTE_LAYOUT, cells);
    } catch (error) {
      if (error instanceof QuoteBlockFullError) throw Errors.unprocessable(blockFullMessage(error));
      if (!(error instanceof TemplateError)) throw error;
      this.deps.log.error({ err: error, problem: error.problem }, 'quote_template_failed');
      throw Errors.unavailable(
        error.problem === 'not_configured'
          ? 'O modelo do Excel ainda não foi configurado no servidor. Fale com o administrador.'
          : 'Não foi possível usar o modelo do Excel que está no servidor. Fale com o administrador.',
      );
    }
  }

  private async proposal(tier: Tier, project: ProjectRecord, included: ItemRecord[], photos: PhotoRecord[], documentNumber: string, { year, month, day }: CalendarDate): Promise<Buffer> {
    // P1: recusa em vez de cortar, para ninguém enviar ao cliente uma proposta com fotos a menos sem perceber.
    const marked = photos.filter((p) => p.includeInProposal);
    if (marked.length > MAX_PROPOSAL_PHOTOS) {
      throw Errors.unprocessable(`A proposta aceita até ${MAX_PROPOSAL_PHOTOS} fotos, e há ${marked.length} marcadas. Desmarque algumas antes de exportar.`);
    }
    const total = (i: ItemRecord) => (tier === 'gold' ? i.totalGoldCents : i.totalPremiumCents);
    const document = proposalTemplate({
      tier,
      documentNumber,
      date: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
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
