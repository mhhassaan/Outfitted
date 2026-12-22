import { Inject, Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { join } from 'node:path';
import { AuditAction } from '../audit/audit-actions';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { APP_CONFIG } from '../config/config.module';
import type { AppConfig } from '../config/env.schema';
import { PrismaService } from '../prisma/prisma.service';
import { AssetLifecycle } from './asset-lifecycle.service';
import type { LabelsBody } from './assets.dto';

const MM = 72 / 25.4;
const COMPANY = 'Outfitted';
export const LABEL_SIZES = { '30x15': [30, 15], '50x25': [50, 25], '70x35': [70, 35] } as const;

function fontFile(pkg: string, file: string): string {
  return join(require.resolve(`${pkg}/package.json`), '..', 'files', file);
}
const FONT_LATIN = () => fontFile('@fontsource/noto-sans', 'noto-sans-latin-400-normal.woff');
const FONT_LATIN_EXT = () => fontFile('@fontsource/noto-sans', 'noto-sans-latin-ext-400-normal.woff');
const FONT_ARABIC = () => fontFile('@fontsource/noto-naskh-arabic', 'noto-naskh-arabic-arabic-400-normal.woff');
const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_EXT_RE = /[^\u0000-\u00FF\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

export interface LabelData {
  tag: string;
  url: string;
  qrDataUrl: string;
  modelName: string;
  locationName: string | null;
  labelPrintedAt: string | null;
  labelPrintCount: number;
}
interface LabelAsset {
  id: string;
  tag: string;
  itemModel: { name: string };
  location: { name: string } | null;
  labelPrintedAt: Date | null;
  labelPrintCount: number;
}

/** QR label data, single label files and the printable sheet (FR-AST-015, FR-AST-030, NFR-LOC-11). */
@Injectable()
export class LabelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
    private readonly clock: ClockService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  scanUrl(tag: string): string {
    // Absolute, so a phone camera knows which site to open (FR-AST-015, FR-AST-031).
    return `${this.config.publicWebUrl}/scan?tag=${encodeURIComponent(tag)}`;
  }

  private async assets(ids: string[]): Promise<LabelAsset[]> {
    const unique = [...new Set(ids)];
    const rows = await this.db.asset.findMany({
      where: { id: { in: unique } },
      select: { id: true, tag: true, labelPrintedAt: true, labelPrintCount: true, itemModel: { select: { name: true } }, location: { select: { name: true } } },
    });
    if (rows.length !== unique.length) {
      const have = new Set(rows.map((r) => r.id));
      throw ApiError.notFound('Asset', { missing: unique.filter((i) => !have.has(i)) });
    }
    const order = new Map(unique.map((id, i) => [id, i]));
    return rows.sort((a, b) => (order.get(a.id) as number) - (order.get(b.id) as number));
  }

  async data(id: string): Promise<LabelData> {
    const [a] = await this.assets([id]);
    const url = this.scanUrl(a.tag);
    return {
      tag: a.tag,
      url,
      qrDataUrl: await QRCode.toDataURL(url, { margin: 1, width: 256, errorCorrectionLevel: 'M' }),
      modelName: a.itemModel.name,
      locationName: a.location?.name ?? null,
      labelPrintedAt: a.labelPrintedAt?.toISOString() ?? null,
      labelPrintCount: a.labelPrintCount,
    };
  }

  /** One label as a PNG (the QR with the tag under it is drawn by the PDF; the PNG is the bare code). */
  async png(id: string): Promise<Buffer> {
    const [a] = await this.assets([id]);
    return QRCode.toBuffer(this.scanUrl(a.tag), { margin: 1, width: 400, errorCorrectionLevel: 'M' });
  }

  /** Preview file of one label; does not count as a print. */
  async singlePdf(id: string, size: keyof typeof LABEL_SIZES = '50x25'): Promise<Buffer> {
    const [a] = await this.assets([id]);
    const [w, h] = LABEL_SIZES[size];
    return this.render([a], { page: [w * MM, h * MM], cell: { w: w * MM, h: h * MM }, cols: 1, rows: 1 });
  }

  /**
   * The print sheet. The PDF is rendered first and the counters move only after it exists, in one transaction
   * with one audit row per asset; a reprint needs a reason (FR-AST-030).
   */
  async print(dto: LabelsBody, principal: Principal): Promise<Buffer> {
    const assets = await this.assets(dto.ids);
    const reprints = assets.filter((a) => a.labelPrintCount > 0);
    if (reprints.length && (!dto.reprintReason || dto.reprintReason.trim().length < 10)) {
      throw ApiError.validation([{ field: 'reprintReason', message: `a reason is required to reprint ${reprints.length} label(s) that were printed before` }]);
    }
    const layout =
      dto.layout === 'A4-3x8'
        ? { page: [595.28, 841.89] as [number, number], cell: { w: (210 / 3) * MM, h: (297 / 8) * MM }, cols: 3, rows: 8 }
        : { page: [50 * MM, 25 * MM] as [number, number], cell: { w: 50 * MM, h: 25 * MM }, cols: 1, rows: 1 };
    const pdf = await this.render(assets, layout);
    const now = this.clock.now();
    await this.prisma.runInTx(async () => {
      await this.life.lockMany(assets.map((a) => a.id));
      await this.db.asset.updateMany({ where: { id: { in: assets.map((a) => a.id) } }, data: { labelPrintedAt: now, labelPrintCount: { increment: 1 } } });
      for (const a of assets) {
        const reprint = a.labelPrintCount > 0;
        await this.life.audit.record({
          action: AuditAction.ASSET_LABEL_PRINT,
          entityType: 'asset',
          entityId: a.id,
          reason: reprint ? dto.reprintReason : undefined,
          before: { labelPrintCount: a.labelPrintCount },
          after: { labelPrintCount: a.labelPrintCount + 1, layout: dto.layout, reprint, tag: a.tag, by: principal.userId },
        });
      }
    });
    return pdf;
  }

  private render(assets: LabelAsset[], layout: { page: [number, number]; cell: { w: number; h: number }; cols: number; rows: number }): Promise<Buffer> {
    return (async () => {
      const doc = new PDFDocument({ size: layout.page, margin: 0, autoFirstPage: false, info: { Title: 'Outfitted asset labels' } });
      doc.registerFont('latin', FONT_LATIN());
      doc.registerFont('latin-ext', FONT_LATIN_EXT());
      doc.registerFont('arabic', FONT_ARABIC());
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      const done = new Promise<Buffer>((resolve, reject) => {
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
      });
      const perPage = layout.cols * layout.rows;
      const pad = Math.min(layout.cell.h * 0.08, 6);
      for (let i = 0; i < assets.length; i++) {
        if (i % perPage === 0) doc.addPage();
        const slot = i % perPage;
        const x = (slot % layout.cols) * layout.cell.w;
        const y = Math.floor(slot / layout.cols) * layout.cell.h;
        const a = assets[i];
        const qr = await QRCode.toBuffer(this.scanUrl(a.tag), { margin: 0, width: 300, errorCorrectionLevel: 'M' });
        const q = layout.cell.h - pad * 2;
        doc.image(qr, x + pad, y + pad, { width: q, height: q });
        const tx = x + pad * 2 + q;
        const tw = layout.cell.w - (tx - x) - pad;
        const size = Math.max(5, Math.min(11, layout.cell.h / 3.2));
        const text = (s: string, ty: number, fs: number) => {
          const font = ARABIC_RE.test(s) ? 'arabic' : LATIN_EXT_RE.test(s) ? 'latin-ext' : 'latin';
          doc
            .font(font)
            .fontSize(fs)
            .fillColor('#000')
            .text(s, tx, ty, { width: tw, height: fs * 1.3, lineBreak: false, ellipsis: true });
        };
        text(COMPANY, y + pad, size * 0.8);
        text(a.tag, y + pad + size * 1.1, size * 1.15);
        text(a.itemModel.name, y + pad + size * 2.5, size * 0.85);
        if (a.location) text(a.location.name, y + pad + size * 3.6, size * 0.75);
      }
      if (assets.length === 0) doc.addPage();
      doc.end();
      return done;
    })();
  }
}
