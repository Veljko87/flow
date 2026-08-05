import { AlertCircle, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { useEscapeToClose } from '../useEscapeToClose';
import type { KnowledgeSourceType } from '../schema';

/**
 * Global Knowledge manager (brief §21) — the project-level source collection
 * every chat's Global Knowledge checkbox draws from. Read-and-manage only;
 * whether a given chat turn actually *uses* these lives in that chat's own
 * composer checkbox, not here.
 *
 * `file` (needs PDF/spreadsheet parsing — pdfjs-dist isn't a dependency yet)
 * and `web-search` (needs a search API this project doesn't have) are shown
 * as real, disabled options with an honest reason, not silently omitted —
 * consistent with how image/link fields and other partial builds in this
 * codebase disclose what's not wired up yet rather than hiding it.
 */
const ADDABLE_TYPES: { type: KnowledgeSourceType; label: string; disabledReason?: string }[] = [
  { type: 'text', label: 'Text' },
  { type: 'webpage', label: 'Webpage' },
  { type: 'nominal-data', label: 'Nominal Data (live)' },
  { type: 'file', label: 'File', disabledReason: 'File parsing (PDF/spreadsheet) is not wired up yet.' },
  { type: 'web-search', label: 'Web search', disabledReason: 'No web-search connector is configured yet.' },
];

export function GlobalKnowledgeDialog({ onClose }: { onClose: () => void }) {
  const project = useWorkspaceStore((s) => s.projects[s.activeProjectId]);
  const knowledgeSources = useWorkspaceStore((s) => s.knowledgeSources);
  const addKnowledgeSource = useWorkspaceStore((s) => s.addKnowledgeSource);
  const toggleKnowledgeSourceEnabled = useWorkspaceStore((s) => s.toggleKnowledgeSourceEnabled);
  const refetchKnowledgeSource = useWorkspaceStore((s) => s.refetchKnowledgeSource);
  const removeKnowledgeSource = useWorkspaceStore((s) => s.removeKnowledgeSource);
  useEscapeToClose(onClose);

  if (!project) return null;
  const sources = project.globalKnowledgeSourceIds
    .map((id) => knowledgeSources[id])
    .filter((s): s is NonNullable<typeof s> => s !== undefined);

  const addSource = (type: KnowledgeSourceType) => {
    if (type === 'nominal-data') {
      addKnowledgeSource({ scope: 'global', type, name: 'Nominal Data (live)', reference: 'live' });
      return;
    }
    if (type === 'webpage') {
      const url = window.prompt('Webpage URL (http:// or https://):');
      if (url === null || url.trim() === '') return;
      addKnowledgeSource({ scope: 'global', type, name: '', reference: url.trim() });
      return;
    }
    if (type === 'text') {
      const name = window.prompt('Name for this source:');
      if (name === null || name.trim() === '') return;
      const content = window.prompt('Paste the text:');
      if (content === null) return;
      addKnowledgeSource({ scope: 'global', type, name: name.trim(), reference: 'manual', content });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25"
      onClick={onClose}
      role="dialog"
      aria-label="Global Knowledge"
    >
      <div
        className="panel flex w-[560px] max-w-[92vw] flex-col gap-3 p-4"
        style={{ boxShadow: 'var(--shadow-overlay)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-ink">Global Knowledge</h2>
          <button className="icon-btn" title="Close" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <p className="text-[10px] text-ink-4">
          Project-level sources. Each chat's own Global Knowledge checkbox decides whether a turn includes
          these — nothing here is used automatically.
        </p>

        <div className="flex flex-wrap gap-1.5">
          {ADDABLE_TYPES.map((t) => (
            <button
              key={t.type}
              className="icon-btn flex items-center gap-1 !px-2 !py-1 text-[10px] disabled:opacity-40"
              disabled={t.disabledReason !== undefined}
              title={t.disabledReason}
              onClick={() => addSource(t.type)}
            >
              <Plus size={11} />
              {t.label}
            </button>
          ))}
        </div>

        <div className="thin-scroll max-h-[280px] overflow-y-auto rounded border border-(--border-subtle)">
          {sources.length === 0 ? (
            <p className="p-3 text-[11px] text-ink-3">No Global Knowledge sources yet.</p>
          ) : (
            <div className="flex flex-col divide-y divide-(--border-subtle)">
              {sources.map((source) => (
                <div key={source.id} className="row !cursor-default justify-between !rounded-none">
                  <input
                    type="checkbox"
                    checked={source.enabled}
                    onChange={() => toggleKnowledgeSourceEnabled(source.id)}
                    title={source.enabled ? 'Enabled' : 'Disabled'}
                  />
                  <span className="min-w-0 flex-1 truncate" title={source.reference}>
                    {source.name.trim() !== '' ? source.name : source.reference}
                  </span>
                  <span className="label shrink-0">{source.type}</span>
                  {source.status === 'loading' && <RefreshCw size={11} className="shrink-0 animate-spin text-ink-3" />}
                  {source.status === 'error' && (
                    <button
                      className="shrink-0 text-(--danger)"
                      title={`${source.error ?? 'Failed'} — click to retry`}
                      onClick={() => refetchKnowledgeSource(source.id)}
                    >
                      <AlertCircle size={12} />
                    </button>
                  )}
                  <button
                    className="row-action icon-btn !p-0.5 shrink-0 hover:!text-(--danger)"
                    title="Remove source"
                    onClick={() => {
                      if (window.confirm(`Remove "${source.name || source.reference}" from Global Knowledge?`)) {
                        removeKnowledgeSource(source.id);
                      }
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
