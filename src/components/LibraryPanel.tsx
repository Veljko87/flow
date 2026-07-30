import { LayoutTemplate, Pencil, Trash2, Upload, X } from 'lucide-react';
import { useReactFlow } from '@xyflow/react';
import { useLibraryStore } from '../store/useLibraryStore';
import { useFlowStore } from '../store/useFlowStore';
import { loadWorkflowFile } from '../store/fluxdocIO';
import { toast } from '../store/useToastStore';

export function LibraryPanel({ onClose }: { onClose: () => void }) {
  const workflows = useLibraryStore((s) => s.workflows);
  const templates = useLibraryStore((s) => s.templates);
  const deleteWorkflow = useLibraryStore((s) => s.deleteWorkflow);
  const renameWorkflow = useLibraryStore((s) => s.renameWorkflow);
  const deleteTemplate = useLibraryStore((s) => s.deleteTemplate);
  const addNode = useFlowStore((s) => s.addNode);
  const updateNodeData = useFlowStore((s) => s.updateNodeData);
  const { screenToFlowPosition } = useReactFlow();

  const loadWorkflow = (id: string) => {
    const saved = workflows.find((w) => w.id === id);
    if (!saved) return;
    if (!window.confirm(`Replace the current canvas with "${saved.name}"?`)) return;
    loadWorkflowFile(saved.file);
  };

  const rename = (id: string, currentName: string) => {
    const name = window.prompt('Rename workflow:', currentName);
    if (name !== null) renameWorkflow(id, name);
  };

  const spawnTemplate = (text: string, name: string) => {
    const position = screenToFlowPosition({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    });
    addNode('template', position);
    const spawned = useFlowStore.getState().nodes.at(-1);
    if (spawned?.type === 'template') {
      updateNodeData(spawned.id, { varName: name, template: text });
    }
    toast.info(`Template "${name}" placed on canvas.`);
  };

  return (
    <div className="glass absolute top-20 right-4 bottom-6 z-20 flex w-72 flex-col gap-3 overflow-y-auto rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-semibold tracking-tight">Library</span>
        <button className="icon-btn !p-1" onClick={onClose}>
          <X size={13} />
        </button>
      </div>

      <div className="flex flex-col gap-1">
        <span className="cfg-label">saved workflows</span>
        {workflows.length === 0 && (
          <div className="text-[10px] italic text-ink-3">nothing saved yet</div>
        )}
        {workflows.map((w) => (
          <div key={w.id} className="list-item">
            <span className="min-w-0 flex-1 truncate" title={w.name}>
              {w.name}
            </span>
            <span className="shrink-0 font-mono text-[8.5px] text-ink-3">
              {new Date(w.savedAt).toLocaleDateString()}
            </span>
            <button
              className="text-ink-3 transition-colors hover:text-accent"
              title="Rename"
              onClick={() => rename(w.id, w.name)}
            >
              <Pencil size={11} />
            </button>
            <button
              className="text-ink-3 transition-colors hover:text-accent"
              title="Load onto canvas"
              onClick={() => loadWorkflow(w.id)}
            >
              <Upload size={11} />
            </button>
            <button
              className="text-ink-3 transition-colors hover:text-danger"
              title="Delete"
              onClick={() => deleteWorkflow(w.id)}
            >
              <Trash2 size={11} />
            </button>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-1">
        <span className="cfg-label">saved templates</span>
        {templates.length === 0 && (
          <div className="text-[10px] italic text-ink-3">
            save one from a Template node's bookmark button
          </div>
        )}
        {templates.map((t) => (
          <div key={t.id} className="list-item">
            <span className="min-w-0 flex-1 truncate" title={t.text.slice(0, 200)}>
              {t.name}
            </span>
            <button
              className="text-ink-3 transition-colors hover:text-accent"
              title="Place as Template node"
              onClick={() => spawnTemplate(t.text, t.name)}
            >
              <LayoutTemplate size={11} />
            </button>
            <button
              className="text-ink-3 transition-colors hover:text-danger"
              title="Delete"
              onClick={() => deleteTemplate(t.id)}
            >
              <Trash2 size={11} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
