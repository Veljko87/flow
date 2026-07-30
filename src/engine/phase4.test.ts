import { describe, expect, it } from 'vitest';
import { approxTokens, combineContext, CONTEXT_CHAR_BUDGET } from './context';
import { extractFile, tableToCsvText } from './extractFile';
import { evaluateNode } from './evaluate';
import type { FluxNode } from '../nodes/types';
import type { NodeInput } from './evaluate';

describe('context combiner engine', () => {
  it('builds a labeled corpus in source order', () => {
    const combined = combineContext([
      { label: 'floor-schedule.csv', text: 'П,312.5\n1,298.4' },
      { label: 'example.com', text: 'Example article body.' },
    ]);
    expect(combined.text).toBe(
      '--- Source: floor-schedule.csv ---\nП,312.5\n1,298.4\n\n--- Source: example.com ---\nExample article body.',
    );
    expect(combined.truncated).toBe(false);
  });

  it('labels unnamed sources visibly', () => {
    expect(combineContext([{ label: '  ', text: 'x' }]).text).toContain('--- Source: unnamed ---');
  });

  it('caps the corpus at the budget with a visible truncation marker', () => {
    const big = 'x'.repeat(CONTEXT_CHAR_BUDGET);
    const combined = combineContext([
      { label: 'big.txt', text: big },
      { label: 'dropped.txt', text: 'never fits' },
    ]);
    expect(combined.truncated).toBe(true);
    expect(combined.text.length).toBeLessThanOrEqual(CONTEXT_CHAR_BUDGET);
    expect(combined.text).toContain('…[truncated');
    expect(combined.text).not.toContain('dropped.txt');
    expect(combined.totalChars).toBeGreaterThan(CONTEXT_CHAR_BUDGET);
  });

  it('respects a custom budget and approximates tokens', () => {
    const combined = combineContext([{ label: 'a', text: 'x'.repeat(500) }], 100);
    expect(combined.text.length).toBeLessThanOrEqual(100);
    expect(approxTokens(4000)).toBe(1000);
  });
});

describe('file extraction', () => {
  it('extracts TXT and MD files as plain text', async () => {
    const file = new File(['# Naslov\n\nTehnički opis objekta.'], 'opis.md', {
      type: 'text/markdown',
    });
    const extracted = await extractFile(file);
    expect(extracted.text).toContain('Tehnički opis');
    expect(extracted.table).toBeNull(); // ExtractedFile keeps its own `table` field
    expect(extracted.pageCount).toBeNull();
  });

  it('extracts CSV files with both text and table interpretations', async () => {
    const file = new File(['Спрат,Површина\nП,312.5\n1,298.4'], 'povrsine.csv');
    const extracted = await extractFile(file);
    expect(extracted.table).not.toBeNull();
    expect(extracted.table?.columns.map((c) => c.name)).toEqual(['Спрат', 'Површина']);
    expect(extracted.text).toContain('Спрат,Површина'); // CSV serialization for context mode
  });

  it('serializes tables back to CSV text', () => {
    const csv = tableToCsvText({
      columns: [
        { name: 'a', type: 'string' },
        { name: 'b', type: 'number' },
      ],
      rows: [['x', 1]],
    });
    expect(csv.replace(/\r/g, '')).toBe('a,b\nx,1');
  });

  it('rejects unsupported file types with a readable error', async () => {
    await expect(extractFile(new File(['x'], 'image.png'))).rejects.toThrow(/unsupported/i);
  });
});

describe('node evaluation (phase 4)', () => {
  const pos = { x: 0, y: 0 };

  const fileNode = (data: Partial<Extract<FluxNode, { type?: 'file' }>['data']>): FluxNode => ({
    id: 'f',
    type: 'file',
    position: pos,
    data: {
      fileName: 'doc.pdf',
      fileSize: 10,
      text: null,
      parsedTable: null,
      pageCount: null,
      interpretation: 'context',
      ...data,
    },
  });

  it('file node outputs context text, or a table when interpreted as one', () => {
    expect(evaluateNode(fileNode({}), []).out).toBeUndefined(); // nothing uploaded
    expect(evaluateNode(fileNode({ text: 'extracted' }), []).out).toEqual({
      type: 'context',
      value: 'extracted',
    });
    const table = { columns: [{ name: 'a', type: 'number' as const }], rows: [[1]] };
    expect(
      evaluateNode(fileNode({ text: 'a\n1', parsedTable: table, interpretation: 'table' }), []).out,
    ).toEqual({
      type: 'table',
      value: table,
    });
  });

  it('weblink node replays cached readability text as context', () => {
    const node: FluxNode = {
      id: 'w',
      type: 'weblink',
      position: pos,
      data: {
        url: 'https://example.com',
        runMode: 'auto',
        lastHash: 'https://example.com',
        title: 'Example',
        domain: 'example.com',
        cachedText: 'Example Domain body text.',
      },
    };
    expect(evaluateNode(node, []).out).toEqual({
      type: 'context',
      value: 'Example Domain body text.',
    });
  });

  it('context combiner node merges inputs into one labeled corpus, in order', () => {
    const node: FluxNode = {
      id: 'c',
      type: 'contextCombiner',
      position: pos,
      data: { varName: 'corpus', order: ['e2', 'e1'], ports: [] },
    };
    const inputs: NodeInput[] = [
      {
        edgeId: 'e1',
        name: 'invoice.pdf',
        targetHandle: 'in',
        value: { type: 'context', value: 'PDF text' },
      },
      {
        edgeId: 'e2',
        name: 'example.com',
        targetHandle: 'in',
        value: { type: 'context', value: 'Article text' },
      },
    ];
    const out = evaluateNode(node, inputs);
    expect(out.out?.type).toBe('context');
    const corpus = String(out.out?.value);
    expect(corpus.indexOf('--- Source: example.com ---')).toBeLessThan(
      corpus.indexOf('--- Source: invoice.pdf ---'),
    );
    expect(corpus).toContain('Article text');
    expect(corpus).toContain('PDF text');
  });
});
