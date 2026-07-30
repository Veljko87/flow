/**
 * Batch D acceptance mechanics — D1: Document data model, source pills,
 * page-by-page preview math.
 */
import { describe, expect, it } from 'vitest';
import { createNode } from '../nodes/types';
import type { FluxNode } from '../nodes/types';
import { isSourceReferenced, sourcePrimaryRef } from './template';
import { withNodeDefaults } from './nodeDefaults';
import type { ComputedValue, TableValue } from './types';

describe('Document node data model', () => {
  it('creates with a name, per-side margins, font, and page-numbering defaults', () => {
    const node = createNode('document', { x: 0, y: 0 });
    expect(node.type === 'document' && node.data.name).toBe('Document');
    expect(node.type === 'document' && node.data.margins).toEqual({ top: 20, right: 20, bottom: 20, left: 20 });
    expect(node.type === 'document' && node.data.fontFamily).toBe('Inter');
    expect(node.type === 'document' && node.data.fontSize).toBe(11);
    expect(node.type === 'document' && node.data.pageNumbering).toBe(false);
  });
});

describe('withNodeDefaults (regression: crash on data persisted before this batch)', () => {
  it('backfills missing Document fields (margins/fontFamily/fontSize/pageNumbering/name) without touching existing ones', () => {
    const legacy = {
      id: 'd1',
      type: 'document',
      position: { x: 0, y: 0 },
      data: { template: 'Hello {{x}}', order: [], ports: [], filename: 'x', orientation: 'landscape' },
    } as unknown as FluxNode;
    const [restored] = withNodeDefaults([legacy]);
    expect(restored.type === 'document' && restored.data.margins).toEqual({
      top: 20,
      right: 20,
      bottom: 20,
      left: 20,
    });
    expect(restored.type === 'document' && restored.data.fontFamily).toBe('Inter');
    expect(restored.type === 'document' && restored.data.fontSize).toBe(11);
    expect(restored.type === 'document' && restored.data.pageNumbering).toBe(false);
    expect(restored.type === 'document' && restored.data.name).toBe('Document');
    // Fields already present are left completely untouched.
    expect(restored.type === 'document' && restored.data.orientation).toBe('landscape');
    expect(restored.type === 'document' && restored.data.template).toBe('Hello {{x}}');
  });

  it('is a no-op for a node that already has every field', () => {
    const node = createNode('document', { x: 0, y: 0 });
    const [result] = withNodeDefaults([node]);
    expect(result).toBe(node);
  });

  it('leaves nodes without a type untouched (e.g. an in-flight React Flow drag placeholder)', () => {
    const noType = { id: 'x', position: { x: 0, y: 0 }, data: {} } as unknown as FluxNode;
    expect(withNodeDefaults([noType])).toEqual([noType]);
  });
});

describe('sourcePrimaryRef', () => {
  it('scalar source → its own name', () => {
    const value: ComputedValue = { type: 'string', value: 'x' };
    expect(sourcePrimaryRef('note', value)).toBe('note');
  });

  it('table source → whole-table Табела: block using the first namespace alias', () => {
    const table: TableValue = { columns: [], rows: [] };
    const value: ComputedValue = { type: 'table', value: table };
    expect(sourcePrimaryRef('МЕТА / META', value)).toBe('Табела:МЕТА');
  });

  it('image source → the first registered image name', () => {
    const value: ComputedValue = {
      type: 'image',
      value: { лого: { src: 'x', w: 1, h: 1 }, печат: { src: 'y', w: 1, h: 1 } },
    };
    expect(sourcePrimaryRef('images', value)).toBe('image:лого');
  });
});

describe('isSourceReferenced', () => {
  it('scalar: false until the exact {{name}} token appears (no substring false-positives)', () => {
    const value: ComputedValue = { type: 'string', value: 'x' };
    expect(isSourceReferenced('note', value, 'Hello {{noteworthy}}')).toBe(false);
    expect(isSourceReferenced('note', value, 'Hello {{note}}')).toBe(true);
  });

  it('table: true for the whole-table block or a namespaced row-key ref', () => {
    const table: TableValue = { columns: [{ name: 'key', type: 'string' }], rows: [['Град', 'x']] };
    const value: ComputedValue = { type: 'table', value: table };
    expect(isSourceReferenced('TABLE', value, 'no refs here')).toBe(false);
    expect(isSourceReferenced('TABLE', value, '{{Табела:TABLE}}')).toBe(true);
    expect(isSourceReferenced('TABLE', value, '{{TABLE:Град}}')).toBe(true);
  });

  it('image: true once any registered image name is referenced', () => {
    const value: ComputedValue = { type: 'image', value: { лого: { src: 'x', w: 1, h: 1 } } };
    expect(isSourceReferenced('images', value, 'plain text')).toBe(false);
    expect(isSourceReferenced('images', value, '{{image:лого}}')).toBe(true);
    expect(isSourceReferenced('images', value, '{{image:80:лого}}')).toBe(true);
  });
});
