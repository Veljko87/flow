import { create } from 'zustand';

/** Which Document node (if any) has its full-page editor open — one at a time. */
type EditorState = {
  openDocumentId: string | null;
  open: (id: string) => void;
  close: () => void;
};

export const useEditorStore = create<EditorState>()((set) => ({
  openDocumentId: null,
  open(id) {
    set({ openDocumentId: id });
  },
  close() {
    set({ openDocumentId: null });
  },
}));
