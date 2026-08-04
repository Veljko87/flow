import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, LayoutDashboard, X } from 'lucide-react';
import type { Editor } from '@tiptap/core';
import { DataOverview } from './components/DataOverview';
import { NominalDataSheet } from './components/NominalDataSheet';
import { ProjectNav } from './components/ProjectNav';
import { ResizablePanel } from './components/ResizablePanel';
import { RightPanel } from './components/RightPanel';
import { DocumentEditor } from './editor/DocumentEditor';
import { EditorToolbar } from './editor/EditorToolbar';
import { printDocument } from './editor/printDocument';
import { resolveLabel } from './data/sections';
import type { DataViewFilter } from './data/dashboard';
import { startWorkspacePersistence, useWorkspaceStore } from './useWorkspaceStore';
import type { FlowDocument } from './schema';

/**
 * Phase 2A three-column workspace (§4).
 *
 *   left  300–340 (resizable 240–420)  project data
 *   centre flexible, min 680           the document
 *   right 340–380 (resizable 280–560)  Topic / Topics / Nominal Data
 *
 * The document page is the strongest visual object on screen. No React Flow
 * canvas is rendered anywhere in this tree.
 */
const LEFT_MIN = 240;
const LEFT_MAX = 420;
const RIGHT_MIN = 280;
const RIGHT_MAX = 560;
/** §4: the centre workspace must not drop below this while the viewport allows. */
const CENTRE_MIN = 680;
/** Two 4px drag separators, which sit outside the panel widths. */
const RESIZE_HANDLES_WIDTH = 8;

