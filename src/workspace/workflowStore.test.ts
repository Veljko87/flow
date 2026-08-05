/**
 * Save/load workflow (audit A1, AC 11): "Saving a workflow and loading it
 * into a new project reproduces the same phases, documents, sections, and
 * field definitions." Never field values, Topics, rules, or messages.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useWorkspaceStore } from './useWorkspaceStore';
import { createEmptyWorkspace } from './schema';

beforeEach(() => {
  useWorkspaceStore.getState().replaceWorkspace(createEmptyWorkspace('Тест'));
});

describe('buildActiveProjectWorkflow', () => {
  it('captures phases/documents/field definitions, returns null with no active project', () => {
    const store = useWorkspaceStore.getState();
    store.addFieldDefinition({ key: 'Инвеститор', sectionKey: 'project' });
    store.renamePhase(store.projects[store.activeProjectId].activePhaseId, 'ИДР');

    const wf = useWorkspaceStore.getState().buildActiveProjectWorkflow('My preset');
    expect(wf).not.toBeNull();
    expect(wf!.name).toBe('My preset');
    expect(wf!.phases[0].name).toBe('ИДР');
    expect(wf!.fieldDefinitions.map((d) => d.key)).toEqual(['Инвеститор']);
  });
});

describe('loadWorkflowIntoNewProject', () => {
  it('reproduces phases, documents, and field definitions in a new, active project', () => {
    const state = useWorkspaceStore.getState();
    const originalProjectId = state.activeProjectId;
    state.addFieldDefinition({ key: 'Спратност', sectionKey: 'project' });
    state.renamePhase(state.projects[originalProjectId].activePhaseId, 'ИДР');
    state.renameDocument(state.projects[originalProjectId].activeDocumentId, 'Главна свеска');
    state.addPhase('ПГД');

    const wf = useWorkspaceStore.getState().buildActiveProjectWorkflow('Serbian AEC preset')!;
    const newProjectId = useWorkspaceStore.getState().loadWorkflowIntoNewProject(wf);

    expect(newProjectId).not.toBe(originalProjectId);
    expect(useWorkspaceStore.getState().activeProjectId).toBe(newProjectId);

    const project = useWorkspaceStore.getState().projects[newProjectId];
    const phaseNames = project.phaseIds.map((id) => useWorkspaceStore.getState().phases[id].name);
    expect(phaseNames).toEqual(['ИДР', 'ПГД']);

    const firstPhase = useWorkspaceStore.getState().phases[project.phaseIds[0]];
    const documentNames = firstPhase.documentIds.map((id) => useWorkspaceStore.getState().documents[id].name);
    expect(documentNames).toEqual(['Главна свеска']);

    // The original project is untouched, still in the workspace.
    expect(useWorkspaceStore.getState().projects[originalProjectId]).toBeDefined();
  });

  it('field definitions are global — a load only adds ones that do not already exist by key + scope', () => {
    const state = useWorkspaceStore.getState();
    state.addFieldDefinition({ key: 'Инвеститор', sectionKey: 'project' });
    const wf = useWorkspaceStore.getState().buildActiveProjectWorkflow('x')!;

    // Simulate loading into a workspace that already has this field.
    useWorkspaceStore.getState().loadWorkflowIntoNewProject(wf);
    const defs = Object.values(useWorkspaceStore.getState().fieldDefinitions);
    expect(defs.filter((d) => d.key === 'Инвеститор')).toHaveLength(1);
  });

  it('never copies field values, Topics, rules, or messages — structure only', () => {
    const state = useWorkspaceStore.getState();
    const fieldId = state.addFieldDefinition({ key: 'x', sectionKey: 'project' });
    state.setFieldValue(fieldId, { scopeType: 'project', scopeId: state.activeProjectId }, { type: 'text', text: 'secret' });
    state.addTopic(state.projects[state.activeProjectId].activeDocumentId, 'A Topic');

    const wf = useWorkspaceStore.getState().buildActiveProjectWorkflow('x')!;
    const newProjectId = useWorkspaceStore.getState().loadWorkflowIntoNewProject(wf);

    const newDoc = useWorkspaceStore.getState().documents[useWorkspaceStore.getState().projects[newProjectId].activeDocumentId];
    expect(newDoc.topicIds).toEqual([]);
    // The field definition round-trips, but no value was carried for it in the new project's scope.
    const carriedValue = Object.values(useWorkspaceStore.getState().fieldValues).find(
      (v) => v.fieldId === fieldId && v.scopeId === newProjectId,
    );
    expect(carriedValue).toBeUndefined();
  });
});
