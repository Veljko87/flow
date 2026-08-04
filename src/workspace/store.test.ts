// @vitest-environment jsdom
/**
 * Task A — workspace store: navigation, phase/document/topic CRUD, and the
 * guard rails that stop the user destroying their own workspace (spec §5).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyWorkspace, workspaceStateSchema } from './schema';
import {
  flattenDocuments,
  loadInitialWorkspace,
  serializeWorkspace,
  useWorkspaceStore,
  WORKSPACE_STORAGE_KEY,
} from './useWorkspaceStore';
import { PHASE_1_STORAGE_KEY } from './migrate';

const store = () => useWorkspaceStore.getState();
const project = () => store().projects[store().activeProjectId];

beforeEach(() => {
  window.localStorage.clear();
  // Merge-style set: keeps the action functions, swaps the state fields.
  useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('Test Project'));
});

/* ------------------------------------------------------------------ */
/* Project AI Instructions (§6)                                        */
/* ------------------------------------------------------------------ */

describe('project AI instructions', () => {
  it('saves text, stamps the time, and starts with no previous version', () => {
    expect(project().aiInstructionsPrevious).toBeUndefined();
    store().setProjectAiInstructions('Use metric units. Cite official gazette sources.');
    expect(project().aiInstructions).toBe('Use metric units. Cite official gazette sources.');
    expect(project().aiInstructionsUpdatedAt).toBeDefined();
  });

  it('stashes the prior value on every save (§6 "preserve previous value")', () => {
    store().setProjectAiInstructions('first');
    expect(project().aiInstructionsPrevious).toBe('');
    store().setProjectAiInstructions('second');
    expect(project().aiInstructionsPrevious).toBe('first');
    expect(project().aiInstructions).toBe('second');
  });

  it('enables and disables without touching the saved text', () => {
    store().setProjectAiInstructions('keep me');
    store().setProjectAiInstructionsEnabled(true);
    expect(project().aiInstructionsEnabled).toBe(true);
    expect(project().aiInstructions).toBe('keep me');

    store().setProjectAiInstructionsEnabled(false);
    expect(project().aiInstructionsEnabled).toBe(false);
    expect(project().aiInstructions).toBe('keep me');
  });

  it('restores the previous version, and the restore is itself reversible', () => {
    store().setProjectAiInstructions('first');
    store().setProjectAiInstructions('second');

    store().restorePreviousProjectAiInstructions();
    expect(project().aiInstructions).toBe('first');
    expect(project().aiInstructionsPrevious).toBe('second');

    store().restorePreviousProjectAiInstructions();
    expect(project().aiInstructions).toBe('second');
    expect(project().aiInstructionsPrevious).toBe('first');
  });

  it('does nothing when there is no previous version to restore', () => {
    const before = project();
    store().restorePreviousProjectAiInstructions();
    expect(project()).toBe(before);
  });
});

/* ------------------------------------------------------------------ */
/* Phases                                                              */
/* ------------------------------------------------------------------ */

