import { useEffect, useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import type { Edge, NodeTypes } from '@xyflow/react';
import { Workflow } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useFlowStore } from './store/useFlowStore';
import { DataNode } from './nodes/DataNode/DataNode';
import { InputNode } from './nodes/InputNode/InputNode';
import { FormulaNode } from './nodes/FormulaNode/FormulaNode';
import { DateNode } from './nodes/DateNode/DateNode';
import { CombinerNode } from './nodes/CombinerNode/CombinerNode';
import { DocumentNode } from './nodes/DocumentNode/DocumentNode';
import { TemplateNode } from './nodes/TemplateNode/TemplateNode';
import { ImageLibraryNode } from './nodes/ImageLibraryNode/ImageLibraryNode';
import { TableNode } from './nodes/TableNode/TableNode';
import { ChartNode } from './nodes/ChartNode/ChartNode';
import { ApiNode } from './nodes/ApiNode/ApiNode';
import { FileNode } from './nodes/FileNode/FileNode';
import { WeblinkNode } from './nodes/WeblinkNode/WeblinkNode';
import { ContextCombinerNode } from './nodes/ContextCombinerNode/ContextCombinerNode';
import { InstructionNode } from './nodes/InstructionNode/InstructionNode';
import { TranslatorNode } from './nodes/TranslatorNode/TranslatorNode';
import { GroupNode } from './nodes/GroupNode/GroupNode';
import { NoteNode } from './nodes/NoteNode/NoteNode';
import { Palette } from './components/Palette';
import { WorkspaceMenu } from './components/WorkspaceMenu';
import { LibraryPanel } from './components/LibraryPanel';
import { CommandPalette } from './components/CommandPalette';
import { SelectionMenu } from './components/SelectionMenu';
import { ArchitectPanel } from './components/ArchitectPanel';
import { Toasts } from './components/Toasts';
import { ToolDock } from './components/ToolDock';
import { useToolStore } from './store/useToolStore';
import type { EdgeStyle } from './store/useToolStore';
import { FullPageEditor } from './nodes/DocumentNode/FullPageEditor';
import { ContextMenu } from './components/ContextMenu';
import type { ContextMenuState } from './components/ContextMenu';

const nodeTypes = {
  data: DataNode,
  input: InputNode,
  formula: FormulaNode,
  date: DateNode,
  combiner: CombinerNode,
  document: DocumentNode,
  template: TemplateNode,
  imageLibrary: ImageLibraryNode,
  table: TableNode,
  chart: ChartNode,
  api: ApiNode,
  file: FileNode,
  weblink: WeblinkNode,
  contextCombiner: ContextCombinerNode,
  instruction: InstructionNode,
  translator: TranslatorNode,
  group: GroupNode,
  note: NoteNode,
} satisfies NodeTypes;

/** ReactFlow edge `type` string + matching in-progress connection-line type. */
const EDGE_STYLE_TYPE: Record<EdgeStyle, string> = {
  bezier: 'default',
  straight: 'straight',
  smoothstep: 'smoothstep',
};
const CONNECTION_LINE_TYPE: Record<EdgeStyle, ConnectionLineType> = {
  bezier: ConnectionLineType.Bezier,
  straight: ConnectionLineType.Straight,
  smoothstep: ConnectionLineType.SmoothStep,
};

