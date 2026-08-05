import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Pencil, Play, Plus, PowerOff, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import type { ChatStreamStatus } from '../useWorkspaceStore';
import { useEscapeToClose } from '../useEscapeToClose';
import type { RuleExecutableDefinition, RuleProposalMessageContent } from '../data/ruleChat';
import type { ChatMessage, Rule } from '../schema';

/**
 * Rule Chat (brief §14) — a compact contextual popover reached via each
 * Nominal Data row's "Add Rule" action (hover/focus revealed, same affordance
 * pattern as the row's Source popover). Shows the field's existing rules
 * (test/apply/enable/disable/edit/delete) plus a small composer for
 * describing a new one; a proposal only becomes an active rule on explicit
 * Confirm, and a saved rule only ever writes the field's value on explicit
 * Apply — never automatically, per §14's "never silently overwrite Nominal
 * Data."
 */
const MODELS = [
  { value: 'claude-sonnet-5', label: 'Sonnet 5' },
  { value: 'claude-haiku-4-5', label: 'Haiku 4.5' },
  { value: 'claude-opus-4-8', label: 'Opus 4.8' },
];

export function RuleButton({ fieldId, fieldKey, currentValueText }: { fieldId: string; fieldKey: string; currentValueText: string }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const rules = useWorkspaceStore((s) => s.rules);
  const ruleCount = Object.values(rules).filter((r) => r.fieldId === fieldId).length;
  useEscapeToClose(() => setPos(null), pos !== null);

  const POPOVER_WIDTH = 340;

  const toggle = () => {
    if (pos !== null) {
      setPos(null);
      return;
    }
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - POPOVER_WIDTH - 8);
    setPos({ top: rect.bottom + 4, left });
  };

  return (
    <div className="row-action relative shrink-0">
      <button
        ref={btnRef}
        className="icon-btn !p-0.5"
        title={ruleCount > 0 ? `Rules (${ruleCount})` : 'Add Rule'}
        aria-haspopup="dialog"
        aria-expanded={pos !== null}
        onClick={toggle}
      >
        <Plus size={11} />
        {ruleCount > 0 && <span className="ml-0.5 font-mono text-[8px] text-ink-3">{ruleCount}</span>}
      </button>
      {pos !== null &&
        createPortal(
          <>
            <div className="fixed inset-0 z-40" onClick={() => setPos(null)} />
            <div
              role="dialog"
              aria-label={`Rules for ${fieldKey}`}
              className="panel fixed z-50 flex max-h-[70vh] flex-col p-2.5"
              style={{ top: pos.top, left: pos.left, width: POPOVER_WIDTH, boxShadow: 'var(--shadow-overlay)' }}
            >
              <RulePopoverBody fieldId={fieldId} fieldKey={fieldKey} currentValueText={currentValueText} onClose={() => setPos(null)} />
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}

function RulePopoverBody({
  fieldId,
  fieldKey,
  currentValueText,
  onClose,
}: {
  fieldId: string;
  fieldKey: string;
  currentValueText: string;
  onClose: () => void;
}) {
  const project = useWorkspaceStore((s) => s.projects[s.activeProjectId]);
  const messagesMap = useWorkspaceStore((s) => s.messages);
  const chatStreamState = useWorkspaceStore((s) => s.chatStreamState);
  const rulesMap = useWorkspaceStore((s) => s.rules);
  const knowledgeSources = useWorkspaceStore((s) => s.knowledgeSources);
  const sendRuleChatMessage = useWorkspaceStore((s) => s.sendRuleChatMessage);
  const regenerateRuleChatMessage = useWorkspaceStore((s) => s.regenerateRuleChatMessage);
  const cancelTopicMessage = useWorkspaceStore((s) => s.cancelTopicMessage);
  const confirmRuleProposal = useWorkspaceStore((s) => s.confirmRuleProposal);
  const testRule = useWorkspaceStore((s) => s.testRule);
  const applyRuleValue = useWorkspaceStore((s) => s.applyRuleValue);
  const toggleRuleEnabled = useWorkspaceStore((s) => s.toggleRuleEnabled);
  const deleteRule = useWorkspaceStore((s) => s.deleteRule);
  const setRuleExpression = useWorkspaceStore((s) => s.setRuleExpression);

  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('claude-sonnet-5');
  const [useGlobalKnowledge, setUseGlobalKnowledge] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const rules = Object.values(rulesMap).filter((r) => r.fieldId === fieldId);
  const messages = Object.values(messagesMap)
    .filter((m) => m.scopeType === 'rule' && m.scopeId === fieldId)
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

  const submit = () => {
    const trimmed = prompt.trim();
    if (trimmed === '' || anyStreaming) return;
    sendRuleChatMessage(fieldId, trimmed, model, useGlobalKnowledge);
    setPrompt('');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-start justify-between gap-2 border-b border-(--border-subtle) pb-1.5">
        <div className="min-w-0">
          <div className="truncate text-[11.5px] font-medium text-ink">{fieldKey}</div>
          <div className="truncate text-[10px] text-ink-3">Current: {currentValueText || '—'}</div>
        </div>
        <button className="icon-btn !p-0.5 shrink-0" title="Close" onClick={onClose}>
          <X size={11} />
        </button>
      </div>

      {rules.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="label">Rules</span>
          {rules.map((rule) => (
            <RuleCard
              key={rule.id}
              rule={rule}
              onTest={() => testRule(rule.id)}
              onApply={() => applyRuleValue(rule.id)}
              onToggleEnabled={() => toggleRuleEnabled(rule.id)}
              onDelete={() => deleteRule(rule.id)}
              onEdit={(expression) => setRuleExpression(rule.id, expression)}
            />
          ))}
        </div>
      )}

      <div ref={scrollRef} className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          <p className="text-[10.5px] text-ink-3">Describe a rule in plain language — e.g. "always double the gross area".</p>
        ) : (
          <div className="flex flex-col gap-2">
            {messages.map((message) => (
              <RuleMessageBlock
                key={message.id}
                message={message}
                stream={chatStreamState[message.id]}
                onRegenerate={() => regenerateRuleChatMessage(message.id)}
                onCancel={() => cancelTopicMessage(message.id)}
                onConfirm={() => confirmRuleProposal(message.id)}
              />
            ))}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-(--border-default) bg-(--input-background) p-1.5">
        <textarea
          className="min-h-[44px] w-full resize-none bg-transparent text-[11px] text-ink outline-none placeholder:text-ink-4"
          placeholder="Describe the rule…"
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
          <label
            className="flex items-center gap-1 text-[10px] text-ink-3"
            title={enabledGlobalSources.length === 0 ? 'No Global Knowledge sources yet' : `Includes: ${enabledGlobalSources.map((s) => s.name || s.reference).join(', ')}`}
          >
            <input
              type="checkbox"
              checked={useGlobalKnowledge}
              disabled={enabledGlobalSources.length === 0}
              onChange={(e) => setUseGlobalKnowledge(e.target.checked)}
            />
            GK
          </label>
          <select className="field !w-auto !py-1 !text-[10px]" aria-label="Model" value={model} onChange={(e) => setModel(e.target.value)}>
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
            <Send size={12} />
          </button>
        </div>
      </div>
    </div>
  );
}

function RuleCard({
  rule,
  onTest,
  onApply,
  onToggleEnabled,
  onDelete,
  onEdit,
}: {
  rule: Rule;
  onTest: () => void;
  onApply: () => void;
  onToggleEnabled: () => void;
  onDelete: () => void;
  onEdit: (expression: string) => void;
}) {
  const def = rule.executableDefinition as RuleExecutableDefinition;
  return (
    <div className={`rounded border border-(--border-subtle) p-1.5 text-[10.5px] ${rule.enabled ? '' : 'opacity-50'}`}>
      <div className="flex items-start justify-between gap-1">
        <p className="min-w-0 truncate text-ink" title={rule.sourceInstruction}>
          {rule.sourceInstruction || '(no description)'}
        </p>
        <span className={`shrink-0 badge ${rule.status === 'error' ? 'badge-danger' : ''}`}>{rule.status}</span>
      </div>
      <div className="mt-0.5 truncate font-mono text-[9.5px] text-ink-3" title={def.expression}>
        = {def.expression}
      </div>
      {rule.status === 'error' ? (
        <p className="mt-0.5 text-(--danger)">{rule.error}</p>
      ) : rule.lastResult !== undefined ? (
        <p className="mt-0.5 text-ink-2">→ {String(rule.lastResult)}</p>
      ) : null}
      <div className="mt-1 flex items-center gap-2">
        <button className="flex items-center gap-0.5 text-ink-3 hover:text-ink" title="Test against current values" onClick={onTest}>
          <Play size={10} /> Test
        </button>
        <button className="flex items-center gap-0.5 text-accent hover:text-(--accent-hover)" title="Write this result to the field" onClick={onApply}>
          <Check size={10} /> Apply
        </button>
        <button
          className="flex items-center gap-0.5 text-ink-3 hover:text-ink"
          title="Edit expression"
          onClick={() => {
            const next = window.prompt('Expression:', def.expression);
            if (next !== null && next.trim() !== '') onEdit(next);
          }}
        >
          <Pencil size={10} />
        </button>
        <button className="flex items-center gap-0.5 text-ink-3 hover:text-ink" title={rule.enabled ? 'Disable' : 'Enable'} onClick={onToggleEnabled}>
          <PowerOff size={10} />
        </button>
        <button
          className="ml-auto flex items-center gap-0.5 text-ink-3 hover:text-(--danger)"
          title="Delete rule"
          onClick={() => {
            if (window.confirm('Delete this rule?')) onDelete();
          }}
        >
          <Trash2 size={10} />
        </button>
      </div>
    </div>
  );
}

function RuleMessageBlock({
  message,
  stream,
  onRegenerate,
  onCancel,
  onConfirm,
}: {
  message: ChatMessage;
  stream: ChatStreamStatus | undefined;
  onRegenerate: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const isBusy = stream?.status === 'pending' || stream?.status === 'streaming';
  const isError = stream?.status === 'error';
  const isProposal = !isBusy && !isError && message.contentType === 'proposal';
  const liveText = isBusy ? (stream?.text ?? '') : typeof message.content === 'string' ? message.content : '';

  if (message.role === 'user') {
    return <p className="text-[11px] whitespace-pre-wrap text-ink">{typeof message.content === 'string' ? message.content : ''}</p>;
  }

  return (
    <div className="group flex flex-col gap-1">
      {isBusy && <span className="font-mono text-[9px] text-accent">generating…</span>}
      {isError ? (
        <p className="text-[10.5px] text-(--danger)">{stream?.error}</p>
      ) : isProposal ? (
        <RuleProposalCard content={message.content as RuleProposalMessageContent} onConfirm={onConfirm} />
      ) : (
        <p className="text-[11px] leading-relaxed whitespace-pre-wrap text-ink">{liveText === '' && isBusy ? '…' : liveText}</p>
      )}
      <div className="flex items-center gap-2 text-[10px] text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        {isBusy ? (
          <button className="hover:text-ink" onClick={onCancel}>
            Stop
          </button>
        ) : (
          <button className="flex items-center gap-0.5 hover:text-ink" onClick={onRegenerate}>
            <RotateCcw size={10} /> Regenerate
          </button>
        )}
      </div>
    </div>
  );
}

