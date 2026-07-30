import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { CALCULATE_PM, PARSE_SPRATNOST, SERBIAN_PLURAL } from '../function-packs/serbian-aec';
import { getFunctionScope, getPackIds, packsUsedIn, registerPack } from '../function-packs';
import { evaluateFormula } from './formula';
import { parseCsvTable, parseKeyValueRows, parseXlsxTable, tableFromRows } from './importTable';
import { extractPath } from './jsonPath';
import { evaluateNode } from './evaluate';
import type { FluxNode } from '../nodes/types';

describe('Serbian AEC pack: PARSE_SPRATNOST', () => {
  it('parses the spec examples exactly', () => {
    expect(PARSE_SPRATNOST('П+8+Пс')).toBe('приземље, 8 спратова и повучени спрат');
    expect(PARSE_SPRATNOST('2По+Су+П+5+Пс')).toBe(
      '2 подрума, сутерен, приземље, 5 спратова и повучени спрат',
    );
  });

  it('handles all documented tokens', () => {
    expect(PARSE_SPRATNOST('По+П+Пк')).toBe('подрум, приземље и поткровље');
    expect(PARSE_SPRATNOST('П+2+Т')).toBe('приземље, 2 спрата и таван');
    expect(PARSE_SPRATNOST('П+М')).toBe('приземље и мансарда');
    expect(PARSE_SPRATNOST('П')).toBe('приземље');
  });

  it('applies paucal/plural floor forms correctly', () => {
    expect(PARSE_SPRATNOST('П+1')).toBe('приземље и 1 спрат');
    expect(PARSE_SPRATNOST('П+3')).toBe('приземље и 3 спрата');
    expect(PARSE_SPRATNOST('П+11')).toBe('приземље и 11 спратова');
    expect(PARSE_SPRATNOST('П+21')).toBe('приземље и 21 спрат');
  });

  it('keeps unknown tokens visible instead of dropping them', () => {
    expect(PARSE_SPRATNOST('П+Гаража')).toBe('приземље и Гаража');
  });
});

describe('Serbian AEC pack: SERBIAN_PLURAL', () => {
  it('follows the 1 / 2–4 / 5+ rule with teen exceptions', () => {
    expect(SERBIAN_PLURAL(1, 'спрат', 'спрата', 'спратова')).toBe('1 спрат');
    expect(SERBIAN_PLURAL(2, 'спрат', 'спрата', 'спратова')).toBe('2 спрата');
    expect(SERBIAN_PLURAL(4, 'спрат', 'спрата', 'спратова')).toBe('4 спрата');
    expect(SERBIAN_PLURAL(5, 'спрат', 'спрата', 'спратова')).toBe('5 спратова');
    expect(SERBIAN_PLURAL(11, 'спрат', 'спрата', 'спратова')).toBe('11 спратова');
    expect(SERBIAN_PLURAL(12, 'спрат', 'спрата', 'спратова')).toBe('12 спратова');
    expect(SERBIAN_PLURAL(21, 'спрат', 'спрата', 'спратова')).toBe('21 спрат');
    expect(SERBIAN_PLURAL(104, 'спрат', 'спрата', 'спратова')).toBe('104 спрата');
  });
});

describe('Serbian AEC pack: CALCULATE_PM', () => {
  it('matches the Apps Script output format with ceil adoption', () => {
    expect(CALCULATE_PM(24, 5)).toBe('24 × 5% = 1.20 - усвојено 2 ПМ');
    expect(CALCULATE_PM(20, 5)).toBe('20 × 5% = 1.00 - усвојено 1 ПМ');
    expect(CALCULATE_PM(100, 3.5)).toBe('100 × 3.5% = 3.50 - усвојено 4 ПМ');
  });
});

describe('function pack registry', () => {
  it('exposes the Serbian AEC pack in the formula scope', () => {
    expect(getPackIds()).toContain('serbian-aec');
    expect(Object.keys(getFunctionScope())).toEqual(
      expect.arrayContaining(['PARSE_SPRATNOST', 'SERBIAN_PLURAL', 'CALCULATE_PM']),
    );
  });

  it('is a single-call drop-in for new industry packs', () => {
    registerPack({
      id: 'test-pack',
      name: 'Test',
      description: '',
      functions: { DOUBLE: ((n: number) => n * 2) as (...args: never[]) => number },
    });
    expect(getPackIds()).toContain('test-pack');
    expect(evaluateFormula('DOUBLE(21)', {}, getFunctionScope())).toBe(42);
  });

  it('detects which packs a set of formulas uses', () => {
    expect(packsUsedIn(['PARSE_SPRATNOST("П+2")'])).toContain('serbian-aec');
    expect(packsUsedIn(['1 + 1'])).toEqual([]);
  });

  it('runs pack functions inside the sandboxed formula evaluator', () => {
    expect(
      evaluateFormula('PARSE_SPRATNOST(Спратност)', { 'Спратност': 'П+8+Пс' }, getFunctionScope()),
    ).toBe('приземље, 8 спратова и повучени спрат');
    expect(evaluateFormula('CALCULATE_PM(broj, 5)', { broj: 24 }, getFunctionScope())).toBe(
      '24 × 5% = 1.20 - усвојено 2 ПМ',
    );
  });

  it('lets upstream variables shadow pack functions on name collision', () => {
    expect(evaluateFormula('CALCULATE_PM', { CALCULATE_PM: 7 }, getFunctionScope())).toBe(7);
  });
});

