import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  Building2,
  FilePlus2,
  FolderDown,
  LibraryBig,
  Loader2,
  Menu,
  Moon,
  PackageOpen,
  Pencil,
  Play,
  Save,
  Share2,
  Sun,
  SunMoon,
  Wand2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { THEME_CYCLE, useThemeStore } from '../store/useThemeStore';
import type { ThemeMode } from '../store/useThemeStore';
import { useFlowStore } from '../store/useFlowStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { useToolStore } from '../store/useToolStore';
import type { EdgeStyle } from '../store/useToolStore';
import { currentWorkflowFile, exportFluxdoc, importFluxdocFile } from '../store/fluxdocIO';
import { exportAllDocuments } from '../export/exportDocuments';
import { cancelBatch, runBatch, RUN_ALL_KEY } from '../store/batchRunner';
import { serbianAecPreset } from '../store/presets/serbianAec';
import { toast } from '../store/useToastStore';

const THEME_ICONS: Record<ThemeMode, LucideIcon> = { light: Sun, dark: Moon, system: SunMoon };
const THEME_LABELS: Record<ThemeMode, string> = { light: 'Light', dark: 'Dark', system: 'System' };
const EDGE_STYLES: { id: EdgeStyle; label: string }[] = [
  { id: 'bezier', label: 'Bezier' },
  { id: 'straight', label: 'Straight' },
  { id: 'smoothstep', label: 'Smooth step' },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="cfg-label px-1">{title}</span>
      {children}
    </div>
  );
}

function MenuRow({
  icon: Icon,
  label,
  hint,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button
      className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-(--surface-hover)"
      onClick={onClick}
    >
      <Icon size={13} strokeWidth={1.9} className="shrink-0 text-ink-3" />
      <span className="text-[11.5px] font-medium text-ink">{label}</span>
      {hint && <span className="ml-auto truncate text-[10px] text-ink-3">{hint}</span>}
    </button>
  );
}

/**
 * Upper workspace menu (Batch B): a single button consolidating theme,
 * connection style, AI Copilot, execution, presets, exports, and persistence
 * — replaces the always-visible icon strip.
 */