export function WorkspaceShell() {
  const [leftWidth, setLeftWidth] = useState(320);
  const [rightWidth, setRightWidth] = useState(360);
  const [rightExpanded, setRightExpanded] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(
    typeof window === 'undefined' ? 1440 : window.innerWidth,
  );
  const [dataOverviewOpen, setDataOverviewOpen] = useState(false);
  // Ephemeral navigation state (brief §3 AC 5) — never persisted; a page
  // reload should not leave the DATA sheet narrowed to a stale filter.
  const [dataViewFilter, setDataViewFilter] = useState<DataViewFilter | null>(null);

  const stepDocument = useWorkspaceStore((s) => s.stepDocument);
  const setActivePhase = useWorkspaceStore((s) => s.setActivePhase);

  useEffect(() => startWorkspacePersistence(), []);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Keyboard previous/next document (§5).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      const inEditable =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (inEditable) return;
      if (!e.altKey) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepDocument(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepDocument(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepDocument]);

  // Expanding the right panel widens it so the hierarchy has room (§17).
  const requestedRight = rightExpanded ? Math.max(rightWidth, 520) : rightWidth;

  /**
   * Keep the document dominant on narrower screens. §28 sets the order:
   * squeeze the right panel first, then the left. Below ~1100px even that is
   * not enough and the centre simply gets smaller — full panel collapsing is
   * Task F polish.
   */
  // The two drag separators are 4px each and sit outside the panel widths.
  const available = viewportWidth - CENTRE_MIN - RESIZE_HANDLES_WIDTH;
  let effectiveLeft = leftWidth;
  let effectiveRight = requestedRight;
  if (effectiveLeft + effectiveRight > available) {
    effectiveRight = Math.max(RIGHT_MIN, available - effectiveLeft);
    if (effectiveLeft + effectiveRight > available) {
      effectiveLeft = Math.max(LEFT_MIN, available - effectiveRight);
    }
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-app text-ink">
      <LegacyNotice />
      <TopBar onOpenDataOverview={() => setDataOverviewOpen(true)} />
      <div className="flex min-h-0 flex-1">
        <ResizablePanel
          side="left"
          width={effectiveLeft}
          min={LEFT_MIN}
          max={LEFT_MAX}
          onWidthChange={setLeftWidth}
          label="Project data panel"
        >
          <LeftPanel
            filter={dataViewFilter}
            onClearFilter={() => setDataViewFilter(null)}
          />
        </ResizablePanel>

        <CenterWorkspace />

        <ResizablePanel
          side="right"
          width={effectiveRight}
          min={RIGHT_MIN}
          max={RIGHT_MAX}
          onWidthChange={setRightWidth}
          label="Topic and data panel"
        >
          <div className="h-full py-3 pr-3">
            <RightPanel
              expanded={rightExpanded}
              onToggleExpanded={() => setRightExpanded((v) => !v)}
            />
          </div>
        </ResizablePanel>
      </div>

      {dataOverviewOpen && (
        <DataOverview
          onClose={() => setDataOverviewOpen(false)}
          onNavigate={(filter, phaseId) => {
            setDataViewFilter(filter);
            if (phaseId !== undefined) setActivePhase(phaseId);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Top bar                                                             */
/* ------------------------------------------------------------------ */

/** Slim global strip (brief §3: "a button in the Workspace top bar"). */
function TopBar({ onOpenDataOverview }: { onOpenDataOverview: () => void }) {
  return (
    <div className="flex shrink-0 items-center justify-end border-b border-(--border-subtle) bg-(--panel-background) px-3 py-1">
      <button
        className="flex items-center gap-1.5 rounded px-2 py-1 text-[11px] text-ink-2 hover:bg-(--hover-background) hover:text-ink"
        onClick={onOpenDataOverview}
      >
        <LayoutDashboard size={12} />
        {resolveLabel('action.dataOverview')}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Left panel                                                          */
/* ------------------------------------------------------------------ */

function LeftPanel({
  filter,
  onClearFilter,
}: {
  filter: DataViewFilter | null;
  onClearFilter: () => void;
}) {
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <ProjectNav />

      <div className="panel mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden">
        <NominalDataSheet filter={filter} onClearFilter={onClearFilter} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Centre                                                              */
/* ------------------------------------------------------------------ */

function CenterWorkspace() {
  const project = useWorkspaceStore((s) => s.projects[s.activeProjectId]);
  const documents = useWorkspaceStore((s) => s.documents);
  const doc: FlowDocument | undefined = project ? documents[project.activeDocumentId] : undefined;
  const [editor, setEditor] = useState<Editor | null>(null);
  const setActiveEditor = useWorkspaceStore((s) => s.setActiveEditor);

  const onEditorReady = useCallback(
    (next: Editor | null) => {
      setEditor(next);
      // Topic Chat's "insert as editable copy" (§16) needs the live instance,
      // and it lives outside this component's tree — the store is the shared
      // seam, same as everything else two panels need to agree on.
      setActiveEditor(next);
    },
    [setActiveEditor],
  );
  const onPrintPreview = useCallback(() => {
    if (editor && doc) printDocument(editor, doc.settings, doc.name);
  }, [editor, doc]);

  // Ctrl/Cmd+P prints the document, not the application chrome.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        onPrintPreview();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onPrintPreview]);

  if (!doc) {
    return (
      <div className="flex min-w-0 flex-1 items-center justify-center bg-workspace">
        <p className="text-[11px] text-ink-3">No document.</p>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-workspace">
      <EditorToolbar editor={editor} document={doc} onPrintPreview={onPrintPreview} />
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <DocumentEditor document={doc} onEditorReady={onEditorReady} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Legacy migration notice                                             */
/* ------------------------------------------------------------------ */

/** One-time, dismissible notice that Phase 1 data was migrated (§24). */
function LegacyNotice() {
  const legacyArchive = useWorkspaceStore((s) => s.legacyArchive);
  const acknowledge = useWorkspaceStore((s) => s.acknowledgeLegacyArchive);
  if (!legacyArchive || legacyArchive.acknowledged) return null;

  return (
    <div className="flex shrink-0 items-start gap-2 border-b border-(--border-default) bg-(--panel-raised) px-4 py-2 text-[11px] text-ink-2">
      <AlertTriangle size={13} className="mt-0.5 shrink-0 text-(--warning)" />
      <span className="flex-1">{legacyArchive.summary}</span>
      <button className="icon-btn shrink-0" title="Dismiss" onClick={acknowledge}>
        <X size={12} />
      </button>
    </div>
  );
}
