import { describe, expect, it } from 'vitest';
import { Packer } from 'docx';
import {
  formatCell,
  isFooterRow,
  renderTemplateHtml,
  resolveTemplate,
  resolveTemplateDetailed,
  resolveToTemplateText,
} from './template';
import type { ResolveOptions, ResolveSource } from './template';
import { buildFilename, sanitizeFilename } from './filename';
import { buildDocx } from '../export/docx';
import { serializeWorkflow, deserializeWorkflow } from '../store/workflowSchema';
import { serbianAecPreset } from '../store/presets/serbianAec';
import type { TableValue } from './types';

// 1×1 transparent PNG
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const surfaces: TableValue = {
  columns: [
    { name: 'Просторија', type: 'string' },
    { name: 'Површина', type: 'number' },
  ],
  rows: [
    ['Дневна соба', 24.5],
    ['Кухиња', '12.8'],
    ['Укупно', 37.3],
  ],
};

const options: ResolveOptions = {
  images: { лого: { src: PNG, w: 1, h: 1 } },
  tables: [{ aliases: ['површине', 'povrsine'], table: surfaces }],
};

describe('image placeholders', () => {
  it('resolves {{image:id}} and {{image:HEIGHT:id}} with proportional height', () => {
    const segs = resolveTemplate('{{image:лого}} и {{image:120:лого}}', [], options);
    const images = segs.filter((s) => s.kind === 'image');
    expect(images).toHaveLength(2);
    expect(images[0]).toMatchObject({ name: 'лого', height: undefined });
    expect(images[1]).toMatchObject({ name: 'лого', height: 120 });
    expect(renderTemplateHtml(segs)).toContain('style="height:120px"');
  });

  it('unknown or blob-less images render as NOT FOUND chips', () => {
    const segs = resolveTemplate('{{image:нема}}', [], options);
    expect(segs[0]).toMatchObject({ kind: 'missing', ref: 'image:нема' });
    const stripped = resolveTemplate('{{image:лого}}', [], {
      images: { лого: { src: '', w: 1, h: 1 } },
    });
    expect(stripped[0].kind).toBe('missing');
  });
});

describe('table placeholders', () => {
  it('resolves {{Табела:id}} case-insensitively via aliases', () => {
    const segs = resolveTemplate('{{Табела:ПОВРШИНЕ}}', [], options);
    expect(segs[0].kind).toBe('table');
    const html = renderTemplateHtml(segs);
    expect(html).toContain('<table>');
    expect(html).toContain('Дневна соба');
  });

  it('formats numeric cells to 2 decimals and detects footer rows by prefix', () => {
    const html = renderTemplateHtml(resolveTemplate('{{table:povrsine}}', [], options));
    expect(html).toContain('>24.50<');
    expect(html).toContain('>12.80<');
    expect(html).toContain('class="doc-footer"');
    expect(isFooterRow(['Укупно м2', 37.3])).toBe(true);
    expect(isFooterRow(['Кухиња', 5])).toBe(false);
    expect(formatCell('12.8')).toEqual({ text: '12.80', numeric: true });
    expect(formatCell('Кухиња')).toEqual({ text: 'Кухиња', numeric: false });
  });

  it('supports column subset with custom header labels', () => {
    const html = renderTemplateHtml(
      resolveTemplate('{{table:povrsine:Површина=Квадратура}}', [], options),
    );
    expect(html).toContain('<th>Квадратура</th>');
    expect(html).not.toContain('<th>Просторија</th>');
  });
});

describe('provenance (source badges)', () => {
  it('reports which source supplied each resolved ref', () => {
    const meta: ResolveSource = { namespace: 'МЕТА', label: 'МЕТА', entries: { 'Спратност': 'П+2' } };
    const pgd: ResolveSource = { namespace: 'ПГД', label: 'ПГД', entries: { 'Спратност': 'П+4' } };
    const { provenance } = resolveTemplateDetailed('{{Спратност}} {{МЕТА:Спратност}}', [meta, pgd]);
    expect(provenance['Спратност']).toBe('ПГД'); // inherited from the overriding phase
    expect(provenance['МЕТА:Спратност']).toBe('МЕТА'); // pinned ref
  });
});

describe('template node partial resolution', () => {
  it('substitutes what it can, re-emits the rest as placeholders', () => {
    const src: ResolveSource = { entries: { Град: 'Београд' } };
    const segs = resolveTemplate('{{Град}}, {{МЕТА:Инвеститор}}, {{image:лого}}', [src]);
    expect(resolveToTemplateText(segs)).toBe('Београд, {{МЕТА:Инвеститор}}, {{image:лого}}');
  });
});

