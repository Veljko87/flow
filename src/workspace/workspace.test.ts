/**
 * Task A — workspace schema + Phase 1 migration.
 *
 * The migration is the highest-risk part of this task: it is the only code that
 * can destroy a user's existing Phase 1 work. Spec §24 requires that nothing is
 * silently discarded, so these tests are written around preservation first.
 */
import { describe, expect, it } from 'vitest';
import {
  createEmptyWorkspace,
  DEFAULT_DOCUMENT_SETTINGS,
  RIGHT_TABS,
  WORKSPACE_SCHEMA_VERSION,
  workspaceStateSchema,
} from './schema';
import { migrateFromPhase1, parseWorkspace, readLegacyGraph } from './migrate';

/* ------------------------------------------------------------------ */
/* Schema                                                              */
/* ------------------------------------------------------------------ */

describe('workspace schema', () => {
  it('a fresh workspace validates and opens on a usable project/phase/document', () => {
    const ws = createEmptyWorkspace('Test Project');
    expect(workspaceStateSchema.safeParse(ws).success).toBe(true);

    const project = ws.projects[ws.activeProjectId];
    expect(project.name).toBe('Test Project');
    expect(project.phaseIds).toHaveLength(1);
    expect(ws.phases[project.activePhaseId]).toBeDefined();
    expect(ws.documents[project.activeDocumentId]).toBeDefined();
    expect(ws.schemaVersion).toBe(WORKSPACE_SCHEMA_VERSION);
  });

  it('exposes exactly the three right-panel tabs the spec allows', () => {
    // Spec §15: no SUBJECTS, no generic CHAT, no UTILITIES.
    expect(RIGHT_TABS).toEqual(['TOPIC', 'TOPICS', 'NOMINAL DATA']);
  });

  it('rejects a workspace missing a required collection', () => {
    const ws = createEmptyWorkspace() as Record<string, unknown>;
    delete ws.fieldValues;
    expect(workspaceStateSchema.safeParse(ws).success).toBe(false);
  });

  it('defaults a document to A4 portrait with per-side margins', () => {
    const ws = createEmptyWorkspace();
    const doc = ws.documents[ws.projects[ws.activeProjectId].activeDocumentId];
    expect(doc.settings.pageSize).toBe('A4');
    expect(doc.settings.orientation).toBe('portrait');
    expect(doc.settings.margins).toEqual({ top: 25, right: 20, bottom: 25, left: 25 });
    expect(doc.settings.showNonPrintingCharacters).toBe(false);
  });

  it('gives each new document its own margins object (no shared mutable default)', () => {
    const a = createEmptyWorkspace();
    const docA = a.documents[a.projects[a.activeProjectId].activeDocumentId];
    docA.settings.margins.top = 99;
    expect(DEFAULT_DOCUMENT_SETTINGS.margins.top).toBe(25);
  });
});

/* ------------------------------------------------------------------ */
/* Legacy graph reading                                                */
/* ------------------------------------------------------------------ */

