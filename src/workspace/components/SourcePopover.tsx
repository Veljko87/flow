import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { useEscapeToClose } from '../useEscapeToClose';
import { traceField } from '../data/resolve';
import type { EffectiveValue, ScopeChain } from '../data/resolve';
import { currentSource } from '../data/types';
import type { FieldDefinition, FieldValue, ScopedFieldValue, ValueSource, ValueStatus } from '../data/types';

/**
 * The source affordance and its popover (Nominal Data brief §2.1). One button
 * per row opens a popover whose body depends on the value's current source
 * kind — manual / ai_extraction / computed / imported / dynamic — plus, when
 * the resolved value is inherited from a broader scope, the inheritance path
 * ahead of it (brief: "`inherited` → inheritance path").
 */

const SCOPE_LABEL: Record<string, string> = {
  organization: 'Organization',
  project: 'Project',
  phase: 'Phase',
  document: 'Document',
};

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** Restrained and monochrome by default; colour only for conflicted/stale (§26). */
export function StatusBadge({ status }: { status: ValueStatus }) {
  const variant = status === 'conflicted' ? 'badge-danger' : status === 'stale' ? 'badge-warning' : '';
  return <span className={`badge ${variant}`}>{status.replace('_', ' ')}</span>;
}

export function SourceButton({
  definition,
  value,
  effective,
  candidates,
  chain,
  onCorrect,
}: {
  definition: FieldDefinition;
  value: ScopedFieldValue | undefined;
  effective: EffectiveValue;
  candidates: readonly ScopedFieldValue[];
  chain: ScopeChain;
  onCorrect: (next: FieldValue) => void;
}) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const confirmFieldValue = useWorkspaceStore((s) => s.confirmFieldValue);
  const approveFieldValue = useWorkspaceStore((s) => s.approveFieldValue);
  const revokeFieldApproval = useWorkspaceStore((s) => s.revokeFieldApproval);
  useEscapeToClose(() => setPos(null), pos !== null);

  const POPOVER_WIDTH = 288;

  const toggle = () => {
    if (pos !== null) {
      setPos(null);
      return;
    }
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    // Every row lives inside panels with `overflow-hidden`/`overflow-y-auto`
    // ancestors, which would clip a plain `position: absolute` popover — it
    // has to escape via a portal and be positioned from the trigger's own
    // viewport rect instead of relying on CSS containment.
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - POPOVER_WIDTH - 8);
    setPos({ top: rect.bottom + 4, left });
  };

  return (
    <div className="relative shrink-0">
      <button
        ref={btnRef}
        className="icon-btn !p-0.5"
        title="Source"
        aria-haspopup="dialog"
        aria-expanded={pos !== null}
        onClick={toggle}
      >
        <Info size={11} />
      </button>
      {pos !== null &&
        createPortal(
          <>
            <div className="fixed inset-0 z-40" onClick={() => setPos(null)} />
            <div
              role="dialog"
              aria-label="Value source"
              className="panel fixed z-50 p-2.5"
              style={{ top: pos.top, left: pos.left, width: POPOVER_WIDTH, boxShadow: 'var(--shadow-overlay)' }}
            >
              {!value ? (
                <p className="text-[11px] text-ink-3">No value recorded yet.</p>
              ) : (
                <SourceBody
                  definition={definition}
                  value={value}
                  effective={effective}
                  candidates={candidates}
                  chain={chain}
                  onCorrect={(next) => {
                    onCorrect(next);
                    setPos(null);
                  }}
                  onConfirm={() => confirmFieldValue(value.id)}
                  onApprove={() => {
                    const note = window.prompt('Approval note (optional):');
                    approveFieldValue(value.id, note && note.trim() !== '' ? note : undefined);
                  }}
                  onRevoke={() => revokeFieldApproval(value.id)}
                />
              )}
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}

function correctedValue(valueType: FieldDefinition['valueType'], raw: string): FieldValue {
  if (valueType === 'number') return { type: 'number', number: Number(raw) };
  if (valueType === 'date') return { type: 'date', date: raw.trim() };
  return { type: 'text', text: raw };
}

function SourceBody({
  definition,
  value,
  effective,
  candidates,
  chain,
  onCorrect,
  onConfirm,
  onApprove,
  onRevoke,
}: {
  definition: FieldDefinition;
  value: ScopedFieldValue;
  effective: EffectiveValue;
  candidates: readonly ScopedFieldValue[];
  chain: ScopeChain;
  onCorrect: (next: FieldValue) => void;
  onConfirm: () => void;
  onApprove: () => void;
  onRevoke: () => void;
}) {
  const source = currentSource(value);

  return (
    <div className="flex flex-col gap-2 text-[11px] text-ink-2">
      {effective.inherited && <InheritancePath definition={definition} candidates={candidates} chain={chain} />}

      {source.kind === 'manual' && (
        <div>
          <div>
            Entered by {source.enteredByUserId}, {formatDateTime(source.enteredAt)}
            {source.verification ? ' (confirmation)' : ''}
          </div>
          <HistoryList history={value.sourceHistory} />
        </div>
      )}

      {source.kind === 'ai_extraction' && (
        <div className="flex flex-col gap-1.5">
          <div className="font-medium text-ink">
            {source.documentName}
            {source.pageNumber !== undefined ? `, p. ${source.pageNumber}` : ''}
          </div>
          <blockquote className="border-l-2 border-(--border-default) pl-2 text-ink-3 italic">
            &ldquo;{source.rawSnippet}&rdquo;
          </blockquote>
          {source.confidence !== undefined && (
            <div className="text-[10px] text-ink-3">Confidence: {Math.round(source.confidence * 100)}%</div>
          )}
          <button
            className="w-fit text-left text-[10px] text-ink-4"
            disabled
            title="Opens once document asset storage lands (commit 5)"
          >
            View in document →
          </button>
          <div className="flex gap-1.5 pt-1">
            <button className="field !w-auto !py-1 !text-[10px] hover:!border-(--accent)" onClick={onConfirm}>
              Confirm value
            </button>
            <button
              className="field !w-auto !py-1 !text-[10px] hover:!border-(--accent)"
              onClick={() => {
                const next = window.prompt('Correct value:', effective.text);
                if (next !== null) onCorrect(correctedValue(definition.valueType, next));
              }}
            >
              Correct value
            </button>
          </div>
        </div>
      )}

      {source.kind === 'computed' && (
        <div>
          <div className="font-mono text-[10px] text-ink">{source.formula}</div>
          <div className="text-[10px] text-ink-3">Inputs: {source.inputFieldIds.join(', ') || '—'}</div>
        </div>
      )}

      {source.kind === 'inherited' && (
        <div className="text-[10px] text-ink-3">Inherited from {SCOPE_LABEL[source.fromScopeType]}.</div>
      )}

      {source.kind === 'imported' && (
        <div className="text-[10px] text-ink-3">
          Imported from pack {source.packId} v{source.packVersion}.
        </div>
      )}

      {source.kind === 'dynamic' && <div className="font-mono text-[10px] text-ink">{source.expression}</div>}

      <div className="flex items-center justify-between border-t border-(--border-subtle) pt-2">
        <StatusBadge status={effective.status} />
        {value.approval.state === 'approved' ? (
          <button className="text-[10px] text-ink-3 hover:text-(--danger)" onClick={onRevoke}>
            Revoke approval
          </button>
        ) : (
          <button className="text-[10px] text-accent hover:text-(--accent-hover)" onClick={onApprove}>
            Approve
          </button>
        )}
      </div>
      {value.approval.state === 'approved' && value.approval.note && (
        <div className="text-[10px] text-ink-3">Note: {value.approval.note}</div>
      )}
    </div>
  );
}

function HistoryList({ history }: { history: readonly ValueSource[] }) {
  if (history.length <= 1) return null;
  return (
    <div className="mt-1 flex flex-col gap-0.5 border-t border-(--border-subtle) pt-1 text-[10px] text-ink-3">
      <span className="label !text-[9px]">History</span>
      {history.map((s, i) => (
        <div key={i}>
          {s.kind}
          {s.kind === 'manual' && ` — ${formatDateTime(s.enteredAt)}`}
          {s.kind === 'ai_extraction' && ` — ${formatDateTime(s.extractedAt)}`}
        </div>
      ))}
    </div>
  );
}

function InheritancePath({
  definition,
  candidates,
  chain,
}: {
  definition: FieldDefinition;
  candidates: readonly ScopedFieldValue[];
  chain: ScopeChain;
}) {
  const trace = traceField(definition, candidates, chain);
  return (
    <div className="flex flex-col gap-0.5 border-b border-(--border-subtle) pb-2">
      <span className="label !text-[9px]">Inheritance path</span>
      {trace.candidates.map((c, i) => (
        <div key={c.valueId} className={i === trace.winnerIndex ? 'font-medium text-ink' : 'text-ink-4'}>
          {SCOPE_LABEL[c.scopeType]}: {c.text}
        </div>
      ))}
    </div>
  );
}
