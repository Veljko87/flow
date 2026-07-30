import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Active canvas tool: 'select' drags to box-select, 'hand' drags to pan. */
export type CanvasTool = 'select' | 'hand';

/** Edge rendering style, applied via ReactFlow's `defaultEdgeOptions`. */
export type EdgeStyle = 'bezier' | 'straight' | 'smoothstep';

type ToolState = {
  /** Ephemeral — not persisted, resets to 'select' on reload. */
  tool: CanvasTool;
  setTool: (tool: CanvasTool) => void;
  /** Persisted across reloads (Batch B acceptance). */
  edgeStyle: EdgeStyle;
  setEdgeStyle: (style: EdgeStyle) => void;
};

export const useToolStore = create<ToolState>()(
  persist(
    (set) => ({
      tool: 'select',
      setTool(tool) {
        set({ tool });
      },
      edgeStyle: 'bezier',
      setEdgeStyle(edgeStyle) {
        set({ edgeStyle });
      },
    }),
    {
      name: 'fluxdoc-tools',
      partialize: (s) => ({ edgeStyle: s.edgeStyle }),
    },
  ),
);
