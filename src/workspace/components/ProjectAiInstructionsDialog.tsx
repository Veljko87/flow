import { useState } from 'react';
import { X } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { useEscapeToClose } from '../useEscapeToClose';

/**
 * Project AI Instructions editor (brief §6). A project-level system prompt
 * — language, tone, jurisdiction, professional terminology, citation
 * requirements, source hierarchy, formatting conventions, forbidden
 * assumptions, uncertainty behaviour, output structure, document standards —
 * injected into Topic Chat, Nominal Data Chat, Rule Chat, and Agent runs
 * whenever enabled. Never inserted into exported document content or shown
 * as visible document text.
 *
 * Editing is a local draft with an explicit Save, not live-as-you-type: §6
 * asks for a last-saved timestamp and a previous-version restore, and both
 * only mean something if "saved" is a real, deliberate moment rather than
 * every keystroke.
 */
export function ProjectAiInstructionsDialog({ onClose }: { onClose: () => void }) {
  const project = useWorkspaceStore((s) => s.projects[s.activeProjectId]);
  const setProjectAiInstructions = useWorkspaceStore((s) => s.setProjectAiInstructions);
  const setProjectAiInstructionsEnabled = useWorkspaceStore((s) => s.setProjectAiInstructionsEnabled);
  const restorePreviousProjectAiInstructions = useWorkspaceStore((s) => s.restorePreviousProjectAiInstructions);

  const [draft, setDraft] = useState(project?.aiInstructions ?? '');
  useEscapeToClose(onClose);

  if (!project) return null;
  const dirty = draft !== project.aiInstructions;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25"
      onClick={onClose}
      role="dialog"
      aria-label="Project AI Instructions"
    >
      <div
        className="panel flex w-[560px] max-w-[92vw] flex-col gap-3 p-4"
        style={{ boxShadow: 'var(--shadow-overlay)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-ink">Project AI Instructions</h2>
          <button className="icon-btn" title="Close" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <label className="flex items-center gap-2 text-[11px] text-ink-2">
          <input
            type="checkbox"
            checked={project.aiInstructionsEnabled}
            onChange={(e) => setProjectAiInstructionsEnabled(e.target.checked)}
          />
          Active — injected into Topic Chat, Nominal Data Chat, Rule Chat, and Agent runs
        </label>

        <textarea
          className="field min-h-[160px] w-full resize-y !text-[11.5px]"
          placeholder={
            'Language, tone, jurisdiction, professional terminology, citation requirements, source ' +
            'hierarchy, formatting conventions, forbidden assumptions, uncertainty behavior, output ' +
            'structure, document standards…'
          }
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />

        <div className="flex items-center justify-between text-[10px] text-ink-3">
          <span>
            {project.aiInstructionsUpdatedAt
              ? `Last saved ${new Date(project.aiInstructionsUpdatedAt).toLocaleString()}`
              : 'Never saved'}
          </span>
          {project.aiInstructionsPrevious !== undefined && (
            <button
              className="text-accent hover:text-(--accent-hover)"
              onClick={() => {
                const previous = project.aiInstructionsPrevious ?? '';
                restorePreviousProjectAiInstructions();
                setDraft(previous);
              }}
            >
              Restore previous version
            </button>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <button
            className="rounded px-3 py-1.5 text-[11px] text-ink-2 hover:bg-(--hover-background)"
            onClick={onClose}
          >
            Close
          </button>
          <button
            className="rounded bg-accent px-3 py-1.5 text-[11px] text-white hover:bg-(--accent-hover) disabled:bg-(--border-default) disabled:text-ink-4"
            disabled={!dirty}
            onClick={() => setProjectAiInstructions(draft)}
          >
            Save
          </button>
        </div>

        <p className="text-[10px] text-ink-4">
          Never inserted into exported document content or shown as visible document text.
        </p>
      </div>
    </div>
  );
}
