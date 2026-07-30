import { useReactFlow, useViewport } from '@xyflow/react';
import { Hand, MousePointer2, Redo2, StickyNote, Undo2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useFlowStore } from '../store/useFlowStore';
import { useToolStore } from '../store/useToolStore';
import type { CanvasTool } from '../store/useToolStore';

const ZOOM_PRESETS = [25, 50, 75, 100, 125, 150, 200, 300];

/** Centered floating dock: canvas tools, undo/redo, zoom — Batch B. */
export function ToolDock() {
  const tool = useToolStore((s) => s.tool);
  const setTool = useToolStore((s) => s.setTool);
  const { past, future, undo, redo } = useFlowStore(
    useShallow((s) => ({ past: s.past, future: s.future, undo: s.undo, redo: s.redo })),
  );
  const addNode = useFlowStore((s) => s.addNode);
  const { zoomTo, screenToFlowPosition } = useReactFlow();
  const { zoom } = useViewport();

  const zoomPct = Math.round(zoom * 100);
  const presetMatch = ZOOM_PRESETS.includes(zoomPct);

  const spawnNote = () => {
    const position = screenToFlowPosition({
      x: window.innerWidth / 2 + (Math.random() * 80 - 40),
      y: window.innerHeight / 2 + (Math.random() * 80 - 40),
    });
    addNode('note', position);
  };

  const tools: { id: CanvasTool; title: string; icon: typeof MousePointer2 }[] = [
    { id: 'select', title: 'Select tool — drag to box-select (V)', icon: MousePointer2 },
    { id: 'hand', title: 'Hand tool — drag to pan (H)', icon: Hand },
  ];

  return (
    <div
      className="glass absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-2xl p-1.5"
      data-testid="tool-dock"
    >
      {tools.map(({ id, title, icon: Icon }) => (
        <button
          key={id}
          className={`icon-btn ${tool === id ? 'bg-(--surface-hover) text-accent' : ''}`}
          title={title}
          aria-pressed={tool === id}
          onClick={() => setTool(id)}
        >
          <Icon size={15} strokeWidth={1.9} />
        </button>
      ))}
      <button className="icon-btn" title="Add a sticky note" onClick={spawnNote}>
        <StickyNote size={15} strokeWidth={1.9} />
      </button>
      <span className="mx-0.5 h-4 w-px bg-(--border)" />
      <button
        className="icon-btn disabled:pointer-events-none disabled:opacity-30"
        title="Undo (Ctrl+Z)"
        disabled={past.length === 0}
        onClick={undo}
      >
        <Undo2 size={15} strokeWidth={1.9} />
      </button>
      <button
        className="icon-btn disabled:pointer-events-none disabled:opacity-30"
        title="Redo (Ctrl+Shift+Z)"
        disabled={future.length === 0}
        onClick={redo}
      >
        <Redo2 size={15} strokeWidth={1.9} />
      </button>
      <span className="mx-0.5 h-4 w-px bg-(--border)" />
      <select
        className="cursor-pointer rounded-lg bg-transparent px-1.5 py-1 font-mono text-[10px] text-ink-2 outline-none hover:bg-(--surface-hover)"
        title="Zoom level"
        data-testid="zoom-select"
        value={presetMatch ? String(zoomPct) : 'current'}
        onChange={(e) => zoomTo(Number(e.target.value) / 100, { duration: 200 })}
      >
        {!presetMatch && (
          <option value="current" disabled>
            {zoomPct}%
          </option>
        )}
        {ZOOM_PRESETS.map((pct) => (
          <option key={pct} value={pct}>
            {pct}%
          </option>
        ))}
      </select>
    </div>
  );
}