export function WorkspaceMenu({
  onToggleLibrary,
  onToggleArchitect,
}: {
  onToggleLibrary: () => void;
  onToggleArchitect: () => void;
}) {
  const [open, setOpen] = useState(false);
  const mode = useThemeStore((s) => s.mode);
  const setMode = useThemeStore((s) => s.setMode);
  const edgeStyle = useToolStore((s) => s.edgeStyle);
  const setEdgeStyle = useToolStore((s) => s.setEdgeStyle);
  const loadGraph = useFlowStore((s) => s.loadGraph);
  const runAllBatch = useFlowStore((s) => s.batches[RUN_ALL_KEY]);
  const saveWorkflow = useLibraryStore((s) => s.saveWorkflow);
  const renameWorkflow = useLibraryStore((s) => s.renameWorkflow);
  const workflows = useLibraryStore((s) => s.workflows);
  const fileRef = useRef<HTMLInputElement>(null);

  const close = () => setOpen(false);

  const save = () => {
    const name = window.prompt('Workflow name:', 'My workflow')?.trim();
    if (!name) return;
    saveWorkflow(name, currentWorkflowFile(name));
    toast.info(`Workflow "${name}" saved to library.`);
    close();
  };

  const renameSelected = (id: string) => {
    const current = workflows.find((w) => w.id === id);
    if (!current) return;
    const name = window.prompt('Rename workflow:', current.name);
    if (name !== null) renameWorkflow(id, name);
    close();
  };

  const share = () => {
    const name = window.prompt('Export .fluxdoc as:', 'workflow');
    if (name) exportFluxdoc(name);
    close();
  };

  const onImport = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void importFluxdocFile(file);
    close();
  };

  const newBlank = () => {
    if (window.confirm('Replace the current canvas with a blank one?')) loadGraph([], []);
    close();
  };

  const newPreset = () => {
    if (window.confirm('Replace the current canvas with the Serbian AEC preset?')) {
      const { nodes, edges } = serbianAecPreset();
      loadGraph(nodes, edges);
      toast.info('Serbian AEC preset loaded — fill МЕТА and upload a лого image.');
    }
    close();
  };

  const runAll = () => {
    if (runAllBatch?.running === true) {
      cancelBatch(RUN_ALL_KEY);
    } else {
      const ids = useFlowStore.getState().nodes.map((n) => n.id);
      void runBatch(RUN_ALL_KEY, ids);
    }
    close();
  };

  return (
    <div className="absolute top-4 right-4 z-10">
      <button
        className="glass icon-btn !rounded-2xl !p-2.5"
        title="Workspace menu"
        data-testid="workspace-menu-toggle"
        onClick={() => setOpen((o) => !o)}
      >
        <Menu size={15} strokeWidth={1.9} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={close} />
          <div
            className="glass absolute top-12 right-0 z-20 flex w-64 flex-col gap-3.5 rounded-2xl p-3"
            data-testid="workspace-menu"
          >
            <Section title="Theme">
              <div className="flex gap-1 rounded-xl bg-(--surface-raised) p-1">
                {THEME_CYCLE.map((m) => {
                  const Icon = THEME_ICONS[m];
                  return (
                    <button
                      key={m}
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1 text-[10.5px] transition-colors ${
                        mode === m ? 'bg-(--surface-hover) text-accent' : 'text-ink-3 hover:text-ink-2'
                      }`}
                      onClick={() => setMode(m)}
                    >
                      <Icon size={11} strokeWidth={1.9} />
                      {THEME_LABELS[m]}
                    </button>
                  );
                })}
              </div>
            </Section>

            <Section title="Connection style">
              <div className="flex gap-1 rounded-xl bg-(--surface-raised) p-1">
                {EDGE_STYLES.map(({ id, label }) => (
                  <button
                    key={id}
                    className={`flex-1 rounded-lg py-1 text-[10.5px] transition-colors ${
                      edgeStyle === id ? 'bg-(--surface-hover) text-accent' : 'text-ink-3 hover:text-ink-2'
                    }`}
                    onClick={() => setEdgeStyle(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Section>

            <Section title="AI Copilot">
              <MenuRow icon={Wand2} label="AI Architect" hint="Ctrl+K" onClick={() => { onToggleArchitect(); close(); }} />
            </Section>

            <Section title="Execution">
              <MenuRow
                icon={runAllBatch?.running === true ? Loader2 : Play}
                label="Run all"
                hint={runAllBatch?.running === true ? `${runAllBatch.done}/${runAllBatch.total} — cancel` : undefined}
                onClick={runAll}
              />
            </Section>

            <Section title="Canvas">
              <MenuRow icon={FilePlus2} label="New blank canvas" onClick={newBlank} />
              <MenuRow icon={Building2} label="New from Serbian AEC preset" onClick={newPreset} />
            </Section>

            <Section title="Exports">
              <MenuRow icon={Share2} label="Export workflow as .fluxdoc" onClick={share} />
              <MenuRow icon={PackageOpen} label="Import .fluxdoc" onClick={() => fileRef.current?.click()} />
              <MenuRow icon={FolderDown} label="Export all documents" hint="DOCX" onClick={() => { void exportAllDocuments(); close(); }} />
            </Section>

            <Section title="Persistence">
              <MenuRow icon={Save} label="Save workflow to library" onClick={save} />
              <MenuRow icon={LibraryBig} label="Open library" onClick={() => { onToggleLibrary(); close(); }} />
              {workflows.length > 0 && (
                <div className="flex items-center gap-2.5 rounded-xl px-2.5 py-1.5">
                  <Pencil size={13} strokeWidth={1.9} className="shrink-0 text-ink-3" />
                  <select
                    className="field !py-1 flex-1 !text-[11px]"
                    value=""
                    title="Rename a saved workflow"
                    onChange={(e) => {
                      if (e.target.value) renameSelected(e.target.value);
                    }}
                  >
                    <option value="" disabled>
                      Rename workflow…
                    </option>
                    {workflows.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </Section>
          </div>
        </>
      )}

      <input
        ref={fileRef}
        type="file"
        accept=".fluxdoc,application/json"
        className="hidden"
        onChange={onImport}
      />
    </div>
  );
}
