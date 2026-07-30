import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  PageOrientation,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { formatCell, isFooterRow, normalizeBlockBoundaries, RICH_MARK } from '../engine/template';
import type { TemplateSegment } from '../engine/template';

const NUMBERED_LIST_REF = 'fluxdoc-numbered-list';

export type InlineRunSpec = { text: string; bold: boolean; italics: boolean; underline: boolean };

/**
 * Split one line of raw (sentinel-marked) text into plain, testable run
 * specs — bold/italic/underline. Exported as its own step (rather than
 * building `TextRun`s directly) because `docx`'s `TextRun` doesn't expose
 * its constructor options back out, so this is the seam unit tests use.
 */
export function parseInlineRunSpecs(line: string): InlineRunSpec[] {
  const runs: InlineRunSpec[] = [];
  let bold = false;
  let italics = false;
  let underline = false;
  let buf = '';
  const flush = () => {
    if (buf !== '') runs.push({ text: buf, bold, italics, underline });
    buf = '';
  };
  for (const ch of line) {
    if (ch === RICH_MARK.boldOpen) {
      flush();
      bold = true;
    } else if (ch === RICH_MARK.boldClose) {
      flush();
      bold = false;
    } else if (ch === RICH_MARK.italicOpen) {
      flush();
      italics = true;
    } else if (ch === RICH_MARK.italicClose) {
      flush();
      italics = false;
    } else if (ch === RICH_MARK.underlineOpen) {
      flush();
      underline = true;
    } else if (ch === RICH_MARK.underlineClose) {
      flush();
      underline = false;
    } else {
      buf += ch;
    }
  }
  flush();
  return runs;
}

function parseInlineRuns(line: string): TextRun[] {
  return parseInlineRunSpecs(line).map(
    (spec) =>
      new TextRun({
        text: spec.text,
        bold: spec.bold,
        italics: spec.italics,
        underline: spec.underline ? {} : undefined,
      }),
  );
}

export type PageMargins = { top: number; right: number; bottom: number; left: number };

export type DocxOptions = {
  orientation: 'portrait' | 'landscape';
  margins: PageMargins;
  fontFamily: string;
  fontSize: number;
};

const mmToTwip = (mm: number): number => Math.round(mm * 56.6929);
const ptToHalfPoints = (pt: number): number => Math.round(pt * 2);

type ImageType = 'png' | 'jpg' | 'gif' | 'bmp';

function dataUrlToImage(src: string): { data: Uint8Array; type: ImageType } | null {
  const match = /^data:image\/(png|jpe?g|gif|bmp);base64,(.+)$/.exec(src);
  if (!match) return null;
  const binary = atob(match[2]);
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
  const type = match[1] === 'jpeg' || match[1] === 'jpg' ? 'jpg' : (match[1] as ImageType);
  return { data, type };
}

const footerBorder = {
  top: { style: BorderStyle.SINGLE, size: 12, color: '64748B' },
} as const;

function buildTable(seg: Extract<TemplateSegment, { kind: 'table' }>): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: seg.columns.map(
      (c) =>
        new TableCell({
          children: [new Paragraph({ children: [new TextRun({ text: c.label, bold: true })] })],
        }),
    ),
  });
  const bodyRows = seg.table.rows.map((row) => {
    const footer = isFooterRow(row);
    return new TableRow({
      children: seg.columns.map((c) => {
        const { text, numeric } = formatCell(row[c.index] ?? '');
        return new TableCell({
          borders: footer ? footerBorder : undefined,
          children: [
            new Paragraph({
              alignment: numeric ? AlignmentType.RIGHT : AlignmentType.LEFT,
              children: [new TextRun({ text, bold: footer })],
            }),
          ],
        });
      }),
    });
  });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

type ParaAlign = (typeof AlignmentType)[keyof typeof AlignmentType] | undefined;

/**
 * Build a docx Document from resolved template segments — block order
 * follows document order exactly (the same segment array the preview and
 * print paths render), with the full-page editor's rich formatting
 * (bold/italic/underline, alignment, lists, page breaks) reproduced via the
 * same `RICH_MARK` sentinels the preview expands, so editor/preview/print/
 * DOCX stay in parity.
 */
export function buildDocx(segments: readonly TemplateSegment[], opts: DocxOptions): Document {
  const children: (Paragraph | Table)[] = [];
  let runs: (TextRun | ImageRun | PageBreak)[] = [];
  let align: ParaAlign;
  let bullet = false;
  let numbered = false;
  const flush = () => {
    children.push(
      new Paragraph({
        children: runs,
        alignment: align,
        bullet: bullet ? { level: 0 } : undefined,
        numbering: numbered ? { reference: NUMBERED_LIST_REF, level: 0 } : undefined,
      }),
    );
    runs = [];
    align = undefined;
    bullet = false;
    numbered = false;
  };

  for (const seg of segments) {
    switch (seg.kind) {
      case 'text': {
        const lines = normalizeBlockBoundaries(seg.text).split('\n');
        lines.forEach((rawLine, i) => {
          if (i > 0) flush();
          let line = rawLine;
          if (line.startsWith(RICH_MARK.pageBreak)) {
            runs.push(new PageBreak());
            line = line.slice(1);
          } else if (line.startsWith(RICH_MARK.bulletItem)) {
            bullet = true;
            line = line.slice(1);
          } else if (line.startsWith(RICH_MARK.numberItem)) {
            numbered = true;
            line = line.slice(1);
          } else if (line.startsWith(RICH_MARK.alignCenter)) {
            align = AlignmentType.CENTER;
            line = line.slice(1);
          } else if (line.startsWith(RICH_MARK.alignRight)) {
            align = AlignmentType.RIGHT;
            line = line.slice(1);
          }
          runs.push(...parseInlineRuns(line));
        });
        break;
      }
      case 'missing':
        // Visible in the exported document too — never silently empty.
        runs.push(new TextRun({ text: `[NOT FOUND: ${seg.ref}]`, bold: true, color: 'B45309' }));
        break;
      case 'image': {
        const parsed = dataUrlToImage(seg.asset.src);
        if (!parsed) {
          runs.push(new TextRun({ text: `[NOT FOUND: ${seg.ref}]`, bold: true, color: 'B45309' }));
          break;
        }
        const ratio = seg.asset.h > 0 ? seg.asset.w / seg.asset.h : 1;
        const height = seg.height ?? seg.asset.h;
        const width = Math.max(1, Math.round(height * ratio));
        runs.push(
          new ImageRun({ type: parsed.type, data: parsed.data, transformation: { width, height } }),
        );
        break;
      }
      case 'table':
        flush();
        children.push(buildTable(seg));
        break;
    }
  }
  flush();

  return new Document({
    numbering: {
      config: [
        {
          reference: NUMBERED_LIST_REF,
          levels: [
            { level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.START },
          ],
        },
      ],
    },
    styles: {
      default: {
        document: {
          run: { font: opts.fontFamily, size: ptToHalfPoints(opts.fontSize) },
          paragraph: { spacing: { line: 300 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              orientation:
                opts.orientation === 'landscape'
                  ? PageOrientation.LANDSCAPE
                  : PageOrientation.PORTRAIT,
            },
            margin: {
              top: mmToTwip(opts.margins.top),
              right: mmToTwip(opts.margins.right),
              bottom: mmToTwip(opts.margins.bottom),
              left: mmToTwip(opts.margins.left),
            },
          },
        },
        children,
      },
    ],
  });
}

export async function docxBlob(
  segments: readonly TemplateSegment[],
  opts: DocxOptions,
): Promise<Blob> {
  return Packer.toBlob(buildDocx(segments, opts));
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
