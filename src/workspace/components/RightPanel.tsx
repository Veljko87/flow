import { useState } from 'react';
import { ChevronDown, ChevronRight, Maximize2, Minimize2, MessageSquare, Plus } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { RIGHT_TABS } from '../schema';
import type { FlowDocument, Phase, Topic } from '../schema';
import { NominalDataChatView } from './NominalDataChatView';
import { TopicChatView } from './TopicChatView';

/**
 * Right panel — exactly three tabs (§15): TOPIC | TOPICS | NOMINAL DATA.
 * No SUBJECTS, no generic CHAT, no UTILITIES. Only one view is visible at a
 * time; the tab bar is fixed while the content scrolls.
 *
 * Task A implements the TOPICS structural views in full. TOPIC and NOMINAL
 * DATA are typed shells here — their chat surfaces belong to Tasks D and E,
 * and the spec forbids presenting a static mock as working functionality.
 */
export function RightPanel({
  expanded,
  onToggleExpanded,
}: {
  expanded: boolean;
  onToggleExpanded: () => void;
}) {
  const activeRightTab = useWorkspaceStore((s) => s.activeRightTab);
  const setRightTab = useWorkspaceStore((s) => s.setRightTab);

  return (
    <div className="panel flex h-full flex-col overflow-hidden">
      {/* Fixed tab bar */}
      <div className="flex shrink-0 items-center border-b border-(--border-subtle)" role="tablist">
        {RIGHT_TABS.map((tab) => (
          <button
            key={tab}
            role="tab"
            aria-selected={activeRightTab === tab}
            className={`relative px-2.5 py-2 text-[11px] whitespace-nowrap transition-colors ${
              activeRightTab === tab
                ? 'bg-(--active-background) font-medium text-ink'
                : 'text-ink-3 hover:text-ink-2'
            }`}
            onClick={() => setRightTab(tab)}
          >
            {tab}
            {activeRightTab === tab && (
              <span className="absolute inset-x-1.5 -bottom-px h-0.5 bg-accent" />
            )}
          </button>
        ))}
        <button
          className="icon-btn ml-auto mr-1"
          title={expanded ? 'Collapse panel' : 'Expand panel'}
          aria-pressed={expanded}
          onClick={onToggleExpanded}
        >
          {expanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
        </button>
      </div>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto" role="tabpanel">
        {activeRightTab === 'TOPICS' &&
          (expanded ? <TopicsExpanded /> : <TopicsCompact />)}
        {activeRightTab === 'TOPIC' && <TopicView />}
        {activeRightTab === 'NOMINAL DATA' && <NominalDataView />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* TOPICS — compact (active document)                                  */
/* ------------------------------------------------------------------ */

function TopicsCompact() {
  const {
    projects, documents, topics, activeProjectId, activeTopicId,
    addTopic, renameTopic, duplicateTopic, deleteTopic, reorderTopic,
    setActiveTopic, setRightTab,
  } = useWorkspaceStore();

  const project = projects[activeProjectId];
  const doc = project ? documents[project.activeDocumentId] : undefined;
  if (!doc) return <Empty>No active document.</Empty>;

  const list = doc.topicIds
    .map((id) => topics[id])
    .filter((t): t is Topic => t !== undefined);

  const open = (id: string) => {
    // Selecting a Topic switches to TOPIC (§17).
    setActiveTopic(id);
    setRightTab('TOPIC');
  };

  return (
    <div className="flex flex-col gap-0.5 p-2">
      <div className="label px-1 pb-1 truncate">Topics — {doc.name}</div>

      {list.length === 0 && (
        <p className="px-1 py-2 text-[11px] text-ink-3">
          No topics yet for this document.
        </p>
      )}

      {list.map((topic, index) => (
        <div
          key={topic.id}
          className={`row group ${activeTopicId === topic.id ? 'is-active' : ''}`}
        >
          <button
            className="min-w-0 flex-1 truncate text-left"
            onClick={() => open(topic.id)}
            title={`Open "${topic.name}"`}
          >
            {topic.name}
          </button>

          {/* Response / source counts (§17) */}
          <span className="shrink-0 font-mono text-[9px] text-ink-3" title="responses · sources">
            {topic.messageIds.length}·{topic.localKnowledgeSourceIds.length}
          </span>

          <div className="row-action flex shrink-0 items-center gap-0.5">
            <button
              className="icon-btn !p-0.5"
              title="Move up"
              disabled={index === 0}
              onClick={() => reorderTopic(topic.id, index - 1)}
            >
              <ChevronDown size={11} className="rotate-180" />
            </button>
            <button
              className="icon-btn !p-0.5"
              title="Move down"
              disabled={index === list.length - 1}
              onClick={() => reorderTopic(topic.id, index + 1)}
            >
              <ChevronDown size={11} />
            </button>
            <button
              className="icon-btn !p-0.5"
              title="Rename"
              onClick={() => {
                const name = window.prompt('Rename topic:', topic.name);
                if (name !== null) renameTopic(topic.id, name);
              }}
            >
              <span className="text-[10px]">✎</span>
            </button>
            <button
              className="icon-btn !p-0.5"
              title="Duplicate"
              onClick={() => duplicateTopic(topic.id)}
            >
              <span className="text-[10px]">⧉</span>
            </button>
            <button
              className="icon-btn !p-0.5 hover:!text-(--danger)"
              title="Delete"
              onClick={() => {
                if (window.confirm(`Delete topic "${topic.name}"?`)) deleteTopic(topic.id);
              }}
            >
              <span className="text-[10px]">✕</span>
            </button>
          </div>
        </div>
      ))}

      <button
        className="row mt-1 text-ink-3 hover:text-accent"
        onClick={() => {
          const name = window.prompt('New topic name:', 'New Topic');
          if (name !== null && name.trim() !== '') open(addTopic(doc.id, name));
        }}
      >
        <Plus size={12} /> Add New Topic
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* TOPICS — expanded hierarchy (phases › documents › topics)           */
/* ------------------------------------------------------------------ */

function TopicsExpanded() {
  const {
    projects, phases, documents, topics, activeProjectId, activeTopicId,
    setActiveDocument, setActiveTopic, setRightTab,
  } = useWorkspaceStore();
  /**
   * Expansion overrides, keyed by document id. A document with no entry falls
   * back to the default from §17: the active document is expanded, all others
   * are collapsed. Purely a view concern, so it stays in component state
   * rather than the persisted workspace.
   */
  const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>({});
  const toggleDoc = (docId: string, currentlyExpanded: boolean) =>
    setExpandedOverrides((prev) => ({ ...prev, [docId]: !currentlyExpanded }));

  const project = projects[activeProjectId];
  if (!project) return <Empty>No project.</Empty>;

  const orderedPhases = project.phaseIds
    .map((id) => phases[id])
    .filter((p): p is Phase => p !== undefined)
    .sort((a, b) => a.order - b.order);

  return (
    <div className="flex flex-col gap-1 p-2">
      <div className="label px-1 pb-1">Topics by document</div>

      {orderedPhases.map((phase) => (
        <div key={phase.id} className="flex flex-col">
          <div className="row font-medium text-ink">
            <ChevronDown size={11} className="shrink-0 text-ink-3" />
            <span className="truncate">{phase.name}</span>
          </div>

          <div className="flex flex-col pl-3">
            {phase.documentIds
              .map((id) => documents[id])
              .filter((d): d is FlowDocument => d !== undefined)
              .map((doc) => {
                const isActiveDoc = doc.id === project.activeDocumentId;
                // Active document expanded by default (§17); overrides win.
                const isExpanded = expandedOverrides[doc.id] ?? isActiveDoc;
                const docTopics = doc.topicIds
                  .map((id) => topics[id])
                  .filter((t): t is Topic => t !== undefined);

                return (
                  <div key={doc.id} className="flex flex-col">
                    <div className={`row ${isActiveDoc ? 'is-active' : ''}`}>
                      <button
                        className="icon-btn !p-0.5 shrink-0"
                        title={isExpanded ? 'Collapse' : 'Expand'}
                        aria-expanded={isExpanded}
                        onClick={() => toggleDoc(doc.id, isExpanded)}
                      >
                        {isExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                      </button>
                      <button
                        className="min-w-0 flex-1 truncate text-left"
                        title={`Switch to "${doc.name}"`}
                        onClick={() => setActiveDocument(doc.id)}
                      >
                        {doc.name}
                      </button>
                      <span className="shrink-0 font-mono text-[9px] text-ink-3">
                        {docTopics.length}
                      </span>
                    </div>

                    {isExpanded && (
                      <div className="flex flex-col pl-5">
                        {docTopics.length === 0 && (
                          <span className="px-1 py-0.5 text-[10px] text-ink-4">no topics</span>
                        )}
                        {docTopics.map((topic) => (
                          <button
                            key={topic.id}
                            className={`row text-left ${activeTopicId === topic.id ? 'is-active' : ''}`}
                            onClick={() => {
                              // Switching document is an explicit action (§17).
                              if (!isActiveDoc) setActiveDocument(doc.id);
                              setActiveTopic(topic.id);
                              setRightTab('TOPIC');
                            }}
                          >
                            <span className="truncate">{topic.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* TOPIC / NOMINAL DATA — typed shells (Tasks D and E)                 */
/* ------------------------------------------------------------------ */

function TopicView() {
  const { topics, activeTopicId, setRightTab, setTopicInstructions } = useWorkspaceStore();
  const topic = activeTopicId ? topics[activeTopicId] : undefined;
  const [instructionsOpen, setInstructionsOpen] = useState(false);

  if (!topic) {
    return (
      <Empty>
        No topic selected.{' '}
        <button className="text-accent underline" onClick={() => setRightTab('TOPICS')}>
          Choose one from TOPICS
        </button>
        .
      </Empty>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="shrink-0 border-b border-(--border-subtle) p-2">
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">{topic.name}</span>
          <button
            className="icon-btn !p-0.5"
            title={instructionsOpen ? 'Hide instructions' : 'Edit instructions'}
            aria-pressed={instructionsOpen}
            onClick={() => setInstructionsOpen((o) => !o)}
          >
            {instructionsOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </button>
        </div>
        {instructionsOpen && (
          <textarea
            className="field mt-1.5 min-h-[54px] w-full resize-y !text-[11px]"
            placeholder="Ground this Topic's chat — style, scope, what to focus on…"
            value={topic.instructions}
            onChange={(e) => setTopicInstructions(topic.id, e.target.value)}
          />
        )}
      </div>
      <div className="min-h-0 flex-1">
        <TopicChatView topic={topic} />
      </div>
    </div>
  );
}

/** NOMINAL DATA right-side view (§18/§20) — AI-assisted, with a Chat | Agent mode switch. */
function NominalDataView() {
  const [mode, setMode] = useState<'chat' | 'agent'>('chat');
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-1 border-b border-(--border-subtle) px-2 py-1.5">
        {(['chat', 'agent'] as const).map((m) => (
          <button
            key={m}
            className={`rounded px-2 py-1 text-[10px] capitalize ${
              mode === m ? 'bg-(--selection-background) text-ink' : 'text-ink-3 hover:text-ink-2'
            }`}
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
          >
            {m}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {mode === 'chat' ? (
          <NominalDataChatView />
        ) : (
          <div className="p-2">
            <Pending icon={<MessageSquare size={13} />}>
              Agent mode (scope, plan, structured operations, diff, approval, undo) is a follow-up.
            </Pending>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="p-3 text-[11px] text-ink-3">{children}</p>;
}

/**
 * Honest placeholder. §22/§30 forbid presenting non-functional UI as working,
 * so unbuilt surfaces say what they are and which task delivers them rather
 * than rendering a dead composer.
 */
function Pending({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded border border-dashed border-(--border-default) p-2.5 text-[11px] text-ink-3">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span>{children}</span>
    </div>
  );
}
