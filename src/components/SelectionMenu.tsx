import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Copy,
  Frame,
  Trash2,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useFlowStore } from '../store/useFlowStore';
import type { AlignMode } from '../store/useFlowStore';

const ALIGNMENTS: { mode: AlignMode; title: string; icon: typeof AlignStartVertical }[] = [
  { mode: 'left', title: 'Align left', icon: AlignStartVertical },
  { mode: 'centerH', title: 'Align horizontal centers', icon: AlignCenterVertical },
  { mode: 'right', title: 'Align right', icon: AlignEndVertical },
  { mode: 'top', title: 'Align top', icon: AlignStartHorizontal },
  { mode: 'middleV', title: 'Align vertical middles', icon: AlignCenterHorizontal },
  { mode: 'bottom', title: 'Align bottom', icon: AlignEndHorizontal },
];

/** Floating contextual menu shown while 2+ nodes are selected. */
export function SelectionMenu() {
  const selectedCount = useFlowStore(
    useShallow((s) => s.nodes.filter((n) => n.selected === true).length),
  );
  const alignSelection = useFlowStore((s) => s.alignSelection);
  const duplicateSelection = useFlowStore((s) => s.duplicateSelection);
  const groupSelection = useFlowStore((s) => s.groupSelection);
  const onNodesChange = useFlowStore((s) => s.onNodesChange);

  if (selectedCount < 2) return null;

  const deleteSelection = () => {
    const ids = useFlowStore
      .getState()
      .nodes.filter((n) => n.selected === true)
      .map((n) => n.id);
    const edgeIds = useFlowStore
      .getState()
      .edges.filter((e) => ids.includes(e.source) || ids.includes(e.target))
      .map((e) => e.id);
    useFlowStore.getState().onEdgesChange(edgeIds.map((id) => ({ type: 'remove' as const, id })));
    onNodesChange(ids.map((id) => ({ type: 'remove' as const, id })));
  };

  return (
    <div
      className="glass absolute top-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-2xl p-1"
      data-testid="selection-menu"
    >
      <span className="px-2 font-mono text-[9px] text-ink-3">{selectedCount} selected</span>
      {ALIGNMENTS.map(({ mode, title, icon: Icon }) => (
        <button key={mode} className="icon-btn !p-1.5" title={title} onClick={() => alignSelection(mode)}>
          <Icon size={13} strokeWidth={1.9} />
        </button>
      ))}
      <span className="mx-0.5 h-4 w-px bg-(--border)" />
      <button className="icon-btn !p-1.5" title="Duplicate selection" onClick={duplicateSelection}>
        <Copy size={13} strokeWidth={1.9} />
      </button>
      <button
        className="icon-btn !p-1.5"
        title="Group selection (frame around it)"
        onClick={() => {
          const name = window.prompt('Group name:', 'Група')?.trim();
          if (name) groupSelection(name);
        }}
      >
        <Frame size={13} strokeWidth={1.9} />
      </button>
      <button
        className="icon-btn !p-1.5 hover:!text-danger"
        title="Delete selection"
        onClick={deleteSelection}
      >
        <Trash2 size={13} strokeWidth={1.9} />
      </button>
    </div>
  );
}
