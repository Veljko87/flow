import { Frame, Ungroup } from 'lucide-react';
import { useFlowStore } from '../store/useFlowStore';

export type ContextMenuState =
  | { kind: 'selection'; x: number; y: number }
  | { kind: 'member'; x: number; y: number; nodeId: string; groupId: string }
  | null;

/** Right-click menu: group a multi-selection (name dialog), or remove one member from its group. */
export function ContextMenu({ state, onClose }: { state: ContextMenuState; onClose: () => void }) {
  const groupSelection = useFlowStore((s) => s.groupSelection);
  const removeFromGroup = useFlowStore((s) => s.removeFromGroup);

  if (!state) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        className="glass fixed z-50 flex flex-col gap-0.5 rounded-xl p-1"
        style={{ left: state.x, top: state.y }}
        data-testid="context-menu"
      >
        {state.kind === 'selection' && (
          <button
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] text-ink transition-colors hover:bg-(--surface-hover)"
            onClick={() => {
              const name = window.prompt('Group name:', 'Група')?.trim();
              onClose();
              if (name) groupSelection(name);
            }}
          >
            <Frame size={12} className="text-ink-3" /> Group selection
          </button>
        )}
        {state.kind === 'member' && (
          <button
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] text-ink transition-colors hover:bg-(--surface-hover)"
            onClick={() => {
              removeFromGroup(state.nodeId, state.groupId);
              onClose();
            }}
          >
            <Ungroup size={12} className="text-ink-3" /> Remove from group
          </button>
        )}
      </div>
    </>
  );
}
