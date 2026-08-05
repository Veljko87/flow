import { useEffect, useRef, useState } from 'react';
import { ChevronDown, FileText, Plus, Search, Sparkles } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { useEscapeToClose } from '../useEscapeToClose';
import { downloadWorkflowFile, readWorkflowFile } from '../data/workflowFile';
import { parseWorkflowDefinition } from '../data/workflow';
import { GlobalKnowledgeDialog } from './GlobalKnowledgeDialog';
import { ProjectAiInstructionsDialog } from './ProjectAiInstructionsDialog';
import type { FlowDocument, Phase } from '../schema';

/**
 * Upper-left navigation: project name + menu, active phase/document, search,
 * add control, and the horizontally scrollable phase/document strip (§5).
 *
 * The strip is the only horizontally scrolling region here; the application
 * shell itself must never overflow horizontally.
 */
export function ProjectNav() {
  const {
    projects, phases, documents, activeProjectId,
    setActiveDocument, setActivePhase, addPhase, addDocument,
    renameProject, renameDocument, renamePhase, deleteDocument, deletePhase, duplicateDocument,
    buildActiveProjectWorkflow, loadWorkflowIntoNewProject,
  } = useWorkspaceStore();

  const project = projects[activeProjectId];
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [aiInstructionsOpen, setAiInstructionsOpen] = useState(false);
  const [globalKnowledgeOpen, setGlobalKnowledgeOpen] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const workflowFileInputRef = useRef<HTMLInputElement>(null);

  // Shift+wheel → horizontal scroll across the phase/document strip (§5).
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        // Trackpad horizontal gestures already produce deltaX; both are honoured.
        el.scrollLeft += e.shiftKey ? e.deltaY : e.deltaX;
        e.preventDefault();
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEscapeToClose(() => setMenuOpen(false), menuOpen);

  if (!project) return null;

  const orderedPhases = project.phaseIds
    .map((id) => phases[id])
    .filter((p): p is Phase => p !== undefined)
    .sort((a, b) => a.order - b.order);

  const matches = (doc: FlowDocument) =>
    query.trim() === '' || doc.name.toLowerCase().includes(query.trim().toLowerCase());

  const activeDoc = documents[project.activeDocumentId];
  const activePhase = phases[project.activePhaseId];

  return (
    <div className="flex flex-col gap-2 px-3 pt-3 pb-2">
      {/* Project name + menu */}
      <div className="relative flex items-center gap-1">
        <button
          className="flex min-w-0 items-center gap-1 rounded px-1 py-0.5 text-[13px] font-semibold tracking-tight text-ink hover:bg-(--hover-background)"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          <span className="truncate uppercase">{project.name}</span>
          <ChevronDown size={13} className="shrink-0 text-ink-3" />
        </button>
        {project.aiInstructionsEnabled && (
          <span title="Project AI Instructions are active" className="text-accent">
            <Sparkles size={12} />
          </span>
        )}

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
            <div
              role="menu"
              className="panel absolute top-7 left-0 z-30 flex w-56 flex-col p-1"
              style={{ boxShadow: 'var(--shadow-overlay)' }}
            >
              <MenuItem
                onClick={() => {
                  const name = window.prompt('Project name:', project.name);
                  if (name !== null) renameProject(name);
                  setMenuOpen(false);
                }}
              >
                Rename project…
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setAiInstructionsOpen(true);
                  setMenuOpen(false);
                }}
              >
                Project AI Instructions
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setGlobalKnowledgeOpen(true);
                  setMenuOpen(false);
                }}
              >
                Global Knowledge
              </MenuItem>
              <div className="my-1 border-t border-(--border-subtle)" />
              <MenuItem
                onClick={() => {
                  const name = window.prompt('Workflow name:', project.name) ?? '';
                  setMenuOpen(false);
                  if (name.trim() === '') return;
                  const workflow = buildActiveProjectWorkflow(name.trim());
                  if (workflow) downloadWorkflowFile(workflow);
                }}
              >
                Save workflow…
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setMenuOpen(false);
                  workflowFileInputRef.current?.click();
                }}
              >
                Load workflow…
              </MenuItem>
            </div>
          </>
        )}

        <input
          ref={workflowFileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            void readWorkflowFile(file)
              .then((raw) => {
                const workflow = parseWorkflowDefinition(raw);
                if (!workflow) {
                  window.alert('This file is not a valid FluxDoc workflow.');
                  return;
                }
                loadWorkflowIntoNewProject(workflow);
              })
              .catch(() => window.alert('Could not read that file.'));
          }}
        />

        {aiInstructionsOpen && (
          <ProjectAiInstructionsDialog onClose={() => setAiInstructionsOpen(false)} />
        )}
        {globalKnowledgeOpen && (
          <GlobalKnowledgeDialog onClose={() => setGlobalKnowledgeOpen(false)} />
        )}
      </div>

      {/* Active phase / document breadcrumb */}
      <div className="label truncate" title={`${activePhase?.name ?? ''} / ${activeDoc?.name ?? ''}`}>
        {activePhase?.name ?? '—'} / {activeDoc?.name ?? '—'}
      </div>

      {/* Search + add */}
      <div className="flex items-center gap-1">
        {searchOpen ? (
          <input
            autoFocus
            className="field"
            placeholder="Search documents…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => query.trim() === '' && setSearchOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuery('');
                setSearchOpen(false);
              }
            }}
          />
        ) : (
          <button className="icon-btn" title="Search documents" onClick={() => setSearchOpen(true)}>
            <Search size={13} />
          </button>
        )}
        <button
          className="icon-btn ml-auto"
          title="New phase"
          onClick={() => {
            const name = window.prompt('New phase name:', 'New Phase');
            if (name !== null && name.trim() !== '') addPhase(name);
          }}
        >
          <Plus size={13} />
        </button>
      </div>

      {/* Horizontal phase/document strip */}
      <div ref={stripRef} className="h-strip thin-scroll -mx-1 flex gap-3 px-1 pb-1">
        {orderedPhases.map((phase) => {
          const docs = phase.documentIds
            .map((id) => documents[id])
            .filter((d): d is FlowDocument => d !== undefined)
            .filter(matches);
          if (query.trim() !== '' && docs.length === 0) return null;
          return (
            <div key={phase.id} className="flex shrink-0 flex-col gap-1">
              <button
                className={`label max-w-[180px] truncate rounded px-1 text-left hover:bg-(--hover-background) ${
                  phase.id === project.activePhaseId ? 'text-accent' : ''
                }`}
                title={`${phase.name} — click to activate, double-click to rename`}
                onClick={() => setActivePhase(phase.id)}
                onDoubleClick={() => {
                  const name = window.prompt('Rename phase:', phase.name);
                  if (name !== null) renamePhase(phase.id, name);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (window.confirm(`Delete phase "${phase.name}" and all its documents?`)) {
                    deletePhase(phase.id);
                  }
                }}
              >
                {phase.name}
              </button>
              <div className="flex items-center gap-1">
                {docs.map((doc) => {
                  const active = doc.id === project.activeDocumentId;
                  return (
                    <button
                      key={doc.id}
                      className={`flex w-[68px] shrink-0 flex-col items-center gap-1 rounded border p-1.5 transition-colors ${
                        active
                          ? 'border-(--accent-border) bg-(--selection-background)'
                          : 'border-transparent hover:bg-(--hover-background)'
                      }`}
                      title={`${doc.name} — double-click to rename, right-click for actions`}
                      aria-current={active ? 'true' : undefined}
                      onClick={() => setActiveDocument(doc.id)}
                      onDoubleClick={() => {
                        const name = window.prompt('Rename document:', doc.name);
                        if (name !== null) renameDocument(doc.id, name);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        const choice = window.prompt(
                          `"${doc.name}" — type: duplicate / delete`,
                          'duplicate',
                        );
                        if (choice === 'duplicate') duplicateDocument(doc.id);
                        else if (choice === 'delete') {
                          if (window.confirm(`Delete document "${doc.name}"?`)) deleteDocument(doc.id);
                        }
                      }}
                    >
                      <FileText size={16} className={active ? 'text-accent' : 'text-ink-3'} />
                      <span className="w-full truncate text-center text-[9px] leading-tight text-ink-2">
                        {doc.name}
                      </span>
                    </button>
                  );
                })}
                <button
                  className="icon-btn shrink-0"
                  title={`New document in ${phase.name}`}
                  onClick={() => {
                    const name = window.prompt('New document name:', 'New Document');
                    if (name !== null && name.trim() !== '') addDocument(phase.id, name);
                  }}
                >
                  <Plus size={13} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MenuItem({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      role="menuitem"
      className="rounded px-2 py-1.5 text-left text-[11.5px] text-ink hover:bg-(--hover-background)"
      onClick={onClick}
    >
      {children}
    </button>
  );
}
