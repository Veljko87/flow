import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { uid } from '../nodes/types';
import type { WorkflowFile } from './workflowSchema';

export type SavedWorkflow = { id: string; name: string; savedAt: string; file: WorkflowFile };
export type SavedTemplate = { id: string; name: string; text: string };

type LibraryState = {
  workflows: SavedWorkflow[];
  templates: SavedTemplate[];
  /** Blank/whitespace-only names are rejected (no-op). */
  saveWorkflow: (name: string, file: WorkflowFile) => void;
  deleteWorkflow: (id: string) => void;
  /**
   * Renames the workflow with this id in place (same id, bumped `savedAt`)
   * — never creates a duplicate entry. Blank names are rejected. Renaming to
   * a name already used by a DIFFERENT workflow replaces that other entry,
   * matching saveWorkflow's one-workflow-per-name invariant.
   */
  renameWorkflow: (id: string, name: string) => void;
  saveTemplate: (name: string, text: string) => void;
  deleteTemplate: (id: string) => void;
};

export const useLibraryStore = create<LibraryState>()(
  persist(
    (set) => ({
      workflows: [],
      templates: [],
      saveWorkflow(name, file) {
        const trimmed = name.trim();
        if (trimmed === '') return;
        set((s) => ({
          workflows: [
            ...s.workflows.filter((w) => w.name !== trimmed),
            { id: uid(), name: trimmed, savedAt: new Date().toISOString(), file },
          ],
        }));
      },
      deleteWorkflow(id) {
        set((s) => ({ workflows: s.workflows.filter((w) => w.id !== id) }));
      },
      renameWorkflow(id, name) {
        const trimmed = name.trim();
        if (trimmed === '') return;
        set((s) => ({
          workflows: s.workflows
            .filter((w) => w.id === id || w.name !== trimmed)
            .map((w) => (w.id === id ? { ...w, name: trimmed, savedAt: new Date().toISOString() } : w)),
        }));
      },
      saveTemplate(name, text) {
        set((s) => ({
          templates: [...s.templates.filter((t) => t.name !== name), { id: uid(), name, text }],
        }));
      },
      deleteTemplate(id) {
        set((s) => ({ templates: s.templates.filter((t) => t.id !== id) }));
      },
    }),
    { name: 'fluxdoc-library' },
  ),
);
