import { useState } from 'react';
import { AlertTriangle, Check, Plus, RotateCcw, Undo2, X } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import type { AgentRunTargetScope } from '../useWorkspaceStore';
import type { AgentScope } from '../data/agent';
import { describeOperation } from '../data/agentOps';
import type { AgentOperation, RejectedOperation } from '../data/agentOps';
import type { AgentRun } from '../schema';

/**
 * Agent mode (brief §20): scope → Topics → knowledge → instruction → plan
 * (approve) → operations (diff) → apply (undo). Each stage is its own
 * Claude call — the Agent never edits while reasoning, and every operation
 * shown in the diff has already passed Zod validation (`agentOps.ts`) before
 * it ever reaches this view.
 */
const MODELS = [
  { value: 'claude-sonnet-5', label: 'Sonnet 5' },
  { value: 'claude-haiku-4-5', label: 'Haiku 4.5' },
  { value: 'claude-opus-4-8', label: 'Opus 4.8' },
];

export function AgentView() {
  const project = useWorkspaceStore((s) => s.projects[s.activeProjectId]);
  const documents = useWorkspaceStore((s) => s.documents);
  const topics = useWorkspaceStore((s) => s.topics);
  const agentRuns = useWorkspaceStore((s) => s.agentRuns);
  const knowledgeSources = useWorkspaceStore((s) => s.knowledgeSources);
  const startAgentRun = useWorkspaceStore((s) => s.startAgentRun);

  const [composing, setComposing] = useState(false);

  if (!project) return null;

  const runs = Object.values(agentRuns)
    .filter((r) => r.projectId === project.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const enabledGlobalSources = project.globalKnowledgeSourceIds
    .map((id) => knowledgeSources[id])
    .filter((s): s is NonNullable<typeof s> => s !== undefined && s.enabled);

  return (
    <div className="thin-scroll flex h-full flex-col gap-2 overflow-y-auto p-2.5">
      {composing ? (
        <ComposeAgentRun
          project={project}
          documents={documents}
          topics={topics}
          enabledGlobalSourceCount={enabledGlobalSources.length}
          onCancel={() => setComposing(false)}
          onSubmit={(input) => {
            startAgentRun(input);
            setComposing(false);
          }}
        />
      ) : (
        <button
          className="flex items-center justify-center gap-1 rounded border border-dashed border-(--border-default) py-2 text-[11px] text-ink-2 hover:border-(--accent) hover:text-accent"
          onClick={() => setComposing(true)}
        >
          <Plus size={12} /> New agent run
        </button>
      )}

      {runs.length === 0 && !composing ? (
        <p className="p-2 text-[11px] text-ink-3">
          The Agent reviews Nominal Data, selected Topics, and knowledge, then proposes filling or updating a
          document or the whole phase — as a reviewable plan and diff, never a direct edit.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {runs.map((run) => (
            <AgentRunCard key={run.id} run={run} documents={documents} />
          ))}
        </div>
      )}
    </div>
  );
}

type ComposeInput = {
  scope: AgentScope;
  documentIds: string[];
  topicIds: string[];
  useGlobalKnowledge: boolean;
  instruction: string;
  model: string;
};

function ComposeAgentRun({
  project,
  documents,
  topics,
  enabledGlobalSourceCount,
  onCancel,
  onSubmit,
}: {
  project: { activePhaseId: string; activeDocumentId: string };
  documents: Record<string, { id: string; name: string; phaseId: string; order: number }>;
  topics: Record<string, { id: string; name: string; documentIds: string[] }>;
  enabledGlobalSourceCount: number;
  onCancel: () => void;
  onSubmit: (input: ComposeInput) => void;
}) {
  const [scope, setScope] = useState<AgentScope>('active-document');
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [useGlobalKnowledge, setUseGlobalKnowledge] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [model, setModel] = useState('claude-sonnet-5');

  const phaseDocuments = Object.values(documents)
    .filter((d) => d.phaseId === project.activePhaseId)
    .sort((a, b) => a.order - b.order);

  const documentIds =
    scope === 'active-document'
      ? [project.activeDocumentId]
      : scope === 'phase'
        ? phaseDocuments.map((d) => d.id)
        : selectedDocumentIds;

  const availableTopics = Object.values(topics).filter((t) => t.documentIds.some((id) => documentIds.includes(id)));

  const canSubmit = instruction.trim() !== '' && documentIds.length > 0;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-(--border-default) bg-(--input-background) p-2.5">
      <div>
        <span className="label mb-1 block">Scope</span>
        <div className="flex gap-1">
          {(
            [
              { value: 'active-document', label: 'Active document' },
              { value: 'selected-documents', label: 'Selected documents' },
              { value: 'phase', label: 'Entire phase' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              className={`rounded px-1.5 py-1 text-[10px] ${scope === opt.value ? 'bg-(--selection-background) text-ink' : 'text-ink-3 hover:text-ink-2'}`}
              aria-pressed={scope === opt.value}
              onClick={() => setScope(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {scope === 'selected-documents' && (
        <div>
          <span className="label mb-1 block">Documents</span>
          <div className="flex flex-col gap-0.5">
            {phaseDocuments.map((d) => (
              <label key={d.id} className="flex items-center gap-1.5 text-[11px] text-ink-2">
                <input
                  type="checkbox"
                  checked={selectedDocumentIds.includes(d.id)}
                  onChange={(e) =>
                    setSelectedDocumentIds((prev) => (e.target.checked ? [...prev, d.id] : prev.filter((id) => id !== d.id)))
                  }
                />
                {d.name}
              </label>
            ))}
          </div>
        </div>
      )}

      {availableTopics.length > 0 && (
        <div>
          <span className="label mb-1 block">Topics</span>
          <div className="flex flex-col gap-0.5">
            {availableTopics.map((t) => (
              <label key={t.id} className="flex items-center gap-1.5 text-[11px] text-ink-2">
                <input
                  type="checkbox"
                  checked={selectedTopicIds.includes(t.id)}
                  onChange={(e) =>
                    setSelectedTopicIds((prev) => (e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)))
                  }
                />
                {t.name}
              </label>
            ))}
          </div>
        </div>
      )}

      <label
        className="flex items-center gap-1.5 text-[10px] text-ink-3"
        title={enabledGlobalSourceCount === 0 ? 'No Global Knowledge sources yet' : `${enabledGlobalSourceCount} enabled source(s)`}
      >
        <input
          type="checkbox"
          checked={useGlobalKnowledge}
          disabled={enabledGlobalSourceCount === 0}
          onChange={(e) => setUseGlobalKnowledge(e.target.checked)}
        />
        Use Global Knowledge
      </label>

      <textarea
        className="min-h-[64px] w-full resize-none rounded border border-(--border-subtle) bg-transparent p-1.5 text-[11.5px] text-ink outline-none placeholder:text-ink-4"
        placeholder="What should the Agent do? e.g. Fill missing Nominal Data from the selected Topics and draft the introduction section."
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
      />

      <div className="flex items-center gap-1.5">
        <select className="field !w-auto !py-1 !text-[10px]" aria-label="Model" value={model} onChange={(e) => setModel(e.target.value)}>
          {MODELS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <button className="ml-auto rounded px-2 py-1 text-[10px] text-ink-3 hover:text-ink" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="rounded bg-accent px-2.5 py-1 text-[10px] text-white hover:bg-(--accent-hover) disabled:bg-(--border-default) disabled:text-ink-4"
          disabled={!canSubmit}
          onClick={() => onSubmit({ scope, documentIds, topicIds: selectedTopicIds, useGlobalKnowledge, instruction, model })}
        >
          Generate plan
        </button>
      </div>
    </div>
  );
}

function documentName(documents: Record<string, { name: string }>, id: string): string {
  return documents[id]?.name ?? id;
}

function AgentRunCard({ run, documents }: { run: AgentRun; documents: Record<string, { id: string; name: string }> }) {
  const approveAgentPlan = useWorkspaceStore((s) => s.approveAgentPlan);
  const regenerateAgentPlan = useWorkspaceStore((s) => s.regenerateAgentPlan);
  const regenerateAgentOperations = useWorkspaceStore((s) => s.regenerateAgentOperations);
  const cancelAgentRun = useWorkspaceStore((s) => s.cancelAgentRun);
  const discardAgentRun = useWorkspaceStore((s) => s.discardAgentRun);
  const applyAgentRun = useWorkspaceStore((s) => s.applyAgentRun);
  const undoAgentRun = useWorkspaceStore((s) => s.undoAgentRun);
  const [model, setModel] = useState('claude-sonnet-5');

  const targetScope = run.targetScope as AgentRunTargetScope | undefined;
  const scopeLabel =
    targetScope?.kind === 'phase'
      ? 'Entire phase'
      : targetScope?.kind === 'selected-documents'
        ? `${targetScope.documentIds.length} selected document(s)`
        : 'Active document';

  const plan = run.plan as { summary: string; steps: string[] } | null;
  const operations = run.proposedOperations as AgentOperation[];
  const rejected = (run.rejectedOperations ?? []) as RejectedOperation[];

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-(--border-subtle) p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11.5px] text-ink">{run.instruction}</p>
          <span className="font-mono text-[9px] text-ink-4">
            {scopeLabel} · {new Date(run.createdAt).toLocaleString()}
          </span>
        </div>
        <ModelPicker value={model} onChange={setModel} />
      </div>

      {(run.status === 'planning' || run.status === 'generating') && (
        <div className="flex items-center gap-2 text-[10.5px] text-accent">
          <span className="font-mono">{run.status === 'planning' ? 'Generating plan…' : 'Generating operations…'}</span>
          <button className="ml-auto text-ink-3 hover:text-ink" onClick={() => cancelAgentRun(run.id)}>
            Cancel
          </button>
        </div>
      )}

      {run.status === 'error' && (
        <div className="flex flex-col gap-1">
          <p className="flex items-start gap-1 text-[11px] text-(--danger)">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {run.error}
          </p>
          <div className="flex gap-2 text-[10px]">
            <button className="flex items-center gap-1 text-accent hover:text-(--accent-hover)" onClick={() => regenerateAgentPlan(run.id, model)}>
              <RotateCcw size={11} /> Retry plan
            </button>
            <button className="flex items-center gap-1 text-ink-3 hover:text-ink" onClick={() => discardAgentRun(run.id)}>
              <X size={11} /> Discard
            </button>
          </div>
        </div>
      )}

      {plan && (run.status === 'awaiting-approval' || run.status === 'generating' || run.status === 'ready' || run.status === 'applied') && (
        <div className="rounded border border-(--border-subtle) p-2 text-[11px]">
          <p className="mb-1 font-medium text-ink">{plan.summary}</p>
          <ol className="list-inside list-decimal text-ink-2">
            {plan.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </div>
      )}

      {run.status === 'awaiting-approval' && (
        <div className="flex gap-2 text-[10px]">
          <button className="flex items-center gap-1 text-accent hover:text-(--accent-hover)" onClick={() => approveAgentPlan(run.id, model)}>
            <Check size={11} /> Approve plan
          </button>
          <button className="flex items-center gap-1 text-ink-3 hover:text-ink" onClick={() => regenerateAgentPlan(run.id, model)}>
            <RotateCcw size={11} /> Regenerate plan
          </button>
          <button className="flex items-center gap-1 text-ink-3 hover:text-ink" onClick={() => discardAgentRun(run.id)}>
            <X size={11} /> Discard
          </button>
        </div>
      )}

      {(run.status === 'ready' || run.status === 'applied') && (
        <div className="flex flex-col gap-1">
          <span className="label">Proposed changes ({operations.length})</span>
          <div className="flex flex-col gap-1">
            {Object.entries(groupByDocument(operations)).map(([documentId, ops]) => (
              <div key={documentId} className="rounded border border-(--border-subtle) p-1.5">
                <p className="mb-0.5 text-[10px] font-medium text-ink-2">
                  {documentId === 'project' ? 'Project-level' : documentName(documents, documentId)}
                </p>
                <ul className="flex flex-col gap-0.5 text-[11px] text-ink">
                  {ops.map((op, i) => (
                    <li key={i}>{describeOperation(op)}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {rejected.length > 0 && (
            <div className="rounded border border-dashed border-(--danger) p-1.5">
              <p className="mb-0.5 flex items-center gap-1 text-[10px] font-medium text-(--danger)">
                <AlertTriangle size={11} /> Rejected ({rejected.length})
              </p>
              <ul className="flex flex-col gap-0.5 text-[10.5px] text-ink-3">
                {rejected.map((r, i) => (
                  <li key={i}>{r.reason}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {run.status === 'ready' && (
        <div className="flex gap-2 text-[10px]">
          <button className="flex items-center gap-1 text-accent hover:text-(--accent-hover)" onClick={() => applyAgentRun(run.id)}>
            <Check size={11} /> Apply
          </button>
          <button className="flex items-center gap-1 text-ink-3 hover:text-ink" onClick={() => regenerateAgentOperations(run.id, model)}>
            <RotateCcw size={11} /> Regenerate operations
          </button>
          <button className="flex items-center gap-1 text-ink-3 hover:text-ink" onClick={() => discardAgentRun(run.id)}>
            <X size={11} /> Discard
          </button>
        </div>
      )}

      {run.status === 'applied' && (
        <p className="flex items-center gap-2 text-[10px]">
          <span className="text-(--success)">Applied.</span>
          {!run.undone && (
            <button className="flex items-center gap-1 text-ink-3 hover:text-ink" onClick={() => undoAgentRun(run.id)}>
              <Undo2 size={11} /> Undo
            </button>
          )}
          {run.undone && <span className="text-ink-4">Undone.</span>}
        </p>
      )}
    </div>
  );
}

function groupByDocument(operations: AgentOperation[]): Record<string, AgentOperation[]> {
  const groups: Record<string, AgentOperation[]> = {};
  for (const op of operations) {
    const key = op.op === 'proposeDataUpdate' ? 'project' : op.documentId;
    (groups[key] ??= []).push(op);
  }
  return groups;
}

function ModelPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <select className="field !w-auto shrink-0 !py-0.5 !text-[9px]" aria-label="Model" value={value} onChange={(e) => onChange(e.target.value)}>
      {MODELS.map((m) => (
        <option key={m.value} value={m.value}>
          {m.label}
        </option>
      ))}
    </select>
  );
}
