import {
  createDocument,
  createEmptyWorkspace,
  createPhase,
  DEFAULT_DOCUMENT_SETTINGS,
  newId,
  WORKSPACE_SCHEMA_VERSION,
  workspaceStateSchema,
} from './schema';
import { LOCAL_USER_ID } from './data/types';
import { FALLBACK_SECTION_KEY } from './data/sections';
import type {
  FieldDefinition,
  FlowDocument,
  LegacyArchive,
  Phase,
  ScopedFieldValue,
  WorkspaceState,
} from './schema';

/**
 * Phase 1 (node canvas) → Phase 2A (document workspace) migration.
 *
 * Governing rule, from spec §24: **never silently discard existing saved work.**
 * Anything this migration cannot faithfully express in the new model is kept
 * verbatim in `legacyArchive` and surfaced to the user once.
 *
 * The mapping is deliberately conservative. A clever-but-wrong reinterpretation
 * of a user's graph is worse than an honest archive: converted entities are
 * only those with an unambiguous document-first meaning.
 *
 *   data node rows        → FieldDefinition + ScopedFieldValue  (namespace kept)
 *   document node         → FlowDocument         (settings + raw template kept)
 *   group node            → Phase                (membership via Batch E memberIds)
 *   everything else       → legacyArchive        (verbatim)
 */

export const PHASE_1_STORAGE_KEY = 'fluxdoc-canvas';

/** Minimal structural view of a persisted Phase 1 node. */
type LegacyNode = {
  id: string;
  type?: string;
  position?: { x: number; y: number };
  data?: Record<string, unknown>;
};