describe('table import', () => {
  it('parses CSV with header row and numeric column inference', () => {
    const table = parseCsvTable('Спрат,Површина\nП,312.5\n1,298.4\n2,298.4');
    expect(table.columns).toEqual([
      { name: 'Спрат', type: 'string' },
      { name: 'Површина', type: 'number' },
    ]);
    expect(table.rows).toEqual([
      ['П', 312.5],
      ['1', 298.4],
      ['2', 298.4],
    ]);
  });

  it('round-trips an XLSX workbook', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Ставка', 'Количина', 'Цена'],
      ['Бетон', 12, 850.5],
      ['Арматура', 3, 1200],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Позиције');
    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const table = parseXlsxTable(buffer);
    expect(table.columns.map((c) => c.name)).toEqual(['Ставка', 'Количина', 'Цена']);
    expect(table.columns[1].type).toBe('number');
    expect(table.rows[0]).toEqual(['Бетон', 12, 850.5]);
    expect(table.rows).toHaveLength(2);
  });

  it('imports key/value pairs from columns A/B without a header row', () => {
    const pairs = parseKeyValueRows([
      ['Инвеститор', 'Градитељ д.о.о.'],
      ['Спратност', 'П+4'],
      ['', 'skipped'],
    ]);
    expect(pairs).toEqual([
      { key: 'Инвеститор', value: 'Градитељ д.о.о.' },
      { key: 'Спратност', value: 'П+4' },
    ]);
  });

  it('drops fully empty rows and defaults blank headers', () => {
    const table = tableFromRows([
      ['', 'b'],
      ['x', 1],
      ['', ''],
    ]);
    expect(table.columns[0].name).toBe('col1');
    expect(table.rows).toHaveLength(1);
  });
});

describe('dot-path extraction', () => {
  const body = { data: { items: [{ price: 42.5 }, { price: 7 }], name: 'demo' }, list: [1, 2, 3] };

  it('extracts nested values and array indices', () => {
    expect(extractPath(body, 'data.items[0].price')).toBe(42.5);
    expect(extractPath(body, 'data.items[1].price')).toBe(7);
    expect(extractPath(body, 'data.name')).toBe('demo');
    expect(extractPath(body, 'list[2]')).toBe(3);
  });

  it('returns undefined for missing paths and the root for empty path', () => {
    expect(extractPath(body, 'data.missing.deep')).toBeUndefined();
    expect(extractPath(body, 'data.items[9].price')).toBeUndefined();
    expect(extractPath(body, '')).toBe(body);
  });
});

describe('node evaluation (phase 3)', () => {
  const pos = { x: 0, y: 0 };

  it('formula node resolves pack functions', () => {
    const node: FluxNode = {
      id: 'f',
      type: 'formula',
      position: pos,
      data: { varName: 'опис', expression: 'PARSE_SPRATNOST("П+8+Пс")', ports: [] },
    };
    expect(evaluateNode(node, [])).toEqual({
      out: { type: 'string', value: 'приземље, 8 спратова и повучени спрат' },
    });
  });

  it('table node outputs its grid as a table value', () => {
    const node: FluxNode = {
      id: 't',
      type: 'table',
      position: pos,
      data: {
        namespace: 'ПОВРШИНЕ',
        table: { columns: [{ name: 'a', type: 'number' }], rows: [[1], [2]] },
      },
    };
    const out = evaluateNode(node, []);
    expect(out.out?.type).toBe('table');
  });

  it('api node replays its cached value (number vs string vs json)', () => {
    const base = { varName: 'v', url: '', path: '', runMode: 'auto' as const, lastHash: '' };
    const api = (cachedJson: string | null): FluxNode => ({
      id: 'a',
      type: 'api',
      position: pos,
      data: { ...base, cachedJson },
    });
    expect(evaluateNode(api('42.5'), []).out).toEqual({ type: 'number', value: 42.5 });
    expect(evaluateNode(api('"text"'), []).out).toEqual({ type: 'string', value: 'text' });
    expect(evaluateNode(api('{"a":1}'), []).out).toEqual({ type: 'string', value: '{"a":1}' });
    expect(evaluateNode(api(null), []).out).toBeUndefined();
  });
});