describe('phases', () => {
  it('adds a phase that already contains one document, and activates it', () => {
    const id = store().addPhase('ПГД');
    expect(store().phases[id].name).toBe('ПГД');
    // A phase with no document would render an empty centre.
    expect(store().phases[id].documentIds).toHaveLength(1);
    expect(project().activePhaseId).toBe(id);
    expect(project().activeDocumentId).toBe(store().phases[id].documentIds[0]);
  });

  it('de-duplicates phase names instead of silently colliding', () => {
    store().addPhase('ИДР');
    const second = store().addPhase('ИДР');
    expect(store().phases[second].name).toBe('ИДР 2');
  });

  it('renames, ignoring blank input', () => {
    const id = store().addPhase('Draft');
    store().renamePhase(id, '   ');
    expect(store().phases[id].name).toBe('Draft');
    store().renamePhase(id, 'Final');
    expect(store().phases[id].name).toBe('Final');
  });

  it('duplicates a phase with copies of its documents, not shared references', () => {
    const phaseId = project().activePhaseId;
    const docId = store().phases[phaseId].documentIds[0];
    store().updateDocumentContent(docId, { text: 'original' });
    store().duplicatePhase(phaseId);

    const clone = Object.values(store().phases).find((p) => p.name.endsWith('copy'));
    expect(clone).toBeDefined();
    const cloneDocId = clone!.documentIds[0];
    expect(cloneDocId).not.toBe(docId);
    expect(store().documents[cloneDocId].editorContent).toEqual({ text: 'original' });

    // Editing the copy must not touch the original.
    store().updateDocumentContent(cloneDocId, { text: 'changed' });
    expect(store().documents[docId].editorContent).toEqual({ text: 'original' });
  });

  it('reorders phases and keeps `order` consistent with the id list', () => {
    const a = project().activePhaseId;
    const b = store().addPhase('B');
    const c = store().addPhase('C');
    store().reorderPhase(c, 0);
    expect(project().phaseIds).toEqual([c, a, b]);
    expect(store().phases[c].order).toBe(0);
    expect(store().phases[b].order).toBe(2);
  });

  it('refuses to delete the last phase', () => {
    const only = project().activePhaseId;
    store().deletePhase(only);
    expect(project().phaseIds).toEqual([only]);
  });

  it('deletes a phase, its documents, and its topics, then reactivates a survivor', () => {
    const first = project().activePhaseId;
    const doomed = store().addPhase('Doomed');
    const doomedDoc = store().phases[doomed].documentIds[0];
    store().addTopic(doomedDoc, 'Orphan topic');

    store().deletePhase(doomed);
    expect(store().phases[doomed]).toBeUndefined();
    expect(store().documents[doomedDoc]).toBeUndefined();
    expect(Object.values(store().topics)).toHaveLength(0);
    expect(project().activePhaseId).toBe(first);
    // Active pointers must still resolve, or the app opens broken.
    expect(store().documents[project().activeDocumentId]).toBeDefined();
  });
});

/* ------------------------------------------------------------------ */
/* Documents                                                           */
/* ------------------------------------------------------------------ */

