/**
 * Batch D acceptance mechanics — D2: DOCX export parity with the full-page
 * editor's rich formatting (bold/italic/underline, lists, alignment, page
 * breaks), block order preserved, correct font/A4/margins.
 */
import { describe, expect, it } from 'vitest';
import { Packer } from 'docx';
import { parseInlineRunSpecs, buildDocx } from '../export/docx';
import { resolveTemplate, RICH_MARK } from './template';

describe('parseInlineRunSpecs', () => {
  it('plain text with no marks is a single unstyled run', () => {
    expect(parseInlineRunSpecs('hello')).toEqual([
      { text: 'hello', bold: false, italics: false, underline: false },
    ]);
  });

  it('splits a bold span into its own run', () => {
    const line = `before ${RICH_MARK.boldOpen}bold${RICH_MARK.boldClose} after`;
    expect(parseInlineRunSpecs(line)).toEqual([
      { text: 'before ', bold: false, italics: false, underline: false },
      { text: 'bold', bold: true, italics: false, underline: false },
      { text: ' after', bold: false, italics: false, underline: false },
    ]);
  });

  it('supports italic and underline independently', () => {
    const line = `${RICH_MARK.italicOpen}i${RICH_MARK.italicClose}${RICH_MARK.underlineOpen}u${RICH_MARK.underlineClose}`;
    expect(parseInlineRunSpecs(line)).toEqual([
      { text: 'i', bold: false, italics: true, underline: false },
      { text: 'u', bold: false, italics: false, underline: true },
    ]);
  });

  it('supports bold+italic+underline combined on the same run', () => {
    const line = `${RICH_MARK.boldOpen}${RICH_MARK.italicOpen}${RICH_MARK.underlineOpen}all${RICH_MARK.underlineClose}${RICH_MARK.italicClose}${RICH_MARK.boldClose}`;
    expect(parseInlineRunSpecs(line)).toEqual([{ text: 'all', bold: true, italics: true, underline: true }]);
  });

  it('drops zero-length runs at mark boundaries (no empty TextRuns)', () => {
    const line = `${RICH_MARK.boldOpen}${RICH_MARK.boldClose}plain`;
    expect(parseInlineRunSpecs(line)).toEqual([{ text: 'plain', bold: false, italics: false, underline: false }]);
  });
});

describe('buildDocx — rich formatting parity (smoke: valid, non-trivial DOCX buffer)', () => {
  it('exports bold/italic/underline, a bulleted list, an aligned paragraph, and a page break without crashing', async () => {
    const template = [
      `${RICH_MARK.boldOpen}Наслов${RICH_MARK.boldClose}`,
      `${RICH_MARK.bulletItem}ставка 1`,
      `${RICH_MARK.bulletItem}ставка 2`,
      `${RICH_MARK.alignCenter}центрирано`,
      RICH_MARK.pageBreak,
      'друга страна',
    ].join('\n');
    const segments = resolveTemplate(template, []);
    const doc = buildDocx(segments, {
      orientation: 'portrait',
      margins: { top: 20, right: 20, bottom: 20, left: 20 },
      fontFamily: 'Inter',
      fontSize: 11,
    });
    const buffer = await Packer.toBuffer(doc);
    expect(buffer.length).toBeGreaterThan(1500);
    expect(buffer[0]).toBe(0x50); // DOCX is a ZIP: PK magic bytes
    expect(buffer[1]).toBe(0x4b);
  });

  it('block order follows document order: text, then table, then image, unaffected by rich marks', async () => {
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const segments = resolveTemplate(`${RICH_MARK.boldOpen}Насловна{{table:t}}{{image:80:лого}}`, [], {
      tables: [{ aliases: ['t'], table: { columns: [{ name: 'a', type: 'string' }], rows: [['x']] } }],
      images: { лого: { src: png, w: 10, h: 10 } },
    });
    expect(segments.map((s) => s.kind)).toEqual(['text', 'table', 'image']);
    const doc = buildDocx(segments, {
      orientation: 'portrait',
      margins: { top: 20, right: 20, bottom: 20, left: 20 },
      fontFamily: 'Inter',
      fontSize: 11,
    });
    const buffer = await Packer.toBuffer(doc);
    expect(buffer.length).toBeGreaterThan(1500);
  });
});