type LegacyGraph = { nodes: LegacyNode[]; edges: unknown[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Pull `{ nodes, edges }` out of a persisted zustand blob. Accepts both the
 * wrapped `{ state: {...}, version }` form and a bare graph.
 */
export function readLegacyGraph(raw: unknown): LegacyGraph | null {
  if (!isRecord(raw)) return null;
  const container = isRecord(raw.state) ? raw.state : raw;
  const nodes = Array.isArray(container.nodes) ? container.nodes : null;
  if (!nodes) return null;
  const edges = Array.isArray(container.edges) ? container.edges : [];
  const typed: LegacyNode[] = nodes.filter(isRecord).map((n) => ({
    id: asString(n.id),
    type: typeof n.type === 'string' ? n.type : undefined,
    position: isRecord(n.position)
      ? { x: asNumber(n.position.x, 0), y: asNumber(n.position.y, 0) }
      : undefined,
    data: isRecord(n.data) ? n.data : undefined,
  }));
  return { nodes: typed, edges };
}

/** Margins survived two Phase 1 shapes: per-side `margins`, or older flat `marginMm`. */
function readMargins(data: Record<string, unknown>): FlowDocument['settings']['margins'] {
  if (isRecord(data.margins)) {
    const m = data.margins;
    return {
      top: asNumber(m.top, DEFAULT_DOCUMENT_SETTINGS.margins.top),
      right: asNumber(m.right, DEFAULT_DOCUMENT_SETTINGS.margins.right),
      bottom: asNumber(m.bottom, DEFAULT_DOCUMENT_SETTINGS.margins.bottom),
      left: asNumber(m.left, DEFAULT_DOCUMENT_SETTINGS.margins.left),
    };
  }
  if (typeof data.marginMm === 'number') {
    const all = data.marginMm;
    return { top: all, right: all, bottom: all, left: all };
  }
  return { ...DEFAULT_DOCUMENT_SETTINGS.margins };
}

export type MigrationResult = {
  workspace: WorkspaceState;
  /** True when a Phase 1 graph was found and converted. */
  migrated: boolean;
  /** Counts for the user-facing notice. */
  stats: { documents: number; fields: number; phases: number; archivedNodes: number };
};

/**
 * Convert a persisted Phase 1 graph into a Phase 2A workspace.
 * Returns a fresh empty workspace when there is nothing to migrate.
 */
export function migrateFromPhase1(raw: unknown, projectName = 'FluxDoc Project'): MigrationResult {
  const empty = (): MigrationResult => ({
    workspace: createEmptyWorkspace(projectName),
    migrated: false,
    stats: { documents: 0, fields: 0, phases: 0, archivedNodes: 0 },
  });

  const graph = readLegacyGraph(raw);
  if (!graph || graph.nodes.length === 0) return empty();

  const workspace = createEmptyWorkspace(projectName);
  const projectId = workspace.activeProjectId;
  const project = workspace.projects[projectId];

  const documentNodes = graph.nodes.filter((n) => n.type === 'document');
  const dataNodes = graph.nodes.filter((n) => n.type === 'data');
  const groupNodes = graph.nodes.filter((n) => n.type === 'group');

  // Nothing convertible → keep the seeded workspace but still archive the graph.
  const hasConvertible = documentNodes.length > 0 || dataNodes.length > 0;

  /* ---------------- Phases (from Batch E group frames) ---------------- */

  const phases: Phase[] = [];
  /** documentNodeId → phaseId, derived from group membership. */
  const docNodeToPhase = new Map<string, string>();

  groupNodes.forEach((group, index) => {
    const label = asString(group.data?.label).trim() || `Phase ${index + 1}`;
    const phase = createPhase(projectId, label, index);
    phases.push(phase);
    const memberIds = Array.isArray(group.data?.memberIds) ? group.data.memberIds : [];
    for (const memberId of memberIds) {
      if (typeof memberId === 'string') docNodeToPhase.set(memberId, phase.id);
    }
  });

  // Always keep one fallback phase for documents that belonged to no group.
  const fallbackPhase =
    phases.length > 0 ? createPhase(projectId, 'Ungrouped', phases.length) : createPhase(projectId, 'Phase 1', 0);

  /* ---------------- Documents ---------------- */

  const documents: FlowDocument[] = [];
  documentNodes.forEach((node, index) => {
    const data = node.data ?? {};
    const doc = createDocument(fallbackPhase.id, asString(data.name).trim() || `Document ${index + 1}`, index);
    doc.legacyTemplate = asString(data.template);
    doc.filenamePattern = asString(data.filename) || undefined;
    doc.settings = {
      ...DEFAULT_DOCUMENT_SETTINGS,
      orientation: data.orientation === 'landscape' ? 'landscape' : 'portrait',
      margins: readMargins(data),
      fontFamily: asString(data.fontFamily) || DEFAULT_DOCUMENT_SETTINGS.fontFamily,
      fontSize: asNumber(data.fontSize, DEFAULT_DOCUMENT_SETTINGS.fontSize),
      pageNumbering: asBoolean(data.pageNumbering, false),
    };
    const targetPhaseId = docNodeToPhase.get(node.id) ?? fallbackPhase.id;
    doc.phaseId = targetPhaseId;
    documents.push(doc);
  });

  // Only keep phases that ended up holding something.
  const usedPhaseIds = new Set(documents.map((d) => d.phaseId));
  const keptPhases = phases.filter((p) => usedPhaseIds.has(p.id));
  if (usedPhaseIds.has(fallbackPhase.id) || keptPhases.length === 0) keptPhases.push(fallbackPhase);

  // Guarantee at least one document exists (spec: app must open into a usable workspace).
  if (documents.length === 0) {
    const seeded = createDocument(keptPhases[0].id, 'Document 1', 0);
    documents.push(seeded);
  }

  for (const phase of keptPhases) {
    phase.documentIds = documents.filter((d) => d.phaseId === phase.id).map((d) => d.id);
    phase.order = keptPhases.indexOf(phase);
  }

  /* ---------------- Nominal Data ---------------- */

  /**
   * Emits the v2 split directly rather than v1 rows + a follow-up migration:
   * a canvas being converted today has no reason to be born obsolete.
   *
   * Every value gets a `manual` source and `draft` status — the same honest
   * backfill `migrations.ts` applies. A canvas row is data someone typed; it is
   * not evidence that anyone verified or approved it.
   */
  const definitions: FieldDefinition[] = [];
  const values: ScopedFieldValue[] = [];
  const migratedAt = new Date().toISOString();

  for (const node of dataNodes) {
    const namespace = asString(node.data?.namespace).trim();
    const rows = Array.isArray(node.data?.rows) ? node.data.rows : [];
    for (const row of rows) {
      if (!isRecord(row)) continue;
      const key = asString(row.key).trim();
      if (key === '') continue;

      const definition: FieldDefinition = {
        id: `field-${newId()}`,
        packId: '',
        key,
        sectionKey: FALLBACK_SECTION_KEY,
        order: definitions.length,
        valueType: 'text',
        scopeType: 'project',
        required: false,
        namespace: namespace || undefined,
        ruleIds: [],
      };
      definitions.push(definition);

      values.push({
        id: `val-${definition.id}`,
        fieldId: definition.id,
        scopeType: 'project',
        scopeId: projectId,
        value: { type: 'text', text: asString(row.value) },
        status: 'draft',
        approval: { state: 'unapproved' },
        sourceHistory: [
          { kind: 'manual', enteredByUserId: LOCAL_USER_ID, enteredAt: migratedAt },
        ],
        createdAt: migratedAt,
        updatedAt: migratedAt,
      });
    }
  }

  /* ---------------- Legacy archive ---------------- */

  const convertedNodeIds = new Set<string>([
    ...documentNodes.map((n) => n.id),
    ...dataNodes.map((n) => n.id),
    ...groupNodes.map((n) => n.id),
  ]);
  const archivedNodes = graph.nodes.filter((n) => !convertedNodeIds.has(n.id));

  const archive: LegacyArchive | null =
    archivedNodes.length > 0 || graph.edges.length > 0
      ? {
          sourceKey: PHASE_1_STORAGE_KEY,
          archivedAt: new Date().toISOString(),
          // Archive the ENTIRE original graph, not just the leftovers, so the
          // Phase 1 canvas could be reconstructed exactly if ever needed.
          payload: { nodes: graph.nodes, edges: graph.edges },
          summary:
            `Kept ${archivedNodes.length} node(s) and ${graph.edges.length} connection(s) from the ` +
            `previous node canvas that have no document-first equivalent ` +
            `(formulas, charts, API/file/weblink sources, LLM nodes, and wiring). ` +
            `Nothing was deleted — the original graph is stored in full.`,
          acknowledged: false,
        }
      : null;

  /* ---------------- Assemble ---------------- */

  project.phaseIds = keptPhases.map((p) => p.id);
  project.activePhaseId = keptPhases[0].id;
  project.activeDocumentId = keptPhases[0].documentIds[0] ?? documents[0].id;

  const next: WorkspaceState = {
    ...workspace,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    projects: { [projectId]: project },
    phases: Object.fromEntries(keptPhases.map((p) => [p.id, p])),
    documents: Object.fromEntries(documents.map((d) => [d.id, d])),
    fieldDefinitions: Object.fromEntries(definitions.map((f) => [f.id, f])),
    fieldValues: Object.fromEntries(values.map((v) => [v.id, v])),
    legacyArchive: archive,
  };

  return {
    workspace: next,
    migrated: hasConvertible || archive !== null,
    stats: {
      documents: documents.length,
      fields: definitions.length,
      phases: keptPhases.length,
      archivedNodes: archivedNodes.length,
    },
  };
}

/**
 * Validate a rehydrated workspace. On failure we do NOT throw at boot —
 * a corrupted blob is preserved as a legacy archive and a clean workspace is
 * started, so the user never faces a dead application (spec §Task F.7).
 */
export function parseWorkspace(raw: unknown): { workspace: WorkspaceState; recovered: boolean } {
  const parsed = workspaceStateSchema.safeParse(raw);
  if (parsed.success) return { workspace: parsed.data, recovered: false };

  const workspace = createEmptyWorkspace();
  workspace.legacyArchive = {
    sourceKey: 'fluxdoc-workspace',
    archivedAt: new Date().toISOString(),
    payload: raw,
    summary:
      'Saved workspace data could not be read and has been preserved unchanged. ' +
      'A new empty workspace was started so the application remains usable.',
    acknowledged: false,
  };
  return { workspace, recovered: true };
}
