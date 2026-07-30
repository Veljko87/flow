import { useEffect, useMemo, useRef, useState } from 'react';
import { useReactFlow } from '@xyflow/react';
import { Command, CornerDownLeft } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { NODE_DEFS } from './Palette';
import { useFlowStore } from '../store/useFlowStore';
import { useThemeStore, THEME_CYCLE } from '../store/useThemeStore';
import { exportAllDocuments } from '../export/exportDocuments';
import { runBatch, RUN_ALL_KEY } from '../store/batchRunner';
import { serbianAecPreset } from '../store/presets/serbianAec';
import { toast } from '../store/useToastStore';

type Item = { id: string; label: string; hint: string; icon?: LucideIcon; run: () => void };

/**
 * Ctrl/Cmd+K — searchable overlay to spawn any node at canvas center, plus
 * common actions. Arrows navigate, Enter runs, Esc closes.
 */
export function CommandPalette({ onOpenArchitect }: { onOpenArchitect: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const { screenToFlowPosition } = useReactFlow();
  const addNode = useFlowStore((s) => s.addNode);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
        setQuery('');
        setIndex(0);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const spawnAt = () =>
      screenToFlowPosition({
        x: window.innerWidth / 2 + (Math.random() * 80 - 40),
        y: window.innerHeight / 2 + (Math.random() * 80 - 40),
      });
    const spawners: Item[] = NODE_DEFS.map(({ type, label, icon }) => ({
      id: `spawn-${type}`,
      label: label.split('—')[0].trim(),
      hint: label.split('—')[1]?.trim() ?? 'spawn node',
      icon,
      run: () => addNode(type, spawnAt()),
    }));
    const actions: Item[] = [
      {
        id: 'architect',
        label: 'AI Architect',
        hint: 'describe a pipeline, get a wired graph',
        run: onOpenArchitect,
      },
      {
        id: 'run-all',
        label: 'Run all',
        hint: 'execute every API/LLM node in dependency order',
        run: () => void runBatch(RUN_ALL_KEY, useFlowStore.getState().nodes.map((n) => n.id)),
      },
      {
        id: 'export-all',
        label: 'Export all documents',
        hint: 'DOCX for every Document node',
        run: () => void exportAllDocuments(),
      },
      {
        id: 'theme',
        label: 'Cycle theme',
        hint: 'light → dark → system',
        run: () => {
          const s = useThemeStore.getState();
          s.setMode(THEME_CYCLE[(THEME_CYCLE.indexOf(s.mode) + 1) % THEME_CYCLE.length]);
        },
      },
      {
        id: 'preset-aec',
        label: 'Load Serbian AEC preset',
        hint: 'replaces the canvas — ИДР/ПГД/ПЗИ project',
        run: () => {
          const { nodes, edges } = serbianAecPreset();
          useFlowStore.getState().loadGraph(nodes, edges);
          toast.info('Serbian AEC preset loaded.');
        },
      },
    ];
    return [...spawners, ...actions];
  }, [addNode, onOpenArchitect, screenToFlowPosition]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q === '') return items;
    return items.filter(
      (i) => i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q),
    );
  }, [items, query]);

  const active = Math.min(index, Math.max(filtered.length - 1, 0));

  if (!open) return null;

  const execute = (item: Item | undefined) => {
    if (!item) return;
    setOpen(false);
    item.run();
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-start justify-center bg-black/20 pt-[16vh] backdrop-blur-[2px]"
      onClick={() => setOpen(false)}
    >
      <div
        className="glass w-[460px] overflow-hidden rounded-2xl"
        data-testid="command-palette"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
          <Command size={13} className="text-ink-3" />
          <input
            ref={inputRef}
            className="w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
            placeholder="Spawn a node or run an action…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex((i) => Math.min(i + 1, filtered.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(filtered[active]);
              }
            }}
          />
        </div>
        <div className="max-h-[46vh] overflow-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-4 text-center text-[11px] italic text-ink-3">no matches</div>
          ) : (
            filtered.map((item, i) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-colors ${
                    i === active ? 'bg-(--accent-soft)' : 'hover:bg-(--surface-hover)'
                  }`}
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => execute(item)}
                >
                  {Icon ? (
                    <Icon size={13} className="shrink-0 text-ink-3" />
                  ) : (
                    <span className="w-[13px]" />
                  )}
                  <span className="text-[12px] font-medium text-ink">{item.label}</span>
                  <span className="min-w-0 flex-1 truncate text-[10px] text-ink-3">{item.hint}</span>
                  {i === active && <CornerDownLeft size={11} className="text-ink-3" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