describe('filename builder', () => {
  const meta: ResolveSource = {
    namespace: 'МЕТА',
    entries: { 'Име улице': 'Козарачка', 'Број улице': '15' },
  };

  it('builds filenames from placeholder patterns', () => {
    expect(buildFilename('ПГД - {{Име улице}} {{Број улице}}', [meta])).toBe('ПГД - Козарачка 15');
  });

  it('drops unresolved placeholders and strips illegal characters', () => {
    expect(buildFilename('ИДР - {{Нема}}', [meta])).toBe('ИДР -');
    expect(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j')).toBe('a b c d e f g h i j');
    expect(buildFilename('{{Нема}}', [])).toBe('document');
  });
});

describe('docx export', () => {
  it('produces a valid DOCX buffer with text, image, table and NOT FOUND runs', async () => {
    const segs = resolveTemplate(
      'Насловна\n\n{{image:80:лого}}\n{{table:povrsine}}\n{{Непознато}}',
      [],
      options,
    );
    const doc = buildDocx(segs, {
      orientation: 'portrait',
      margins: { top: 20, right: 20, bottom: 20, left: 20 },
      fontFamily: 'Inter',
      fontSize: 11,
    });
    const buffer = await Packer.toBuffer(doc);
    expect(buffer.length).toBeGreaterThan(1500);
    // DOCX is a ZIP: PK magic bytes
    expect(buffer[0]).toBe(0x50);
    expect(buffer[1]).toBe(0x4b);
  });
});

describe('.fluxdoc portable workflow format', () => {
  it('round-trips the Serbian AEC preset intact (image blobs by reference)', () => {
    const { nodes, edges } = serbianAecPreset();
    const file = serializeWorkflow('AEC test', nodes, edges);
    expect(file.fluxdoc).toBe(true);
    expect(file.version).toBe(1);
    // self-documenting required inputs derived from namespaced template refs
    expect(file.requiredInputs.some((r) => r.key === 'Инвеститор')).toBe(true);

    const restored = deserializeWorkflow(JSON.parse(JSON.stringify(file)));
    expect(restored.nodes).toHaveLength(nodes.length);
    expect(restored.edges).toHaveLength(edges.length);
    expect(restored.missingPacks).toEqual([]);
    const meta = restored.nodes.find((n) => n.id === 'aec-meta');
    expect(meta?.type).toBe('data');
    if (meta?.type === 'data') {
      expect(meta.data.rows.find((r) => r.key === 'Адреса')?.value).toBe(
        '{{МЕТА:Име улице}} {{МЕТА:Број улице}}',
      );
    }
  });

  it('rejects invalid files with a readable error', () => {
    expect(() => deserializeWorkflow({ hello: 'world' })).toThrow(/not a valid/i);
    expect(() =>
      deserializeWorkflow({ fluxdoc: true, version: 1, name: 'x', graph: { nodes: [{ id: 'a', type: 'nope', position: { x: 0, y: 0 }, data: {} }], edges: [] } }),
    ).toThrow();
  });

  it('reports missing function packs gracefully (installed packs are not missing)', () => {
    const { nodes, edges } = serbianAecPreset();
    const file = serializeWorkflow('t', nodes, edges);
    const withPacks = { ...file, functionPacks: ['serbian-aec', 'austrian-einreichplanung'] };
    const restored = deserializeWorkflow(withPacks);
    expect(restored.missingPacks).toEqual(['austrian-einreichplanung']);
  });

  it('cascade: a ПГД override changes ПГД/ПЗИ documents but not ИДР', () => {
    // Simulate the acceptance scenario at resolver level using preset wiring.
    const meta: ResolveSource = { namespace: 'МЕТА / META', label: 'МЕТА', entries: { 'Спратност': 'По+П+4' } };
    const idr: ResolveSource = { namespace: 'ИДР / IDR', label: 'ИДР', entries: {} };
    const pgd: ResolveSource = { namespace: 'ПГД / PGD', label: 'ПГД', entries: { 'Спратност': 'По+П+6' } };
    const pzi: ResolveSource = { namespace: 'ПЗИ / PZI', label: 'ПЗИ', entries: {} };
    const resolve = (sources: ResolveSource[]) =>
      resolveTemplateDetailed('{{Спратност}}', sources);

    const idrDoc = resolve([meta, idr]);
    const pgdDoc = resolve([meta, idr, pgd]);
    const pziDoc = resolve([meta, idr, pgd, pzi]);
    const text = (r: ReturnType<typeof resolve>) =>
      r.segments.map((s) => (s.kind === 'text' ? s.text : '')).join('');

    expect(text(idrDoc)).toBe('По+П+4'); // ИДР unaffected
    expect(text(pgdDoc)).toBe('По+П+6'); // overridden
    expect(text(pziDoc)).toBe('По+П+6'); // inherited from ПГД
    expect(pziDoc.provenance['Спратност']).toBe('ПГД');
    expect(idrDoc.provenance['Спратност']).toBe('МЕТА');
  });
});
