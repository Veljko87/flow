import { afterEach, describe, expect, it, vi } from 'vitest';
import { affectedSubgraph, topoSort, wouldCreateCycle } from './graph';
import { evaluateFormula, sanitizeVarName } from './formula';
import { renderTemplateHtml, resolveTemplate, resolveToText } from './template';
import type { ResolveSource } from './template';
import { formatDate, offsetDate } from './dateUtils';
import { debounce } from './debounce';
import { buildDocumentSources, evaluateNode } from './evaluate';
import type { FluxNode } from '../nodes/types';

const edge = (id: string, source: string, target: string) => ({ id, source, target });

describe('graph: topological propagation', () => {
  // diamond: a → b, a → c, b → d, c → d
  const diamond = [edge('e1', 'a', 'b'), edge('e2', 'a', 'c'), edge('e3', 'b', 'd'), edge('e4', 'c', 'd')];

  it('sorts a diamond so every source precedes its targets', () => {
    const order = topoSort(new Set(['a', 'b', 'c', 'd']), diamond);
    expect(order).toHaveLength(4);
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('b'));
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('c'));
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('d'));
    expect(order.indexOf('c')).toBeLessThan(order.indexOf('d'));
  });

  it('affectedSubgraph returns only the changed node and its descendants', () => {
    expect(affectedSubgraph(diamond, ['b'])).toEqual(new Set(['b', 'd']));
    expect(affectedSubgraph(diamond, ['a'])).toEqual(new Set(['a', 'b', 'c', 'd']));
    expect(affectedSubgraph(diamond, ['d'])).toEqual(new Set(['d']));
  });

  it('topoSort throws when the subgraph contains a cycle', () => {
    const cyclic = [edge('e1', 'a', 'b'), edge('e2', 'b', 'a')];
    expect(() => topoSort(new Set(['a', 'b']), cyclic)).toThrow(/cycle/i);
  });
});

describe('graph: cycle rejection at connect-time', () => {
  const chain = [edge('e1', 'a', 'b'), edge('e2', 'b', 'c')];

  it('rejects an edge that closes a loop', () => {
    expect(wouldCreateCycle(chain, 'c', 'a')).toBe(true);
    expect(wouldCreateCycle(chain, 'b', 'a')).toBe(true);
  });

  it('rejects self-loops', () => {
    expect(wouldCreateCycle(chain, 'a', 'a')).toBe(true);
  });

  it('allows forward and sibling edges', () => {
    expect(wouldCreateCycle(chain, 'a', 'c')).toBe(false);
    expect(wouldCreateCycle(chain, 'c', 'd')).toBe(false);
  });
});

describe('placeholder resolver (Apps Script semantics)', () => {
  const meta: ResolveSource = {
    namespace: 'МЕТА / META',
    entries: {
      'Инвеститор': '„Градитељ“ д.о.о.',
      'Име улице': 'Козарачка',
      'Број улице': '15',
      'Адреса': '{{МЕТА:Име улице}} {{МЕТА:Број улице}}',
      'Спратност': 'П+4',
    },
  };

  it('resolves simple placeholders with Cyrillic keys and spaces', () => {
    const text = resolveToText(resolveTemplate('Улица: {{Име улице}} {{Број улице}}', [meta]));
    expect(text).toBe('Улица: Козарачка 15');
  });

  it('resolves namespaced placeholders, case-insensitive, via Cyrillic and Latin aliases', () => {
    expect(resolveToText(resolveTemplate('{{МЕТА:Спратност}}', [meta]))).toBe('П+4');
    expect(resolveToText(resolveTemplate('{{META:Спратност}}', [meta]))).toBe('П+4');
    expect(resolveToText(resolveTemplate('{{meta:Спратност}}', [meta]))).toBe('П+4');
  });

  it('trims whitespace inside placeholder refs', () => {
    expect(resolveToText(resolveTemplate('{{ МЕТА : Град }}…', [
      { namespace: 'МЕТА', entries: { Град: 'Београд' } },
    ]))).toBe('Београд…');
  });

  it('resolves nested values via multi-pass ({{META:Адреса}} → Козарачка 15)', () => {
    const text = resolveToText(resolveTemplate('Локација: {{META:Адреса}}', [meta]));
    expect(text).toBe('Локација: Козарачка 15');
  });

  it('resolves exactly up to 3 passes and leaves deeper nesting unresolved', () => {
    const chain: ResolveSource = {
      entries: { a: '{{b}}', b: '{{c}}', c: '{{d}}', d: 'КРАЈ' },
    };
    // depth 3: a → b → c resolves within 3 passes ({{d}} appears on pass 3)
    expect(resolveToText(resolveTemplate('{{b}}', [chain]))).toBe('КРАЈ');
    // depth 4 from {{a}}: pass1 {{b}}, pass2 {{c}}, pass3 {{d}} — out of passes
    expect(resolveToText(resolveTemplate('{{a}}', [chain]))).toBe('[NOT FOUND: d]');
  });

  it('stops early when a pass changes nothing and terminates on self-reference', () => {
    const selfRef: ResolveSource = { entries: { loop: '{{loop}}' } };
    const segments = resolveTemplate('{{loop}}', [selfRef]);
    expect(segments).toEqual([{ kind: 'missing', ref: 'loop', namespace: undefined, key: 'loop' }]);
  });

  it('merge priority: later sources override earlier ones', () => {
    const idr: ResolveSource = { namespace: 'ИДР', entries: { 'Спратност': 'П+2' } };
    const pzi: ResolveSource = { namespace: 'ПЗИ', entries: { 'Спратност': 'П+4+Пс' } };
    expect(resolveToText(resolveTemplate('{{Спратност}}', [idr, pzi]))).toBe('П+4+Пс');
    expect(resolveToText(resolveTemplate('{{Спратност}}', [pzi, idr]))).toBe('П+2');
  });

  it('namespaced refs pin an exact source even when overridden in the merge', () => {
    const idr: ResolveSource = { namespace: 'ИДР', entries: { 'Спратност': 'П+2' } };
    const pzi: ResolveSource = { namespace: 'ПЗИ', entries: { 'Спратност': 'П+4+Пс' } };
    expect(resolveToText(resolveTemplate('{{ИДР:Спратност}}', [idr, pzi]))).toBe('П+2');
    expect(resolveToText(resolveTemplate('{{ПЗИ:Спратност}}', [idr, pzi]))).toBe('П+4+Пс');
  });

  it('unresolved placeholders render as visible [NOT FOUND] chips, never empty strings', () => {
    const html = renderTemplateHtml(resolveTemplate('Потпис: {{МЕТА:Непознато}} и {{нема}}', [meta]));
    expect(html).toContain('<span class="chip-missing">[NOT FOUND: МЕТА:Непознато]</span>');
    expect(html).toContain('[NOT FOUND: нема]');
  });

  it('an empty-string value counts as resolved, not NOT FOUND', () => {
    const text = resolveToText(resolveTemplate('x{{Напомена}}y', [{ entries: { Напомена: '' } }]));
    expect(text).toBe('xy');
  });

  it('escapes HTML in text and resolved values', () => {
    const html = renderTemplateHtml(resolveTemplate('<b>{{v}}</b>', [{ entries: { v: '<i>' } }]));
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;b&gt;');
    expect(html).toContain('&lt;i&gt;');
  });
});