function Canvas() {
  const { nodes, edges, pulsingEdges, onNodesChange, onEdgesChange, onConnect } = useFlowStore(
    useShallow((s) => ({
      nodes: s.nodes,
      edges: s.edges,
      pulsingEdges: s.pulsingEdges,
      onNodesChange: s.onNodesChange,
      onEdgesChange: s.onEdgesChange,
      onConnect: s.onConnect,
    })),
  );
  const tool = useToolStore((s) => s.tool);
  const edgeStyle = useToolStore((s) => s.edgeStyle);
  const [menu, setMenu] = useState<ContextMenuState>(null);

  const displayEdges = useMemo<Edge[]>(
    () => edges.map((e) => (pulsingEdges[e.id] ? { ...e, className: 'edge-pulse' } : e)),
    [edges, pulsingEdges],
  );

  return (
    <>
      <ReactFlow
        className={tool === 'hand' ? 'tool-hand' : 'tool-select'}
        nodes={nodes}
        edges={displayEdges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        minZoom={0.1}
        deleteKeyCode={['Backspace', 'Delete']}
        panOnDrag={tool === 'hand' ? [0, 1] : [1]}
        selectionOnDrag={tool === 'select'}
        defaultEdgeOptions={{ type: EDGE_STYLE_TYPE[edgeStyle] }}
        connectionLineType={CONNECTION_LINE_TYPE[edgeStyle]}
        onSelectionContextMenu={(e, selected) => {
          e.preventDefault();
          const groupable = selected.filter((n) => n.type !== 'group');
          setMenu(groupable.length >= 2 ? { kind: 'selection', x: e.clientX, y: e.clientY } : null);
        }}
        onNodeContextMenu={(e, node) => {
          e.preventDefault();
          if (node.type === 'group') {
            setMenu(null);
            return;
          }
          const group = nodes.find((n) => n.type === 'group' && n.data.memberIds.includes(node.id));
          setMenu(
            group ? { kind: 'member', x: e.clientX, y: e.clientY, nodeId: node.id, groupId: group.id } : null,
          );
        }}
        onPaneContextMenu={(e) => {
          e.preventDefault();
          setMenu(null);
        }}
        onMoveStart={() => setMenu(null)}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="var(--canvas-grid)" />
        <MiniMap pannable zoomable position="bottom-right" />
        <Controls position="bottom-left" showInteractive={false} />
      </ReactFlow>
      <ContextMenu state={menu} onClose={() => setMenu(null)} />
    </>
  );
}

/** True while focus is inside a text field/editor — Ctrl+Z there must edit text, not the canvas. */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/** Global Ctrl/Cmd+Z (undo) and Ctrl/Cmd+Shift+Z or Ctrl+Y (redo) — canvas actions only. */
function useUndoRedoShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || isEditableTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && e.shiftKey) {
        e.preventDefault();
        useFlowStore.getState().redo();
      } else if (key === 'z') {
        e.preventDefault();
        useFlowStore.getState().undo();
      } else if (key === 'y') {
        e.preventDefault();
        useFlowStore.getState().redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

/** V = select tool, H = hand/pan tool — canvas-only, same text-field guard as undo/redo. */
function useCanvasToolShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isEditableTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === 'v') useToolStore.getState().setTool('select');
      else if (key === 'h') useToolStore.getState().setTool('hand');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

export default function App() {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [architectOpen, setArchitectOpen] = useState(false);
  useUndoRedoShortcuts();
  useCanvasToolShortcuts();
  return (
    <ReactFlowProvider>
      <div className="relative h-screen w-screen bg-surface font-sans text-ink">
        <Canvas />
        <div className="glass absolute top-4 left-4 z-10 flex items-center gap-2 rounded-xl px-3.5 py-2">
          <Workflow size={13} className="text-accent" />
          <span className="text-[12px] font-semibold tracking-tight">FluxDoc</span>
          <span className="mt-px font-mono text-[9px] text-ink-3">v1</span>
        </div>
        <WorkspaceMenu
          onToggleLibrary={() => setLibraryOpen((open) => !open)}
          onToggleArchitect={() => setArchitectOpen((open) => !open)}
        />
        {libraryOpen && <LibraryPanel onClose={() => setLibraryOpen(false)} />}
        {architectOpen && <ArchitectPanel onClose={() => setArchitectOpen(false)} />}
        <SelectionMenu />
        <CommandPalette onOpenArchitect={() => setArchitectOpen(true)} />
        <Palette />
        <ToolDock />
        <FullPageEditor />
        <Toasts />
      </div>
    </ReactFlowProvider>
  );
}
