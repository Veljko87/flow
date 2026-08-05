import { X } from 'lucide-react';
import { useWorkspaceStore } from '../useWorkspaceStore';
import { useEscapeToClose } from '../useEscapeToClose';
import { fieldLabel, getSections, resolveLabel, sectionLabel } from '../data/sections';
import {
  completenessPercent,
  computeCompleteness,
  computeExportBlockers,
  computeMissingRequiredFields,
  computeSourceBreakdown,
  exportBlockerSummary,
} from '../data/dashboard';
import type { CompletenessMetrics, DataViewFilter } from '../data/dashboard';
import { computeDeadlines, groupDeadlinesByBucket } from '../data/deadlines';
import type { Deadline } from '../data/deadlines';
import type { FieldDefinition } from '../data/types';
import { VALUE_SOURCE_KINDS } from '../data/types';

/**
 * Data Overview (Nominal Data brief §3). A full-width, read-only,
 * navigational view — "it must not become a place to edit values". Every
 * count here hands a `DataViewFilter` back to the caller, which applies it to
 * the DATA sheet and (for a phase-scoped count) switches the active phase,
 * satisfying AC 5 ("every count links to a correctly filtered DATA view").
 */
export function DataOverview({
  onNavigate,
  onClose,
}: {
  onNavigate: (filter: DataViewFilter, phaseId?: string) => void;
  onClose: () => void;
}) {
  const project = useWorkspaceStore((s) => s.projects[s.activeProjectId]);
  const phasesMap = useWorkspaceStore((s) => s.phases);
  const definitionsMap = useWorkspaceStore((s) => s.fieldDefinitions);
  const fieldValues = useWorkspaceStore((s) => s.fieldValues);
  const individualsMap = useWorkspaceStore((s) => s.individuals);
  useEscapeToClose(onClose);

  if (!project) return null;

  const phases = project.phaseIds
    .map((id) => phasesMap[id])
    .filter((p): p is NonNullable<typeof p> => p !== undefined)
    .sort((a, b) => a.order - b.order);

  const definitions = Object.values(definitionsMap);
  const definitionsBySection = new Map<string, FieldDefinition[]>();
  for (const definition of definitions) {
    const list = definitionsBySection.get(definition.sectionKey);
    if (list) list.push(definition);
    else definitionsBySection.set(definition.sectionKey, [definition]);
  }
  const sections = getSections();

  const baseChain = { organizationId: project.organizationId, projectId: project.id };

  const missing = computeMissingRequiredFields(definitions, fieldValues, phases, baseChain);
  const sourceBreakdown = computeSourceBreakdown(fieldValues);
  const blockers = computeExportBlockers(definitionsMap, fieldValues, missing);
  const individuals = Object.values(individualsMap).filter((i) => i.organizationId === project.organizationId);
  const deadlineGroups = groupDeadlinesByBucket(
    computeDeadlines(definitions, fieldValues, phases, baseChain, individuals, new Date()),
  );

  const goTo = (filter: DataViewFilter, phaseId?: string) => {
    onNavigate(filter, phaseId);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-(--workspace-background)">
      <div className="flex shrink-0 items-center gap-2 border-b border-(--border-subtle) bg-(--panel-background) px-4 py-2.5">
        <h1 className="text-[13px] font-semibold text-ink">{resolveLabel('action.dataOverview')}</h1>
        <button className="icon-btn ml-auto" title="Close" onClick={onClose}>
          <X size={14} />
        </button>
      </div>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto flex max-w-4xl flex-col gap-6">
          {/* §3.1 Completeness */}
          <section>
            <h2 className="label mb-2">Completeness</h2>
            <div className="panel overflow-x-auto p-2">
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr>
                    <th className="p-1.5 text-left text-ink-3">Section</th>
                    {phases.map((phase) => (
                      <th key={phase.id} className="p-1.5 text-left font-medium text-ink-2">
                        {phase.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sections.map((section) => {
                    const sectionDefs = definitionsBySection.get(section.key) ?? [];
                    return (
                      <tr key={section.key} className="border-t border-(--border-subtle)">
                        <td className="p-1.5 text-ink-2">{sectionLabel(section.key)}</td>
                        {phases.map((phase) => {
                          const metrics = computeCompleteness(sectionDefs, fieldValues, {
                            ...baseChain,
                            phaseId: phase.id,
                          });
                          return (
                            <td key={phase.id} className="p-1.5">
                              <CompletenessCell
                                metrics={metrics}
                                onOpen={() =>
                                  goTo(
                                    { label: `${sectionLabel(section.key)} · ${phase.name}`, sectionKey: section.key },
                                    phase.id,
                                  )
                                }
                                onOpenStatus={(status, label) =>
                                  goTo({ label: `${sectionLabel(section.key)} · ${phase.name} · ${label}`, sectionKey: section.key, status }, phase.id)
                                }
                              />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                  <tr className="border-t border-(--border-default)">
                    <td className="p-1.5 font-medium text-ink">Overall</td>
                    {phases.map((phase) => {
                      const metrics = computeCompleteness(definitions, fieldValues, { ...baseChain, phaseId: phase.id });
                      return (
                        <td key={phase.id} className="p-1.5 font-medium text-ink">
                          {completenessPercent(metrics)}%
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
              {phases.length === 0 && <p className="p-2 text-ink-3">No phases yet.</p>}
            </div>
          </section>

          {/* §3.2 Missing data */}
          <section>
            <h2 className="label mb-2">Missing data ({missing.length})</h2>
            <div className="panel overflow-hidden">
              {missing.length === 0 ? (
                <p className="p-2.5 text-[11px] text-ink-3">No required fields are missing.</p>
              ) : (
                <div className="flex flex-col divide-y divide-(--border-subtle)">
                  {missing.map(({ definition, phaseId, phaseName }) => (
                    <div key={`${definition.id}:${phaseId}`} className="row !cursor-default justify-between">
                      <span className="min-w-0 flex-1 truncate">{fieldLabel(definition)}</span>
                      <span className="label shrink-0">{sectionLabel(definition.sectionKey)}</span>
                      <span className="label shrink-0">{phaseName}</span>
                      <button
                        className="shrink-0 text-[10px] text-accent hover:text-(--accent-hover)"
                        onClick={() => goTo({ label: fieldLabel(definition), fieldId: definition.id }, phaseId)}
                      >
                        Go to field →
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <p className="border-t border-(--border-subtle) p-2 text-[10px] text-ink-4">
                Which documents depend on each field isn't tracked yet — that needs the document-side live token
                system (brief §13), not yet built.
              </p>
            </div>
          </section>

          {/* §3.3 Deadlines */}
          <section>
            <h2 className="label mb-2">Deadlines</h2>
            <div className="flex flex-col gap-2">
              <DeadlineGroup title="Overdue" items={deadlineGroups.overdue} danger onNavigate={goTo} />
              <DeadlineGroup title="Due within 30 days" items={deadlineGroups.due_soon} danger onNavigate={goTo} />
              <DeadlineGroup title="Upcoming" items={deadlineGroups.upcoming} onNavigate={goTo} />
            </div>
          </section>

          {/* §3.4 Source breakdown */}
          <section>
            <h2 className="label mb-2">Source breakdown</h2>
            <div className="panel flex flex-wrap gap-2 p-2.5">
              {VALUE_SOURCE_KINDS.map((kind) => (
                <button
                  key={kind}
                  className="rounded border border-(--border-subtle) px-2 py-1 text-left text-[11px] hover:border-(--accent)"
                  onClick={() => goTo({ label: `Source: ${kind}`, sourceKind: kind })}
                >
                  <span className="font-mono text-[13px] text-ink">{sourceBreakdown[kind]}</span>{' '}
                  <span className="text-ink-3">{kind.replace('_', ' ')}</span>
                </button>
              ))}
              <button
                className="rounded border border-(--warning) px-2 py-1 text-left text-[11px]"
                onClick={() => goTo({ label: 'AI-extracted, unverified', unverifiedExtractionOnly: true })}
              >
                <span className="font-mono text-[13px] text-(--warning)">{sourceBreakdown.unverifiedExtraction}</span>{' '}
                <span className="text-(--warning)">AI-extracted, unverified</span>
              </button>
            </div>
          </section>

          {/* §3.5 Export readiness */}
          <section>
            <h2 className="label mb-2">Export readiness</h2>
            <div className="panel p-2.5 text-[11px] text-ink-2">
              <p>{exportBlockerSummary(blockers)}</p>
              <p className="mt-1 text-[10px] text-ink-4">
                Full issue aggregation lives in REVIEW mode, which isn't built yet — this line won't duplicate its
                list once it exists.
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function CompletenessCell({
  metrics,
  onOpen,
  onOpenStatus,
}: {
  metrics: CompletenessMetrics;
  onOpen: () => void;
  onOpenStatus: (status: 'conflicted' | 'stale', label: string) => void;
}) {
  const percent = completenessPercent(metrics);
  return (
    <div className="flex flex-col gap-0.5">
      <button className="text-left hover:text-accent" onClick={onOpen} title="Open this section for this phase">
        <span className="font-mono">
          {metrics.requiredFilled}/{metrics.requiredTotal}
        </span>{' '}
        <span className="text-ink-3">({percent}%)</span>
      </button>
      <div className="flex flex-wrap gap-1 text-[9px]">
        {metrics.unapproved > 0 && <span className="badge">{metrics.unapproved} unapproved</span>}
        {metrics.unverifiedExtraction > 0 && <span className="badge">{metrics.unverifiedExtraction} unverified</span>}
        {metrics.conflicted > 0 && (
          <button className="badge badge-danger" onClick={() => onOpenStatus('conflicted', 'conflicted')}>
            {metrics.conflicted} conflicted
          </button>
        )}
        {metrics.stale > 0 && (
          <button className="badge badge-warning" onClick={() => onOpenStatus('stale', 'stale')}>
            {metrics.stale} stale
          </button>
        )}
      </div>
    </div>
  );
}

function deadlineKey(deadline: Deadline): string {
  return deadline.kind === 'field'
    ? `field:${deadline.definition.id}:${deadline.phaseId ?? ''}`
    : `individual:${deadline.individual.id}`;
}

function deadlineLabel(deadline: Deadline): string {
  if (deadline.kind === 'field') {
    return deadline.phaseName !== undefined
      ? `${fieldLabel(deadline.definition)} · ${deadline.phaseName}`
      : fieldLabel(deadline.definition);
  }
  return `${deadline.individual.fullName} · ${deadline.deadlineKind}`;
}

function formatDaysRemaining(days: number): string {
  if (days < 0) return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`;
  if (days === 0) return 'due today';
  return `in ${days} day${days === 1 ? '' : 's'}`;
}

/**
 * Overdue and due-soon are the only red elements the deadlines list shows
 * (brief §3.3) — a deliberately different rule from the conflicted/stale
 * badges elsewhere, which is why this isn't reusing StatusBadge.
 */
function DeadlineGroup({
  title,
  items,
  danger = false,
  onNavigate,
}: {
  title: string;
  items: readonly Deadline[];
  danger?: boolean;
  onNavigate: (filter: DataViewFilter, phaseId?: string) => void;
}) {
  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-(--border-subtle) px-2.5 py-1.5">
        <span className="label">{title}</span>
        <span className={`font-mono text-[10px] ${danger && items.length > 0 ? 'text-(--danger)' : 'text-ink-3'}`}>
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="p-2.5 text-[11px] text-ink-3">None.</p>
      ) : (
        <div className="flex flex-col divide-y divide-(--border-subtle)">
          {items.map((deadline) => (
            <div key={deadlineKey(deadline)} className="row !cursor-default justify-between">
              <span className="min-w-0 flex-1 truncate">{deadlineLabel(deadline)}</span>
              <span className={`shrink-0 font-mono text-[10px] ${danger ? 'text-(--danger)' : 'text-ink-3'}`}>
                {deadline.date} · {formatDaysRemaining(deadline.daysRemaining)}
              </span>
              {deadline.kind === 'field' ? (
                <button
                  className="shrink-0 text-[10px] text-accent hover:text-(--accent-hover)"
                  onClick={() => onNavigate({ label: fieldLabel(deadline.definition), fieldId: deadline.definition.id }, deadline.phaseId)}
                >
                  Go to field →
                </button>
              ) : (
                <span className="shrink-0 text-[10px] text-ink-4" title="The Individual roster isn't built yet — this deadline has no DATA view to open">
                  —
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