describe('formula sandbox', () => {
  it('evaluates expressions over upstream variables with Math available', () => {
    expect(evaluateFormula('price * qty * (1 + tax)', { price: 10, qty: 3, tax: 0.2 })).toBeCloseTo(36);
    expect(evaluateFormula('Math.round(x * 100) / 100', { x: 1.005 })).toBeTypeOf('number');
  });

  it('supports Cyrillic variable names', () => {
    expect(evaluateFormula('Ширина * Дужина', { 'Ширина': 5, 'Дужина': 4 })).toBe(20);
    expect(evaluateFormula('Име_улице + " " + Број', { 'Име_улице': 'Козарачка', 'Број': '15' })).toBe('Козарачка 15');
  });

  it('supports string results and boolean coercion', () => {
    expect(evaluateFormula('qty > 5 ? "bulk" : "retail"', { qty: 10 })).toBe('bulk');
    expect(evaluateFormula('qty > 5', { qty: 10 })).toBe('true');
  });

  it('shadows browser/runtime globals to undefined', () => {
    expect(evaluateFormula('typeof fetch', {})).toBe('undefined');
    expect(evaluateFormula('typeof window', {})).toBe('undefined');
    expect(evaluateFormula('typeof globalThis', {})).toBe('undefined');
    expect(evaluateFormula('typeof process', {})).toBe('undefined');
    expect(evaluateFormula('typeof Function', {})).toBe('undefined');
  });

  it('throws readable errors for bad expressions', () => {
    expect(() => evaluateFormula('foo(', {})).toThrow();
    expect(() => evaluateFormula('1 / 0', {})).toThrow(/finite/);
    expect(() => evaluateFormula('missing_var + 1', {})).toThrow(/missing_var/);
    expect(() => evaluateFormula('', {})).toThrow(/empty/i);
  });

  it('sanitizes variable names into identifiers, preserving Cyrillic', () => {
    expect(sanitizeVarName('Име улице')).toBe('Име_улице');
    expect(sanitizeVarName('tax rate (%)')).toBe('tax_rate____');
    expect(sanitizeVarName('1st')).toBe('_1st');
    expect(sanitizeVarName('')).toBe('value');
  });
});

describe('dates', () => {
  it('formats with token replacement', () => {
    expect(formatDate(new Date(2026, 0, 5), 'YYYY-MM-DD')).toBe('2026-01-05');
    expect(formatDate(new Date(2026, 6, 13), 'MMMM D, YYYY')).toBe('July 13, 2026');
    expect(formatDate(new Date(2026, 6, 13), 'DD.MM.YYYY.')).toBe('13.07.2026.');
  });

  it('offsets by days and months', () => {
    expect(offsetDate(new Date(2026, 0, 31), 1, 'days').getDate()).toBe(1);
    expect(offsetDate(new Date(2026, 0, 15), 2, 'months').getMonth()).toBe(2);
  });
});