describe('readLegacyGraph', () => {
  it('accepts the zustand-persisted { state: { nodes, edges } } wrapper', () => {
    const graph = readLegacyGraph({ state: { nodes: [{ id: 'a', type: 'data' }], edges: [] }, version: 0 });
    expect(graph?.nodes).toHaveLength(1);
  });

  it('accepts a bare { nodes, edges } graph', () => {
    expect(readLegacyGraph({ nodes: [], edges: [] })?.nodes).toEqual([]);
  });

  it('returns null for anything that is not a graph', () => {
    expect(readLegacyGraph(null)).toBeNull();
    expect(readLegacyGraph('nope')).toBeNull();
    expect(readLegacyGraph({ state: {} })).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Migration                                                           */
/* ------------------------------------------------------------------ */

const dataNode = (id: string, namespace: string, rows: { key: string; value: string }[]) => ({
  id,
  type: 'data',
  position: { x: 0, y: 0 },
  data: { namespace, rows: rows.map((r, i) => ({ id: `${id}-r${i}`, ...r })) },
});

const documentNode = (id: string, name: string, template: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: 'document',
  position: { x: 0, y: 0 },
  data: {
    name,
    template,
    order: [],
    ports: [],
    filename: `${name} - {{key}}`,
    orientation: 'portrait',
    margins: { top: 20, right: 15, bottom: 20, left: 15 },
    fontFamily: 'Inter',
    fontSize: 12,
    pageNumbering: true,
    ...extra,
  },
});

describe('migrateFromPhase1', () => {
  it('seeds a fresh workspace when there is nothing to migrate', () => {
    const result = migrateFromPhase1(null);
    expect(result.migrated).toBe(false);
    expect(workspaceStateSchema.safeParse(result.workspace).success).toBe(true);
    expect(result.workspace.legacyArchive).toBeNull();
  });

  it('converts Data node rows into Nominal Data fields, preserving namespace and Cyrillic keys', () => {
    const raw = {
      state: {
        nodes: [dataNode('d1', 'МЕТА / META', [
          { key: 'Инвеститор', value: 'Градитељ д.о.о.' },
          { key: 'Град', value: 'Београд' },
        ])],
        edges: [],
      },
    };
    const { workspace, stats } = migrateFromPhase1(raw);
    const definitions = Object.values(workspace.fieldDefinitions);
    expect(stats.fields).toBe(2);
    expect(definitions.map((f) => f.key).sort()).toEqual(['Град', 'Инвеститор']);
    expect(definitions[0].namespace).toBe('МЕТА / META');

    const grad = definitions.find((f) => f.key === 'Град');
    const value = Object.values(workspace.fieldValues).find((v) => v.fieldId === grad?.id);
    expect(value?.value).toEqual({ type: 'text', text: 'Београд' });
  });

  it('skips blank keys but keeps blank values', () => {
    const raw = {
      state: {
        nodes: [dataNode('d1', 'META', [
          { key: '   ', value: 'orphan' },
          { key: 'Area', value: '' },
        ])],
        edges: [],
      },
    };
    const { workspace } = migrateFromPhase1(raw);
    const definitions = Object.values(workspace.fieldDefinitions);
    expect(definitions).toHaveLength(1);
    expect(definitions[0].key).toBe('Area');
    expect(Object.values(workspace.fieldValues)[0].value).toEqual({ type: 'text', text: '' });
  });

  it('converts Document nodes and preserves their template content losslessly', () => {
    const template = '<p>Инвеститор: {{МЕТА:Инвеститор}}</p>';
    const raw = { state: { nodes: [documentNode('doc1', 'ПГД', template)], edges: [] } };
    const { workspace } = migrateFromPhase1(raw);
    const docs = Object.values(workspace.documents);
    expect(docs).toHaveLength(1);
    expect(docs[0].name).toBe('ПГД');
    // The real user content must survive until Task B's editor can import it.
    expect(docs[0].legacyTemplate).toBe(template);
    expect(docs[0].filenamePattern).toBe('ПГД - {{key}}');
  });

  it('carries document page settings across', () => {
    const raw = { state: { nodes: [documentNode('doc1', 'D', '', { orientation: 'landscape' })], edges: [] } };
    const doc = Object.values(migrateFromPhase1(raw).workspace.documents)[0];
    expect(doc.settings.orientation).toBe('landscape');
    expect(doc.settings.margins).toEqual({ top: 20, right: 15, bottom: 20, left: 15 });
    expect(doc.settings.fontFamily).toBe('Inter');
    expect(doc.settings.fontSize).toBe(12);
    expect(doc.settings.pageNumbering).toBe(true);
  });

  it('upgrades the older flat marginMm shape to per-side margins', () => {
    const node = documentNode('doc1', 'D', '');
    delete (node.data as Record<string, unknown>).margins;
    (node.data as Record<string, unknown>).marginMm = 30;
    const doc = Object.values(migrateFromPhase1({ state: { nodes: [node], edges: [] } }).workspace.documents)[0];
    expect(doc.settings.margins).toEqual({ top: 30, right: 30, bottom: 30, left: 30 });
  });

  it('maps Batch E group frames to phases using explicit memberIds', () => {
    const raw = {
      state: {
        nodes: [
          documentNode('doc1', 'Главна свеска', ''),
          documentNode('doc2', 'Архитектура', ''),
          documentNode('doc3', 'Loose', ''),
          { id: 'g1', type: 'group', data: { label: 'ИДР', collapsed: false, memberIds: ['doc1', 'doc2'] } },
        ],
        edges: [],
      },
    };
    const { workspace } = migrateFromPhase1(raw);
    const phases = Object.values(workspace.phases);
    const idr = phases.find((p) => p.name === 'ИДР');
    expect(idr).toBeDefined();
    expect(idr?.documentIds).toHaveLength(2);

    // The ungrouped document still gets a home — it is never dropped.
    const allDocIds = phases.flatMap((p) => p.documentIds);
    expect(allDocIds).toHaveLength(3);
  });

  it('archives the ENTIRE original graph verbatim, not just the leftovers', () => {
    const raw = {
      state: {
        nodes: [
          dataNode('d1', 'META', [{ key: 'k', value: 'v' }]),
          { id: 'f1', type: 'formula', data: { varName: 'x', expression: 'a*b', ports: [] } },
          { id: 'c1', type: 'chart', data: { chartType: 'bar', xCol: '', yCol: '' } },
        ],
        edges: [{ id: 'e1', source: 'd1', target: 'f1' }],
      },
    };
    const { workspace, stats } = migrateFromPhase1(raw);
    const archive = workspace.legacyArchive;
    expect(archive).not.toBeNull();
    expect(stats.archivedNodes).toBe(2); // formula + chart had no document-first equivalent

    // Full fidelity: the whole graph is recoverable, including the converted node.
    const payload = archive?.payload as { nodes: unknown[]; edges: unknown[] };
    expect(payload.nodes).toHaveLength(3);
    expect(payload.edges).toHaveLength(1);
    expect(archive?.acknowledged).toBe(false);
  });

  it('always produces at least one document even from a data-only graph', () => {
    const raw = { state: { nodes: [dataNode('d1', 'META', [{ key: 'k', value: 'v' }])], edges: [] } };
    const { workspace } = migrateFromPhase1(raw);
    const project = workspace.projects[workspace.activeProjectId];
    expect(Object.keys(workspace.documents).length).toBeGreaterThanOrEqual(1);
    // Active pointers must reference real entities, or the app opens broken.
    expect(workspace.documents[project.activeDocumentId]).toBeDefined();
    expect(workspace.phases[project.activePhaseId]).toBeDefined();
  });

  it('produces a workspace that passes full schema validation', () => {
    const raw = {
      state: {
        nodes: [
          dataNode('d1', 'МЕТА', [{ key: 'Инвеститор', value: 'X' }]),
          documentNode('doc1', 'ПГД', '<p>{{МЕТА:Инвеститор}}</p>'),
          { id: 'g1', type: 'group', data: { label: 'ПГД фаза', collapsed: false, memberIds: ['doc1'] } },
          { id: 'llm', type: 'instruction', data: { varName: 'r', prompt: 'p' } },
        ],
        edges: [{ id: 'e1', source: 'd1', target: 'doc1' }],
      },
    };
    const { workspace, migrated } = migrateFromPhase1(raw);
    expect(migrated).toBe(true);
    const parsed = workspaceStateSchema.safeParse(workspace);
    expect(parsed.success).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Corrupted-state recovery                                            */
/* ------------------------------------------------------------------ */

describe('parseWorkspace', () => {
  it('passes a valid workspace through untouched', () => {
    const ws = createEmptyWorkspace();
    const { workspace, recovered } = parseWorkspace(ws);
    expect(recovered).toBe(false);
    expect(workspace.activeProjectId).toBe(ws.activeProjectId);
  });

  it('recovers from corrupted saved data without throwing, preserving the raw blob', () => {
    const corrupted = { schemaVersion: 1, projects: 'not-an-object' };
    const { workspace, recovered } = parseWorkspace(corrupted);
    expect(recovered).toBe(true);
    // Usable app...
    expect(workspaceStateSchema.safeParse(workspace).success).toBe(true);
    // ...and the unreadable data is still kept, not deleted.
    expect(workspace.legacyArchive?.payload).toEqual(corrupted);
  });
});
