import { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import type { ChatStreamStatus } from '../useWorkspaceStore';
import type { DataProposal, ProposalMessageContent } from '../data/nominalDataChat';
import type { ChatMessage } from '../schema';

/**
 * Nominal Data Chat (brief §19) — always grounded in the current Nominal
 * Data snapshot (that is the point of this surface), with Global Knowledge
 * as an optional addition via the same GK checkbox pattern as Topic Chat.
 *
 * "The chat cannot overwrite data automatically": a propose-mode turn never
 * writes a value itself — it renders a Field/Current/Proposed/Source/
 * Confidence card per field with Reject/Edit/Apply, and only clicking Apply
 * (applyDataProposal in the store) ever calls setFieldValue.
 */
const MODELS = [
  { value: 'claude-sonnet-5', label: 'Sonnet 5' },
  { value: 'claude-haiku-4-5', label: 'Haiku 4.5' },
  { value: 'claude-opus-4-8', label: 'Opus 4.8' },
];

function modelLabel(provenance: unknown): string {
  if (typeof provenance === 'object' && provenance !== null && 'model' in provenance) {
    const model = (provenance as { model: unknown }).model;
    if (typeof model === 'string' && model.trim() !== '') return model;
  }
  return 'assistant';
}

export function NominalDataChatView() {
  const project = useWorkspaceStore((s) => s.projects[s.activeProjectId]);
  const messagesMap = useWorkspaceStore((s) => s.messages);
  const chatStreamState = useWorkspaceStore((s) => s.chatStreamState);
  const knowledgeSources = useWorkspaceStore((s) => s.knowledgeSources);
  const sendNominalDataChatMessage = useWorkspaceStore((s) => s.sendNominalDataChatMessage);
  const regenerateNominalDataChatMessage = useWorkspaceStore((s) => s.regenerateNominalDataChatMessage);
  const cancelTopicMessage = useWorkspaceStore((s) => s.cancelTopicMessage);
  const applyDataProposal = useWorkspaceStore((s) => s.applyDataProposal);
  const rejectDataProposal = useWorkspaceStore((s) => s.rejectDataProposal);
  const setDataProposalValue = useWorkspaceStore((s) => s.setDataProposalValue);

  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('claude-sonnet-5');
  const [proposeMode, setProposeMode] = useState(false);
  const [useGlobalKnowledge, setUseGlobalKnowledge] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const messages = Object.values(messagesMap)
    .filter((m) => m.scopeType === 'nominal-data' && m.scopeId === project?.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const anyStreaming = messages.some((m) => {
    const status = chatStreamState[m.id]?.status;
    return status === 'pending' || status === 'streaming';
  });

  const enabledGlobalSources = (project?.globalKnowledgeSourceIds ?? [])
    .map((id) => knowledgeSources[id])
    .filter((s): s is NonNullable<typeof s> => s !== undefined && s.enabled);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, chatStreamState]);

  if (!project) return null;

  const submit = () => {
    const trimmed = prompt.trim();
    if (trimmed === '' || anyStreaming) return;
    sendNominalDataChatMessage(trimmed, model, proposeMode, useGlobalKnowledge);
    setPrompt('');
  };

  return (
    <div className="flex h-full flex-col">
      <div ref={scrollRef} className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2.5">
        {messages.length === 0 ? (
          <p className="p-2 text-[11px] text-ink-3">
            Ask about this project's Nominal Data — missing fields, contradictions, phase comparisons — or
            turn on Propose to have it draft field updates for you to review.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {messages.map((message) => (
              <MessageBlock
                key={message.id}
                message={message}
                stream={chatStreamState[message.id]}
                onRegenerate={() => regenerateNominalDataChatMessage(message.id)}
                onCancel={() => cancelTopicMessage(message.id)}
                onApply={(i) => applyDataProposal(message.id, i)}
                onReject={(i) => rejectDataProposal(message.id, i)}
                onEditValue={(i, value) => setDataProposalValue(message.id, i, value)}
              />
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-(--border-subtle) p-2">
        <div className="rounded-lg border border-(--border-default) bg-(--input-background) p-2">
          <textarea
            className="min-h-[64px] w-full resize-none bg-transparent text-[11.5px] text-ink outline-none placeholder:text-ink-4"
            placeholder={proposeMode ? 'Describe what data to fill or correct…' : 'Ask Nominal Data Chat… (Ctrl/Cmd+Enter to send)'}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="mt-1 flex items-center gap-1.5">
            <button
              className="icon-btn !p-1"
              title={proposeMode ? 'Proposing field updates — click to switch back to plain Q&A' : 'Propose field updates instead of a plain answer'}
              aria-pressed={proposeMode}
              onClick={() => setProposeMode((v) => !v)}
            >
              <Sparkles size={13} />
            </button>
            <label
              className="flex items-center gap-1 text-[10px] text-ink-3"
              title={
                enabledGlobalSources.length === 0
                  ? 'No Global Knowledge sources yet — add some from the project menu'
                  : `Includes: ${enabledGlobalSources.map((s) => s.name || s.reference).join(', ')}`
              }
            >
              <input
                type="checkbox"
                checked={useGlobalKnowledge}
                disabled={enabledGlobalSources.length === 0}
                onChange={(e) => setUseGlobalKnowledge(e.target.checked)}
              />
              GK
            </label>
            <select
              className="field !w-auto !py-1 !text-[10px]"
              aria-label="Model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              {MODELS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            <button
              className="icon-btn ml-auto !bg-accent !text-white hover:!bg-(--accent-hover) disabled:!bg-(--border-default) disabled:!text-ink-4"
              title="Send"
              disabled={prompt.trim() === '' || anyStreaming}
              onClick={submit}
            >
              <Send size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MessageBlock({
  message,
  stream,
  onRegenerate,
  onCancel,
  onApply,
  onReject,
  onEditValue,
}: {
  message: ChatMessage;
  stream: ChatStreamStatus | undefined;
  onRegenerate: () => void;
  onCancel: () => void;
  onApply: (proposalIndex: number) => void;
  onReject: (proposalIndex: number) => void;
  onEditValue: (proposalIndex: number, value: string) => void;
}) {
  const isBusy = stream?.status === 'pending' || stream?.status === 'streaming';
  const isError = stream?.status === 'error';
  const isProposal = !isBusy && !isError && message.contentType === 'proposal';
  const liveText = isBusy ? (stream?.text ?? '') : typeof message.content === 'string' ? message.content : '';

  if (message.role === 'user') {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="label">You</span>
        <p className="text-[11.5px] whitespace-pre-wrap text-ink">
          {typeof message.content === 'string' ? message.content : ''}
        </p>
      </div>
    );
  }

  return (
    <div className="group flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <span className="label">{modelLabel(message.provenance)}</span>
        {isBusy && <span className="font-mono text-[9px] text-accent">generating…</span>}
        {isError && <span className="font-mono text-[9px] text-(--danger)">error</span>}
      </div>

      {isError ? (
        <p className="text-[11px] text-(--danger)">{stream?.error}</p>
      ) : isProposal ? (
        <ProposalList content={message.content as ProposalMessageContent} onApply={onApply} onReject={onReject} onEditValue={onEditValue} />
      ) : (
        <p className="text-[11.5px] leading-relaxed whitespace-pre-wrap text-ink">
          {liveText === '' && isBusy ? '…' : liveText}
        </p>
      )}

      <div className="flex items-center gap-2 text-[10px] text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        {isBusy ? (
          <button className="hover:text-ink" onClick={onCancel}>
            Stop
          </button>
        ) : (
          <button className="hover:text-ink" onClick={onRegenerate}>
            Regenerate
          </button>
        )}
      </div>
    </div>
  );
}

/** One card per proposed field — Field / Current / Proposed / Source / Confidence, then Reject / Edit / Apply (§19). */
function ProposalList({
  content,
  onApply,
  onReject,
  onEditValue,
}: {
  content: ProposalMessageContent;
  onApply: (i: number) => void;
  onReject: (i: number) => void;
  onEditValue: (i: number, value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {content.proposals.map((proposal, i) => (
        <ProposalCard key={i} proposal={proposal} onApply={() => onApply(i)} onReject={() => onReject(i)} onEditValue={(v) => onEditValue(i, v)} />
      ))}
    </div>
  );
}

function ProposalCard({
  proposal,
  onApply,
  onReject,
  onEditValue,
}: {
  proposal: DataProposal;
  onApply: () => void;
  onReject: () => void;
  onEditValue: (value: string) => void;
}) {
  const decided = proposal.applied === true || proposal.rejected === true;
  return (
    <div className={`rounded border border-(--border-subtle) p-2 text-[11px] ${decided ? 'opacity-60' : ''}`}>
      <div className="font-medium text-ink">{proposal.key}</div>
      <div className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-ink-2">
        <span className="label">Current</span>
        <span>{proposal.currentValue?.trim() || 'Empty'}</span>
        <span className="label">Proposed</span>
        <input
          className="field !w-auto !py-0.5 !text-[11px]"
          value={proposal.proposedValue}
          disabled={decided}
          onChange={(e) => onEditValue(e.target.value)}
        />
        {proposal.source && (
          <>
            <span className="label">Source</span>
            <span>{proposal.source}</span>
          </>
        )}
        {proposal.confidence && (
          <>
            <span className="label">Confidence</span>
            <span>{proposal.confidence}</span>
          </>
        )}
      </div>
      {proposal.applied ? (
        <p className="mt-1.5 text-[10px] text-(--success)">Applied.</p>
      ) : proposal.rejected ? (
        <p className="mt-1.5 text-[10px] text-ink-4">Rejected.</p>
      ) : (
        <div className="mt-1.5 flex gap-2">
          <button className="flex items-center gap-1 text-accent hover:text-(--accent-hover)" onClick={onApply}>
            <Check size={11} /> Apply
          </button>
          <button className="flex items-center gap-1 text-ink-3 hover:text-ink" onClick={onReject}>
            <X size={11} /> Reject
          </button>
          <span className="flex items-center gap-1 text-ink-4" title="Edit the proposed value above, then Apply">
            <RotateCcw size={11} /> Edit above
          </span>
        </div>
      )}
    </div>
  );
}