describe('debounce (async-node settling)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires exactly once after a burst settles', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 1500);
    d();
    d();
    vi.advanceTimersByTime(1400);
    expect(fn).not.toHaveBeenCalled();
    d(); // restart the window
    vi.advanceTimersByTime(1499);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('cancel drops the pending call; flush runs it immediately', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 1500);
    d();
    d.cancel();
    vi.advanceTimersByTime(3000);
    expect(fn).not.toHaveBeenCalled();
    d('late' as never);
    expect(d.pending()).toBe(true);
    d.flush();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(d.pending()).toBe(false);
  });
});

describe('node evaluation', () => {
  const pos = { x: 0, y: 0 };

  it('formula node computes from named upstream inputs (incl. Cyrillic keys)', () => {
    const node: FluxNode = {
      id: 'f',
      type: 'formula',
      position: pos,
      data: { varName: 'total', expression: 'Цена * Количина', ports: [] },
    };
    const out = evaluateNode(node, [
      { edgeId: 'e1', name: 'Цена', targetHandle: 'in', value: { type: 'number', value: 10 } },
      { edgeId: 'e2', name: 'Количина', targetHandle: 'in', value: { type: 'number', value: 3 } },
    ]);
    expect(out.out).toEqual({ type: 'number', value: 30 });
  });

  it('combiner respects its explicit stacking order', () => {
    const node: FluxNode = {
      id: 'c',
      type: 'combiner',
      position: pos,
      data: { varName: 'combined', separator: ' | ', order: ['e2', 'e1'], ports: [] },
    };
    const out = evaluateNode(node, [
      { edgeId: 'e1', name: 'a', targetHandle: 'in', value: { type: 'string', value: 'first' } },
      { edgeId: 'e2', name: 'b', targetHandle: 'in', value: { type: 'string', value: 'second' } },
    ]);
    expect(out.out).toEqual({ type: 'string', value: 'second | first' });
  });

  it('data node exposes typed row outputs plus a whole-node bundle', () => {
    const node: FluxNode = {
      id: 'dt',
      type: 'data',
      position: pos,
      data: {
        namespace: 'МЕТА / META',
        rows: [
          { id: 'r1', key: 'Број улице', value: '15' },
          { id: 'r2', key: 'Град', value: 'Београд' },
          { id: 'r3', key: '', value: 'ignored' },
        ],
      },
    };
    const out = evaluateNode(node, []);
    expect(out.r1).toEqual({ type: 'number', value: 15 });
    expect(out.r2).toEqual({ type: 'string', value: 'Београд' });
    expect(out.r3).toBeUndefined();
    expect(out.src?.type).toBe('table');
    expect(out.src).toMatchObject({
      value: { rows: [['Број улице', '15'], ['Град', 'Београд']] },
    });
  });

  it('document node resolves namespaced + merged sources end-to-end', () => {
    const node: FluxNode = {
      id: 'd',
      type: 'document',
      position: pos,
      data: {
        name: 'Document',
        template: '{{МЕТА:Адреса}} — {{total}} — {{customer}}',
        order: ['e-meta', 'e-total'],
        ports: [],
        filename: 'doc',
        orientation: 'portrait' as const,
        margins: { top: 20, right: 20, bottom: 20, left: 20 },
        fontFamily: 'Inter',
        fontSize: 11,
        pageNumbering: false,
      },
    };
    const out = evaluateNode(node, [
      {
        edgeId: 'e-total',
        name: 'total',
        targetHandle: 'in',
        value: { type: 'number', value: 239.58 },
      },
      {
        edgeId: 'e-meta',
        name: 'МЕТА / META',
        targetHandle: 'in',
        value: {
          type: 'table',
          value: {
            columns: [{ name: 'key', type: 'string' }, { name: 'value', type: 'string' }],
            rows: [
              ['Име улице', 'Козарачка'],
              ['Број улице', '15'],
              ['Адреса', '{{МЕТА:Име улице}} {{МЕТА:Број улице}}'],
            ],
          },
        },
      },
    ]);
    expect(out.out?.type).toBe('html');
    const html = (out.out as { value: string }).value;
    expect(html).toContain('Козарачка 15');
    expect(html).toContain('239.58');
    expect(html).toContain('[NOT FOUND: customer]');
  });

  it('buildDocumentSources orders sources by the priority list (later overrides)', () => {
    const table = (rows: string[][]) => ({
      type: 'table' as const,
      value: { columns: [{ name: 'key', type: 'string' as const }, { name: 'value', type: 'string' as const }], rows },
    });
    const inputs = [
      { edgeId: 'e-pzi', name: 'ПЗИ', targetHandle: 'in', value: table([['Спратност', 'П+4+Пс']]) },
      { edgeId: 'e-idr', name: 'ИДР', targetHandle: 'in', value: table([['Спратност', 'П+2']]) },
    ];
    const sources = buildDocumentSources(inputs, ['e-idr', 'e-pzi']);
    expect(sources.map((s) => s.namespace)).toEqual(['ИДР', 'ПЗИ']);
    expect(resolveToText(resolveTemplate('{{Спратност}}', sources))).toBe('П+4+Пс');
  });
});