describe('documents', () => {
  it('adds a document to a phase and activates it', () => {
    const phaseId = project().activePhaseId;
    const id = store().addDocument(phaseId, 'Архитектура');
    expect(store().documents[id].name).toBe('Архитектура');
    expect(store().phases[phaseId].documentIds).toContain(id);
    expect(project().activeDocumentId).toBe(id);
  });

  it('refuses to delete the last document in a phase', () => {
    const phaseId = project().activePhaseId;
    const only = store().phases[phaseId].documentIds[0];
    store().deleteDocument(only);
    expect(store().documents[only]).toBeDefined();
  });

  it('deletes a document and moves the active pointer to a survivor', () => {
    const phaseId = project().activePhaseId;
    const first = store().phases[phaseId].documentIds[0];
    const second = store().addDocument(phaseId, 'Second');
    expect(project().activeDocumentId).toBe(second);

    store().deleteDocument(second);
    expect(store().documents[second]).toBeUndefined();
    expect(project().activeDocumentId).toBe(first);
  });

  it('duplicates a document immediately after the original', () => {
    const phaseId = project().activePhaseId;
    const first = store().phases[phaseId].documentIds[0];
    store().addDocument(phaseId, 'Last');
    store().duplicateDocument(first);
    const ids = store().phases[phaseId].documentIds;
    expect(ids[1]).not.toBe(first);
    expect(store().documents[ids[1]].name).toBe(`${store().documents[first].name} copy`);
  });

  it('moves a document between phases but never strands the source phase empty', () => {
    const source = project().activePhaseId;
    const target = store().addPhase('Target');
    const onlyDoc = store().phases[source].documentIds[0];

    // Source has exactly one document — the move must be refused.
    store().moveDocumentToPhase(onlyDoc, target);
    expect(store().documents[onlyDoc].phaseId).toBe(source);

    // With a second document present it is allowed.
    const spare = store().addDocument(source, 'Spare');
    store().moveDocumentToPhase(spare, target);
    expect(store().documents[spare].phaseId).toBe(target);
    expect(store().phases[source].documentIds).not.toContain(spare);
    expect(store().phases[target].documentIds).toContain(spare);
  });

  it('switching documents clears the active topic', () => {
    const phaseId = project().activePhaseId;
    const first = store().phases[phaseId].documentIds[0];
    const topicId = store().addTopic(first, 'T');
    store().setActiveTopic(topicId);
    expect(store().activeTopicId).toBe(topicId);

    const second = store().addDocument(phaseId, 'Second');
    store().setActiveDocument(second);
    expect(store().activeTopicId).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Horizontal navigation                                               */
/* ------------------------------------------------------------------ */

describe('horizontal navigation', () => {
  it('flattens documents in phase order then document order', () => {
    const p1 = project().activePhaseId;
    store().addDocument(p1, 'A2');
    const p2 = store().addPhase('P2');
    store().addDocument(p2, 'B2');

    const names = flattenDocuments(store()).map((d) => d.name);
    expect(names).toEqual(['Document 1', 'A2', 'Document 1', 'B2']);
  });

  it('steps forward and backward across phase boundaries and clamps at the ends', () => {
    const p1 = project().activePhaseId;
    store().addDocument(p1, 'A2');
    store().addPhase('P2'); // its seeded doc becomes the 3rd

    const all = flattenDocuments(store());
    store().setActiveDocument(all[0].id);

    store().stepDocument(1);
    expect(project().activeDocumentId).toBe(all[1].id);
    store().stepDocument(1);
    expect(project().activeDocumentId).toBe(all[2].id);
    // Clamps rather than wrapping.
    store().stepDocument(1);
    expect(project().activeDocumentId).toBe(all[2].id);

    store().stepDocument(-1);
    expect(project().activeDocumentId).toBe(all[1].id);
  });

  it('selecting a phase jumps to its first document', () => {
    const p2 = store().addPhase('P2');
    const p1 = project().phaseIds[0];
    store().setActivePhase(p1);
    expect(project().activeDocumentId).toBe(store().phases[p1].documentIds[0]);
    store().setActivePhase(p2);
    expect(project().activeDocumentId).toBe(store().phases[p2].documentIds[0]);
  });
});

/* ------------------------------------------------------------------ */
/* Topics                                                              */
/* ------------------------------------------------------------------ */

describe('topics', () => {
  it('assigns a new topic to the document it was created on', () => {
    const docId = project().activeDocumentId;
    const topicId = store().addTopic(docId, 'Материјали');
    expect(store().topics[topicId].documentIds).toEqual([docId]);
    expect(store().documents[docId].topicIds).toContain(topicId);
    expect(store().topics[topicId].shared).toBe(false);
  });

  it('sets and clears topic instructions, which ground Topic Chat', () => {
    const docId = project().activeDocumentId;
    const topicId = store().addTopic(docId, 'Опис локације');
    store().setTopicInstructions(topicId, 'Пиши формално, на српском.');
    expect(store().topics[topicId].instructions).toBe('Пиши формално, на српском.');

    // Unlike rename, clearing instructions back to empty is a valid state.
    store().setTopicInstructions(topicId, '');
    expect(store().topics[topicId].instructions).toBe('');
  });

  it('reordering topics does not disturb document order', () => {
    const phaseId = project().activePhaseId;
    const docId = project().activeDocumentId;
    store().addDocument(phaseId, 'Other');
    const documentOrderBefore = [...store().phases[phaseId].documentIds];

    const t1 = store().addTopic(docId, 'One');
    const t2 = store().addTopic(docId, 'Two');
    store().reorderTopic(t2, 0);

    expect(store().documents[docId].topicIds).toEqual([t2, t1]);
    expect(store().phases[phaseId].documentIds).toEqual(documentOrderBefore);
  });

  it('duplicating a topic starts a fresh conversation', () => {
    const docId = project().activeDocumentId;
    const t1 = store().addTopic(docId, 'Source');
    useWorkspaceStore.setState((s) => ({
      topics: { ...s.topics, [t1]: { ...s.topics[t1], messageIds: ['m1', 'm2'], instructions: 'keep me' } },
    }));
    store().duplicateTopic(t1);

    const clone = Object.values(store().topics).find((t) => t.name === 'Source copy');
    expect(clone).toBeDefined();
    expect(clone!.instructions).toBe('keep me');
    expect(clone!.messageIds).toEqual([]);
  });

  it('deleting a topic detaches it from its document and clears selection', () => {
    const docId = project().activeDocumentId;
    const topicId = store().addTopic(docId, 'Doomed');
    store().setActiveTopic(topicId);
    store().deleteTopic(topicId);

    expect(store().topics[topicId]).toBeUndefined();
    expect(store().documents[docId].topicIds).not.toContain(topicId);
    expect(store().activeTopicId).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Load + persistence                                                  */
/* ------------------------------------------------------------------ */

describe('load order and persistence', () => {
  it('serializes to a blob that passes schema validation and carries no actions', () => {
    store().addPhase('X');
    const blob = serializeWorkspace(useWorkspaceStore.getState());
    expect(workspaceStateSchema.safeParse(blob).success).toBe(true);
    expect((blob as Record<string, unknown>).addPhase).toBeUndefined();
  });

  it('prefers existing Phase 2A state over the Phase 1 canvas key', () => {
    const saved = createEmptyWorkspace('Saved Workspace');
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(saved));
    window.localStorage.setItem(
      PHASE_1_STORAGE_KEY,
      JSON.stringify({ state: { nodes: [{ id: 'd', type: 'data', data: { namespace: 'M', rows: [] } }], edges: [] } }),
    );
    const loaded = loadInitialWorkspace();
    expect(loaded.projects[loaded.activeProjectId].name).toBe('Saved Workspace');
    expect(loaded.legacyArchive).toBeNull();
  });

  it('migrates the Phase 1 canvas when no Phase 2A state exists', () => {
    window.localStorage.setItem(
      PHASE_1_STORAGE_KEY,
      JSON.stringify({
        state: {
          nodes: [{ id: 'd', type: 'data', data: { namespace: 'МЕТА', rows: [{ id: 'r', key: 'Град', value: 'Београд' }] } }],
          edges: [],
        },
      }),
    );
    const loaded = loadInitialWorkspace();
    const definitions = Object.values(loaded.fieldDefinitions);
    expect(definitions).toHaveLength(1);
    expect(definitions[0].key).toBe('Град');

    // AC 1: no value may exist without a source.
    const values = Object.values(loaded.fieldValues);
    expect(values).toHaveLength(1);
    expect(values[0].sourceHistory[0].kind).toBe('manual');
    expect(values[0].status).toBe('draft');
    expect(values[0].approval.state).toBe('unapproved');
  });

  it('starts a clean workspace when nothing is stored', () => {
    const loaded = loadInitialWorkspace();
    expect(workspaceStateSchema.safeParse(loaded).success).toBe(true);
    expect(Object.keys(loaded.documents)).toHaveLength(1);
  });

  it('recovers rather than throwing when saved state is corrupt', () => {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, '{"schemaVersion":1,"projects":"broken"}');
    const loaded = loadInitialWorkspace();
    expect(workspaceStateSchema.safeParse(loaded).success).toBe(true);
    expect(loaded.legacyArchive).not.toBeNull();
  });

  it('survives unparseable JSON in storage', () => {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, 'not json at all');
    const loaded = loadInitialWorkspace();
    expect(workspaceStateSchema.safeParse(loaded).success).toBe(true);
  });
});