function RuleProposalCard({ content, onConfirm }: { content: RuleProposalMessageContent; onConfirm: () => void }) {
  return (
    <div className="rounded border border-(--border-subtle) p-1.5 text-[10.5px]">
      <p className="text-ink">{content.explanation}</p>
      <div className="mt-1 font-mono text-[9.5px] text-ink-2">= {content.expression}</div>
      {content.usesFieldKeys.length > 0 && <div className="mt-0.5 text-[9.5px] text-ink-3">Uses: {content.usesFieldKeys.join(', ')}</div>}
      {content.testResult.ok ? (
        <div className="mt-0.5 text-(--success)">Test: → {content.testResult.value}</div>
      ) : (
        <div className="mt-0.5 text-(--danger)">Test failed: {content.testResult.error}</div>
      )}
      {content.confirmed ? (
        <p className="mt-1 text-ink-4">Saved as a rule.</p>
      ) : (
        <button
          className="mt-1 flex items-center gap-1 text-accent hover:text-(--accent-hover) disabled:cursor-default disabled:text-ink-4"
          disabled={!content.testResult.ok}
          title={content.testResult.ok ? 'Save as an active rule' : 'Cannot confirm — the test failed'}
          onClick={onConfirm}
        >
          <Check size={11} /> Confirm rule
        </button>
      )}
    </div>
  );
}
