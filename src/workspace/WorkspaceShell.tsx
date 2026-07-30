import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { ProjectNav } from './components/ProjectNav';
import { ResizablePanel } from './components/ResizablePanel';
import { RightPanel } from './components/RightPanel';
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

  const stepDocument = useWorkspaceStore((s) => s.stepDocument);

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
      <div className="flex min-h-0 flex-1">
        <ResizablePanel
          side="left"
          width={effectiveLeft}
          min={LEFT_MIN}
          max={LEFT_MAX}
          onWidthChange={setLeftWidth}
          label="Project data panel"
        >
          <LeftPanel />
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
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Left panel                                                          */
/* ------------------------------------------------------------------ */

function LeftPanel() {
  const nominalData = useWorkspaceStore((s) => s.nominalData);
  const fields = Object.values(nominalData).sort((a, b) => a.order - b.order);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <ProjectNav />

      <div className="panel mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 items-center justify-between border-b border-(--border-subtle) px-2.5 py-2">
          <span className="text-[12px] font-medium text-ink">Nominal Data</span>
          <span className="font-mono text-[9px] text-ink-3">{fields.length}</span>
        </div>

        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-1.5">
          {fields.length === 0 ? (
            <p className="p-2 text-[11px] text-ink-3">
              No project data yet. The editable data sheet — rows, rules, drag
              handles, and search — is built in Task C.
            </p>
          ) : (
            <div className="flex flex-col gap-0.5">
              {/* Read-only preview in Task A; Task C makes this the editable sheet. */}
              {fields.map((field) => (
                <div key={field.id} className="flex items-center gap-1">
                  <div
                    className="field truncate !py-1"
                    style={{ flexBasis: '38%' }}
                    title={field.namespace ? `${field.namespace}:${field.key}` : field.key}
                  >
                    {field.key}
                  </div>
                  <div className="field truncate !py-1" style={{ flexBasis: '62%' }} title={field.value}>
                    {field.value}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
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

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-workspace">
      {/* Toolbar region — the real two-row toolbar is Task B. */}
      <div className="flex shrink-0 items-center gap-2 border-b border-(--border-subtle) px-4 py-2">
        <span className="label">Document</span>
        <span className="truncate text-[12px] text-ink">{doc?.name ?? '—'}</span>
        <span className="label ml-auto">Two-row toolbar — Task B</span>
      </div>

      <div className="thin-scroll flex min-h-0 flex-1 justify-center overflow-y-auto p-8">
        {doc ? <PagePlaceholder doc={doc} /> : <p className="text-[11px] text-ink-3">No document.</p>}
      </div>
    </div>
  );
}

/**
 * A real A4 page box at the spec's dimensions (§8: ~794 × 1123 px at 100%),
 * so the shell's proportions are honest. The editable surface itself — TipTap,
 * pagination, tables, rules — is Task B.
 */
function PagePlaceholder({ doc }: { doc: FlowDocument }) {
  const { margins, orientation } = doc.settings;
  const portrait = orientation === 'portrait';
  const width = portrait ? 794 : 1123;
  const minHeight = portrait ? 1123 : 794;
  const mmToPx = (mm: number) => (mm / 25.4) * 96;

  return (
    <div
      className="page shrink-0"
      style={{
        width,
        minHeight,
        paddingTop: mmToPx(margins.top),
        paddingRight: mmToPx(margins.right),
        paddingBottom: mmToPx(margins.bottom),
        paddingLeft: mmToPx(margins.left),
      }}
    >
      {typeof doc.legacyTemplate === 'string' && doc.legacyTemplate.trim() !== '' ? (
        <div className="flex flex-col gap-3">
          <p className="text-[11px] text-[#8a8a8a]">
            Content migrated from the previous canvas is preserved and will be
            loaded into the editor in Task B.
          </p>
          <pre className="max-h-[600px] overflow-auto rounded border border-[#d8d8d8] bg-[#f7f7f7] p-2 font-mono text-[10px] whitespace-pre-wrap text-[#4f4f4f]">
            {doc.legacyTemplate}
          </pre>
        </div>
      ) : (
        <p className="text-[11px] text-[#8a8a8a]">
          The paginated rich-text editor is implemented in Task B.
        </p>
      )}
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
